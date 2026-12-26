import {
  BlobSource,
  EncodedPacketSink,
  Input,
  MP4,
  QTFF,
  VideoSampleSink,
  WEBM,
  type VideoSample,
} from 'mediabunny';
import { summarizeTrackingResult } from '../tracking/errorMetrics';
import {
  buildBackgroundMask,
  buildTemplatePyramid,
  clampBoxToFrame,
  extractTemplatePatch,
  measurePatchDetail,
  rgbaToRgbFrame,
  type RgbFrame,
} from '../tracking/image';
import {
  DEFAULT_TRACKING_CONFIG,
  type TrackPositionRequestParams,
  type TrackedPoint,
} from '../tracking/types';
import { measureOpacityAt, trackPositionAndScale } from '../tracking/scaleOpacity';
import {
  classifyTrackStatus,
  findAnchorMap,
  predictNextCenter,
  trackElementInFrame,
} from '../tracking/zncc';
import {
  analyzeFrameTiming,
  buildFrameEntries,
  chooseFilmstripIndices,
  findNearestFrameIndex,
} from './frameTiming';
import type {
  ClipMetadata,
  FilmstripThumbnail,
  FrameEntry,
  WorkerRequest,
  WorkerResponse,
} from './types';
import {
  buildClipWarnings,
  formatUnsupportedCodecMessage,
  normalizeRotation,
} from './validation';

const MAX_THUMBNAILS = 24;
const THUMBNAIL_MAX_HEIGHT = 96;
const MAX_BACKWARD_CHUNK_BYTES = 40 * 1024 * 1024;
const MAX_FRAME_CACHE_BYTES = 24 * 1024 * 1024;

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerScopeLike;

let activeInput: Input | null = null;
let activeSink: VideoSampleSink | null = null;
let activeFrames: FrameEntry[] = [];
let latestLoadId = 0;
let latestFrameRequestId = 0;
let latestTrackRequestId = 0;
let decodeQueue: Promise<void> = Promise.resolve();

interface CachedFrame {
  readonly timestamp: number;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly bitmap: ImageBitmap;
}

const frameCache = new Map<number, CachedFrame>();
let frameCacheBytes = 0;

function clearFrameCache(): void {
  for (const entry of frameCache.values()) {
    entry.bitmap.close();
  }
  frameCache.clear();
  frameCacheBytes = 0;
}

function cacheDecodedFrame(frameIndex: number, entry: CachedFrame): void {
  const existing = frameCache.get(frameIndex);
  if (existing) {
    existing.bitmap.close();
    frameCacheBytes -= existing.byteSize;
    frameCache.delete(frameIndex);
  }
  if (entry.byteSize > MAX_FRAME_CACHE_BYTES) {
    entry.bitmap.close();
    return;
  }
  while (frameCacheBytes + entry.byteSize > MAX_FRAME_CACHE_BYTES && frameCache.size > 0) {
    const oldestKey = frameCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = frameCache.get(oldestKey);
    if (oldest) {
      oldest.bitmap.close();
      frameCacheBytes -= oldest.byteSize;
    }
    frameCache.delete(oldestKey);
  }
  frameCache.set(frameIndex, entry);
  frameCacheBytes += entry.byteSize;
}

function disposeActiveInput(): void {
  clearFrameCache();
  activeSink = null;
  activeFrames = [];
  if (activeInput) {
    activeInput.dispose();
    activeInput = null;
  }
}

function post(message: WorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Could not read this video file. Make sure it is a valid MP4, MOV, or WebM recording.';
}

async function createThumbnailBlob(
  canvas: OffscreenCanvas,
  width: number,
  height: number,
): Promise<Blob> {
  if (typeof canvas.convertToBlob === 'function') {
    try {
      return await canvas.convertToBlob({ type: 'image/webp', quality: 0.72 });
    } catch {
      return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
    }
  }
  throw new Error(`Cannot create preview thumbnail (${width}x${height}) in this browser.`);
}

function extractRgbFrameFromSample(
  sample: VideoSample,
  canvas: OffscreenCanvas,
  ctx: OffscreenCanvasRenderingContext2D,
): RgbFrame {
  const width = Math.max(1, Math.round(sample.displayWidth));
  const height = Math.max(1, Math.round(sample.displayHeight));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.clearRect(0, 0, width, height);
  sample.draw(ctx, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  return rgbaToRgbFrame(rgba, width, height);
}

async function handleLoad(requestId: number, file: File): Promise<void> {
  latestLoadId = requestId;
  latestTrackRequestId += 1;
  disposeActiveInput();

  if (typeof VideoDecoder === 'undefined') {
    post({
      type: 'error',
      requestId,
      message:
        'This browser does not support WebCodecs video decoding. Open Motion Decompiler in a current Chrome, Edge, Firefox desktop, or Safari browser.',
    });
    return;
  }

  post({
    type: 'progress',
    requestId,
    stage: 'reading',
    fraction: 0.05,
    detail: 'Checking file format and video codec…',
  });

  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM],
  });

  try {
    const format = await input.getFormat();
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) {
      input.dispose();
      post({
        type: 'error',
        requestId,
        message:
          'No video track was found in this file. Choose a video recording, not an audio-only file.',
      });
      return;
    }

    const codec = await videoTrack.getCodec();
    const codecParameterString = await videoTrack.getCodecParameterString();
    const canDecode = await videoTrack.canDecode();
    if (!canDecode) {
      input.dispose();
      post({
        type: 'error',
        requestId,
        message: formatUnsupportedCodecMessage(codec, codecParameterString),
      });
      return;
    }

    const [codedWidth, codedHeight, displayWidth, displayHeight, rawRotation, trackDuration] =
      await Promise.all([
        videoTrack.getCodedWidth(),
        videoTrack.getCodedHeight(),
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        videoTrack.getRotation(),
        videoTrack.computeDuration(),
      ]);

    if (requestId !== latestLoadId) {
      input.dispose();
      return;
    }

    post({
      type: 'progress',
      requestId,
      stage: 'indexing',
      fraction: 0.25,
      detail: 'Reading every frame timestamp…',
    });

    const packetSink = new EncodedPacketSink(videoTrack);
    const rawTimestamps: number[] = [];
    for await (const packet of packetSink.packets(undefined, undefined, { metadataOnly: true })) {
      rawTimestamps.push(packet.timestamp);
      if (requestId !== latestLoadId) {
        input.dispose();
        return;
      }
    }

    const frames = buildFrameEntries(rawTimestamps, trackDuration);
    if (frames.length === 0) {
      input.dispose();
      post({
        type: 'error',
        requestId,
        message: 'This video contains zero readable frames.',
      });
      return;
    }

    const timing = analyzeFrameTiming(frames);
    const lastFrame = frames[frames.length - 1]!;
    const firstFrame = frames[0]!;
    const durationSec = Math.max(
      trackDuration,
      lastFrame.timestamp + lastFrame.duration - firstFrame.timestamp,
    );
    const rotation = normalizeRotation(rawRotation);
    const warnings = buildClipWarnings({
      durationSec,
      displayWidth,
      displayHeight,
      timing,
    });

    const metadata: ClipMetadata = {
      fileName: file.name,
      fileSizeBytes: file.size,
      containerFormat: format.name,
      codec: codec ?? 'unknown',
      codecParameterString,
      displayWidth,
      displayHeight,
      codedWidth,
      codedHeight,
      rotation,
      durationSec,
      frameCount: frames.length,
      timing,
      warnings,
    };

    const sink = new VideoSampleSink(videoTrack);
    const filmstripIndices = chooseFilmstripIndices(frames.length, MAX_THUMBNAILS);
    const filmstripTimestamps = filmstripIndices.map((frameIndex) => frames[frameIndex]!.timestamp);

    const scale = Math.min(1, THUMBNAIL_MAX_HEIGHT / Math.max(1, displayHeight));
    const thumbWidth = Math.max(1, Math.round(displayWidth * scale));
    const thumbHeight = Math.max(1, Math.round(displayHeight * scale));
    const thumbCanvas = new OffscreenCanvas(thumbWidth, thumbHeight);
    const thumbCtx = thumbCanvas.getContext('2d');
    if (!thumbCtx) {
      input.dispose();
      post({
        type: 'error',
        requestId,
        message: 'Could not prepare a drawing surface for preview thumbnails.',
      });
      return;
    }

    const filmstrip: FilmstripThumbnail[] = [];
    let cursor = 0;
    for await (const sample of sink.samplesAtTimestamps(filmstripTimestamps)) {
      if (requestId !== latestLoadId) {
        if (sample) sample.close();
        input.dispose();
        return;
      }

      const frameIndex = filmstripIndices[cursor];
      cursor += 1;
      if (!sample || frameIndex === undefined) {
        if (sample) sample.close();
        continue;
      }

      try {
        thumbCtx.clearRect(0, 0, thumbWidth, thumbHeight);
        sample.draw(thumbCtx, 0, 0, thumbWidth, thumbHeight);
        const blob = await createThumbnailBlob(thumbCanvas, thumbWidth, thumbHeight);
        filmstrip.push({
          frameIndex,
          timestamp: frames[frameIndex]!.timestamp,
          width: thumbWidth,
          height: thumbHeight,
          blob,
        });
      } finally {
        sample.close();
      }

      const fraction = 0.35 + (cursor / Math.max(1, filmstripIndices.length)) * 0.65;
      post({
        type: 'progress',
        requestId,
        stage: 'thumbnails',
        fraction: Math.min(0.99, fraction),
        detail: `Preparing preview strip (${cursor}/${filmstripIndices.length})…`,
      });
    }

    if (requestId !== latestLoadId) {
      input.dispose();
      return;
    }

    activeInput = input;
    activeSink = sink;
    activeFrames = frames;

    post({
      type: 'loaded',
      requestId,
      clip: { metadata, frames, filmstrip },
    });
  } catch (error) {
    input.dispose();
    if (requestId === latestLoadId) {
      post({
        type: 'error',
        requestId,
        message: formatErrorMessage(error),
      });
    }
  }
}

async function handleRequestFrame(requestId: number, frameIndex: number): Promise<void> {
  if (requestId !== latestFrameRequestId) {
    return;
  }
  if (!activeSink || activeFrames.length === 0) {
    post({
      type: 'error',
      requestId,
      message: 'No video clip is loaded.',
    });
    return;
  }

  const clampedIndex = Math.min(activeFrames.length - 1, Math.max(0, frameIndex));
  const cached = frameCache.get(clampedIndex);
  if (cached) {
    // Refresh LRU order and send a fast clone so stepping back/forth stays sub-millisecond.
    frameCache.delete(clampedIndex);
    frameCache.set(clampedIndex, cached);
    const cloned = await createImageBitmap(cached.bitmap);
    if (requestId !== latestFrameRequestId) {
      cloned.close();
      return;
    }
    post(
      {
        type: 'frame',
        requestId,
        frameIndex: clampedIndex,
        timestamp: cached.timestamp,
        width: cached.width,
        height: cached.height,
        bitmap: cloned,
      },
      [cloned],
    );
    return;
  }

  const frame = activeFrames[clampedIndex]!;
  const sample = await activeSink.getSample(frame.timestamp);
  if (!sample) {
    if (requestId === latestFrameRequestId) {
      post({
        type: 'error',
        requestId,
        message: `Could not decode frame ${clampedIndex + 1} at ${(frame.timestamp * 1000).toFixed(1)} ms.`,
      });
    }
    return;
  }

  try {
    if (requestId !== latestFrameRequestId) {
      return;
    }

    const width = Math.max(1, Math.round(sample.displayWidth));
    const height = Math.max(1, Math.round(sample.displayHeight));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      post({
        type: 'error',
        requestId,
        message: 'Could not prepare a drawing surface to display this frame.',
      });
      return;
    }

    ctx.clearRect(0, 0, width, height);
    sample.draw(ctx, 0, 0, width, height);
    const bitmap = canvas.transferToImageBitmap();

    if (requestId !== latestFrameRequestId) {
      bitmap.close();
      return;
    }

    // Store a bounded clone in the LRU cache for instant frame stepping.
    try {
      const cacheCopy = await createImageBitmap(bitmap);
      cacheDecodedFrame(clampedIndex, {
        timestamp: sample.timestamp,
        width,
        height,
        byteSize: width * height * 4,
        bitmap: cacheCopy,
      });
    } catch {
      // Cache is purely an optimization; continue cleanly if copy fails.
    }

    post(
      {
        type: 'frame',
        requestId,
        frameIndex: clampedIndex,
        timestamp: sample.timestamp,
        width,
        height,
        bitmap,
      },
      [bitmap],
    );
  } finally {
    sample.close();
  }
}

async function handleTrackPosition(
  requestId: number,
  params: TrackPositionRequestParams,
): Promise<void> {
  if (requestId !== latestTrackRequestId) {
    return;
  }
  if (!activeSink || activeFrames.length === 0) {
    post({
      type: 'error',
      requestId,
      message: 'Load a video clip before tracking.',
    });
    return;
  }

  const startedAtMs = performance.now();
  const sink = activeSink;
  const frames = activeFrames;
  const totalFrames = frames.length;
  const config = DEFAULT_TRACKING_CONFIG;

  const refFrameIndex = Math.min(totalFrames - 1, Math.max(0, params.refFrameIndex));
  const emptyFrameIndex =
    params.emptyFrameIndex !== null &&
    params.emptyFrameIndex >= 0 &&
    params.emptyFrameIndex < totalFrames &&
    params.emptyFrameIndex !== refFrameIndex
      ? params.emptyFrameIndex
      : null;

  const workCanvas = new OffscreenCanvas(1, 1);
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) {
    post({
      type: 'error',
      requestId,
      message: 'Could not create a canvas context for tracking.',
    });
    return;
  }

  post({
    type: 'progress',
    requestId,
    stage: 'tracking',
    fraction: 0.02,
    detail: 'Extracting reference box pixels…',
  });

  const refSample = await sink.getSample(frames[refFrameIndex]!.timestamp);
  if (!refSample) {
    post({
      type: 'error',
      requestId,
      message: `Could not decode reference frame ${refFrameIndex + 1}.`,
    });
    return;
  }

  let refRgb: RgbFrame;
  try {
    refRgb = extractRgbFrameFromSample(refSample, workCanvas, workCtx);
  } finally {
    refSample.close();
  }

  if (requestId !== latestTrackRequestId) {
    return;
  }

  const refBox = clampBoxToFrame(params.refBox, refRgb.width, refRgb.height);
  let emptyRgb: RgbFrame | null = null;
  let mask: Uint8Array | null = null;
  let maskKeptFraction: number | null = null;

  if (emptyFrameIndex !== null) {
    const emptySample = await sink.getSample(frames[emptyFrameIndex]!.timestamp);
    if (!emptySample) {
      post({
        type: 'error',
        requestId,
        message: `Could not decode empty background frame ${emptyFrameIndex + 1}.`,
      });
      return;
    }

    let decodedEmpty: RgbFrame;
    try {
      decodedEmpty = extractRgbFrameFromSample(emptySample, workCanvas, workCtx);
    } finally {
      emptySample.close();
    }

    if (decodedEmpty.width === refRgb.width && decodedEmpty.height === refRgb.height) {
      emptyRgb = decodedEmpty;
      const maskResult = buildBackgroundMask(refRgb, decodedEmpty, refBox, config.maskColorThreshold);
      mask = maskResult.mask;
      maskKeptFraction = maskResult.keptFraction;
    }
  }

  const baseTemplate = extractTemplatePatch(refRgb, refBox, mask);
  const detail = measurePatchDetail(baseTemplate, config.minPatchStdDev);
  if (!detail.ok) {
    post({
      type: 'error',
      requestId,
      message: detail.reason ?? 'The selected box does not have enough edge detail to track.',
    });
    return;
  }

  const templatePyramid = buildTemplatePyramid(
    baseTemplate,
    config.pyramidMinDim,
    config.maxPyramidLevel,
  );
  const anchorMap = findAnchorMap(params.anchors);

  // Start from existing tracked points when doing a partial re-track from a manual anchor.
  const results = new Array<TrackedPoint | undefined>(totalFrames);
  if (params.existingPoints) {
    for (const pt of params.existingPoints) {
      if (pt.frameIndex >= 0 && pt.frameIndex < totalFrames) {
        results[pt.frameIndex] = pt;
      }
    }
  }

  results[refFrameIndex] = {
    frameIndex: refFrameIndex,
    timestamp: frames[refFrameIndex]!.timestamp,
    x: refBox.x + refBox.width / 2,
    y: refBox.y + refBox.height / 2,
    scale: 1,
    opacity: emptyRgb ? 1 : null,
    confidence: 1,
    status: 'reference',
    usedFullFrameSearch: false,
    visibleFraction: 1,
  };

  for (const anchor of anchorMap.values()) {
    if (anchor.frameIndex >= 0 && anchor.frameIndex < totalFrames && anchor.frameIndex !== refFrameIndex) {
      results[anchor.frameIndex] = {
        frameIndex: anchor.frameIndex,
        timestamp: frames[anchor.frameIndex]!.timestamp,
        x: anchor.x,
        y: anchor.y,
        scale: results[anchor.frameIndex]?.scale ?? 1,
        opacity: emptyRgb ? (results[anchor.frameIndex]?.opacity ?? 1) : null,
        confidence: 1,
        status: 'manual',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    }
  }

  const startFrom =
    params.startFromFrameIndex !== undefined
      ? Math.min(totalFrames - 1, Math.max(0, params.startFromFrameIndex))
      : refFrameIndex;

  const trackDirection = params.direction ?? 'both';
  let forwardRange: [number, number] | null = null;
  let backwardRange: [number, number] | null = null;

  if (trackDirection === 'both' || trackDirection === 'forward') {
    if (startFrom < totalFrames - 1) {
      let endIdx = totalFrames - 1;
      if (params.startFromFrameIndex !== undefined && startFrom !== refFrameIndex) {
        for (let i = startFrom + 1; i < totalFrames; i += 1) {
          if (anchorMap.has(i) || i === refFrameIndex) {
            endIdx = i - 1;
            break;
          }
        }
      }
      if (endIdx >= startFrom + 1) {
        forwardRange = [startFrom + 1, endIdx];
      }
    }
  }

  if (trackDirection === 'both' || trackDirection === 'backward') {
    if (startFrom > 0) {
      let stopIdx = 0;
      if (params.startFromFrameIndex !== undefined && startFrom !== refFrameIndex) {
        for (let i = startFrom - 1; i >= 0; i -= 1) {
          if (anchorMap.has(i) || i === refFrameIndex) {
            stopIdx = i + 1;
            break;
          }
        }
      }
      if (startFrom - 1 >= stopIdx) {
        backwardRange = [stopIdx, startFrom - 1];
      }
    }
  }

  const totalToProcess =
    (forwardRange ? forwardRange[1] - forwardRange[0] + 1 : 0) +
    (backwardRange ? backwardRange[1] - backwardRange[0] + 1 : 0);
  let processed = 0;

  const reportProgress = (frameIdx: number) => {
    if (processed % 3 === 0 || processed === totalToProcess) {
      const fraction =
        totalToProcess > 0 ? 0.05 + (processed / totalToProcess) * 0.93 : 0.98;
      post({
        type: 'progress',
        requestId,
        stage: 'tracking',
        fraction: Math.min(0.99, fraction),
        detail: `Tracking frame ${frameIdx + 1} of ${totalFrames} (${processed}/${totalToProcess})…`,
      });
    }
  };

  const trackScale = params.trackScale;
  const pyramidCache = new Map<number, ReturnType<typeof buildTemplatePyramid>>();

  const measureFramePoint = (
    rgb: RgbFrame,
    frameIdx: number,
    recentHistory: TrackedPoint[],
    lastReliable: { x: number; y: number; scale: number },
  ): { point: TrackedPoint; reliable: boolean } => {
    const timestamp = frames[frameIdx]!.timestamp;
    const pred = predictNextCenter(recentHistory, timestamp);
    const match = trackScale
      ? trackPositionAndScale(
          rgb,
          refRgb,
          refBox,
          mask,
          pred.x,
          pred.y,
          lastReliable.scale,
          config,
          { emptyFrame: emptyRgb, pyramidCache },
        )
      : {
          ...trackElementInFrame(rgb, templatePyramid, pred.x, pred.y, config),
          scale: 1,
        };

    let x = match.centerX;
    let y = match.centerY;
    let scale = match.scale;
    let opacity: number | null = null;
    let status = classifyTrackStatus(
      match.score,
      match.visibleFraction,
      config.lowConfidenceThreshold,
    );

    if (emptyRgb) {
      opacity = measureOpacityAt(rgb, emptyRgb, refRgb, refBox, x, y, scale, mask);
      const fadedOut =
        (opacity !== null && opacity < config.lowOpacityThreshold) ||
        (opacity !== null && opacity < 0.25 && match.score < config.lowConfidenceThreshold) ||
        match.score < 0.45;
      if (fadedOut) {
        // Hold nearest reliable pose when the element is faint or vanished into background noise.
        x = lastReliable.x;
        y = lastReliable.y;
        scale = lastReliable.scale;
        opacity = measureOpacityAt(rgb, emptyRgb, refRgb, refBox, x, y, scale, mask);
        status = 'low-opacity';
      }
    }

    const point: TrackedPoint = {
      frameIndex: frameIdx,
      timestamp,
      x,
      y,
      scale,
      opacity,
      confidence: match.score,
      status,
      usedFullFrameSearch: match.usedFullFrameSearch,
      visibleFraction: match.visibleFraction,
    };

    return {
      point,
      reliable: status !== 'low-confidence' && status !== 'low-opacity',
    };
  };

  // Forward pass: sequential decode (low constant memory, 1 frame at a time).
  if (forwardRange) {
    const [fStart, fEnd] = forwardRange;
    const seed = results[startFrom];
    const recentHistory: TrackedPoint[] = seed ? [seed] : [];
    let lastReliable = {
      x: seed?.x ?? refBox.x + refBox.width / 2,
      y: seed?.y ?? refBox.y + refBox.height / 2,
      scale: seed?.scale ?? 1,
    };
    const seen = new Set<number>();

    const startTs = Math.max(0, frames[fStart]!.timestamp - 1e-5);
    const endTs = frames[fEnd]!.timestamp + 0.002;

    for await (const sample of sink.samples(startTs, endTs)) {
      if (requestId !== latestTrackRequestId) {
        sample.close();
        return;
      }

      let frameIdx = -1;
      let rgb: RgbFrame | null = null;
      try {
        frameIdx = findNearestFrameIndex(frames, sample.timestamp);
        if (frameIdx < fStart || frameIdx > fEnd || seen.has(frameIdx)) {
          continue;
        }
        seen.add(frameIdx);

        if (anchorMap.has(frameIdx) && results[frameIdx]) {
          const anchorPt = results[frameIdx]!;
          recentHistory.length = 0;
          recentHistory.push(anchorPt);
          lastReliable = { x: anchorPt.x, y: anchorPt.y, scale: anchorPt.scale };
          processed += 1;
          reportProgress(frameIdx);
          continue;
        }

        rgb = extractRgbFrameFromSample(sample, workCanvas, workCtx);
      } finally {
        sample.close();
      }

      if (!rgb || frameIdx < 0) {
        continue;
      }

      const { point, reliable } = measureFramePoint(rgb, frameIdx, recentHistory, lastReliable);
      results[frameIdx] = point;

      if (reliable) {
        lastReliable = { x: point.x, y: point.y, scale: point.scale };
        recentHistory.push(point);
        if (recentHistory.length > 3) {
          recentHistory.shift();
        }
      }

      processed += 1;
      reportProgress(frameIdx);
    }
  }

  // Backward pass: decode small forward chunks and walk each chunk in reverse to bound memory.
  if (backwardRange) {
    const [bStop, bStart] = backwardRange;
    const frameBytes = Math.max(1, refRgb.width * refRgb.height * 3);
    const chunkSize = Math.max(8, Math.min(32, Math.floor(MAX_BACKWARD_CHUNK_BYTES / frameBytes)));

    const seed = results[startFrom];
    const recentHistory: TrackedPoint[] = seed ? [seed] : [];
    let lastReliable = {
      x: seed?.x ?? refBox.x + refBox.width / 2,
      y: seed?.y ?? refBox.y + refBox.height / 2,
      scale: seed?.scale ?? 1,
    };

    for (let chunkEnd = bStart; chunkEnd >= bStop; chunkEnd -= chunkSize) {
      const chunkStart = Math.max(bStop, chunkEnd - chunkSize + 1);
      const chunkFrames = new Map<number, RgbFrame>();
      const startTs = Math.max(0, frames[chunkStart]!.timestamp - 1e-5);
      const endTs = frames[chunkEnd]!.timestamp + 0.002;

      for await (const sample of sink.samples(startTs, endTs)) {
        if (requestId !== latestTrackRequestId) {
          sample.close();
          chunkFrames.clear();
          return;
        }
        try {
          const frameIdx = findNearestFrameIndex(frames, sample.timestamp);
          if (frameIdx < chunkStart || frameIdx > chunkEnd || chunkFrames.has(frameIdx)) {
            continue;
          }
          if (anchorMap.has(frameIdx)) {
            continue;
          }
          chunkFrames.set(frameIdx, extractRgbFrameFromSample(sample, workCanvas, workCtx));
        } finally {
          sample.close();
        }
      }

      for (let frameIdx = chunkEnd; frameIdx >= chunkStart; frameIdx -= 1) {
        if (requestId !== latestTrackRequestId) {
          chunkFrames.clear();
          return;
        }

        if (anchorMap.has(frameIdx) && results[frameIdx]) {
          const anchorPt = results[frameIdx]!;
          recentHistory.length = 0;
          recentHistory.push(anchorPt);
          lastReliable = { x: anchorPt.x, y: anchorPt.y, scale: anchorPt.scale };
          processed += 1;
          reportProgress(frameIdx);
          continue;
        }

        const rgb = chunkFrames.get(frameIdx);
        chunkFrames.delete(frameIdx);
        if (!rgb) {
          continue;
        }

        const { point, reliable } = measureFramePoint(rgb, frameIdx, recentHistory, lastReliable);
        results[frameIdx] = point;

        if (reliable) {
          lastReliable = { x: point.x, y: point.y, scale: point.scale };
          recentHistory.push(point);
          if (recentHistory.length > 3) {
            recentHistory.shift();
          }
        }

        processed += 1;
        reportProgress(frameIdx);
      }

      chunkFrames.clear();
    }
  }

  const finalPoints = results.filter((pt): pt is TrackedPoint => pt !== undefined);
  const elapsedMs = performance.now() - startedAtMs;

  if (requestId !== latestTrackRequestId) {
    return;
  }

  post({
    type: 'tracked',
    requestId,
    result: summarizeTrackingResult({
      refFrameIndex,
      refBox,
      emptyFrameIndex,
      trackScale,
      maskKeptFraction,
      points: finalPoints,
      elapsedMs,
    }),
  });
}

workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'load':
      void handleLoad(message.requestId, message.file);
      break;
    case 'request-frame':
      latestFrameRequestId = message.requestId;
      decodeQueue = decodeQueue
        .then(() => handleRequestFrame(message.requestId, message.frameIndex))
        .catch((error: unknown) => {
          if (message.requestId === latestFrameRequestId) {
            post({
              type: 'error',
              requestId: message.requestId,
              message: formatErrorMessage(error),
            });
          }
        });
      break;
    case 'track-position':
      latestTrackRequestId = message.requestId;
      decodeQueue = decodeQueue
        .then(() => handleTrackPosition(message.requestId, message.params))
        .catch((error: unknown) => {
          if (message.requestId === latestTrackRequestId) {
            post({
              type: 'error',
              requestId: message.requestId,
              message: formatErrorMessage(error),
            });
          }
        });
      break;
    case 'cancel-tracking':
      latestTrackRequestId += 1;
      break;
    case 'dispose':
      latestLoadId += 1;
      latestFrameRequestId += 1;
      latestTrackRequestId += 1;
      disposeActiveInput();
      post({ type: 'disposed', requestId: message.requestId });
      break;
  }
};
