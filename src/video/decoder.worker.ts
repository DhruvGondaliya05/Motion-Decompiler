import {
  BlobSource,
  EncodedPacketSink,
  Input,
  MP4,
  QTFF,
  VideoSampleSink,
  WEBM,
} from 'mediabunny';
import { analyzeFrameTiming, buildFrameEntries, chooseFilmstripIndices } from './frameTiming';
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
let frameDecodeQueue: Promise<void> = Promise.resolve();

function disposeActiveInput(): void {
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

async function handleLoad(requestId: number, file: File): Promise<void> {
  latestLoadId = requestId;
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
        message: 'No video track was found in this file. Choose a video recording, not an audio-only file.',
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
    const durationSec = Math.max(trackDuration, lastFrame.timestamp + lastFrame.duration - firstFrame.timestamp);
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

workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'load':
      void handleLoad(message.requestId, message.file);
      break;
    case 'request-frame':
      latestFrameRequestId = message.requestId;
      frameDecodeQueue = frameDecodeQueue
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
    case 'dispose':
      latestLoadId += 1;
      latestFrameRequestId += 1;
      disposeActiveInput();
      post({ type: 'disposed', requestId: message.requestId });
      break;
  }
};
