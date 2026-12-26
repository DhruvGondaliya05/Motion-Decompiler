import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import {
  evaluateCaseAtTime,
  generateFrameTimestamps,
  getTotalDurationSec,
} from './curves';
import { createBackgroundCanvas, drawTestFrame } from './render';
import type {
  GeneratedTestClip,
  GroundTruthFrame,
  GroundTruthManifest,
  TestCaseDefinition,
} from './types';

interface SelectedEncodingTarget {
  readonly containerFormat: 'MP4' | 'WebM';
  readonly extension: '.mp4' | '.webm';
  readonly mimeType: string;
  readonly codec: 'avc' | 'vp9' | 'vp8';
  readonly quality: Quality;
}

async function selectEncodingTarget(testCase: TestCaseDefinition): Promise<SelectedEncodingTarget> {
  const quality = new Quality({
    bitrate: testCase.bitrate,
    bitrateMode: testCase.bitrateMode,
  });

  const mp4Codec = await getFirstEncodableVideoCodec(['avc'], {
    width: testCase.width,
    height: testCase.height,
    quality,
  });
  if (mp4Codec === 'avc') {
    return {
      containerFormat: 'MP4',
      extension: '.mp4',
      mimeType: 'video/mp4',
      codec: 'avc',
      quality,
    };
  }

  const webmCodec = await getFirstEncodableVideoCodec(['vp9', 'vp8'], {
    width: testCase.width,
    height: testCase.height,
    quality,
  });
  if (webmCodec === 'vp9' || webmCodec === 'vp8') {
    return {
      containerFormat: 'WebM',
      extension: '.webm',
      mimeType: 'video/webm',
      codec: webmCodec,
      quality,
    };
  }

  throw new Error(
    'This browser cannot encode H.264 MP4 or VP9/VP8 WebM video. Try a current desktop Chrome, Edge, Firefox, or Safari 26+ browser.',
  );
}

export async function generateTestClip(
  testCase: TestCaseDefinition,
  onProgress?: (fraction: number, detail: string) => void,
): Promise<GeneratedTestClip> {
  if (typeof VideoEncoder === 'undefined') {
    throw new Error(
      'This browser does not support WebCodecs VideoEncoder, so it cannot generate test videos. Open Motion Decompiler in current Chrome, Edge, Firefox desktop, or Safari 26+.',
    );
  }

  onProgress?.(0.04, 'Checking supported video encoders…');
  const encoding = await selectEncodingTarget(testCase);
  const totalDurationSec = getTotalDurationSec(testCase);
  const timestamps = generateFrameTimestamps(
    totalDurationSec,
    testCase.targetFps,
    testCase.timingMode,
    testCase.seed,
  );

  const canvas = document.createElement('canvas');
  canvas.width = testCase.width;
  canvas.height = testCase.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create a drawing surface to encode this test clip.');
  }

  const backgroundCanvas = createBackgroundCanvas(testCase);
  const target = new BufferTarget();
  const format =
    encoding.containerFormat === 'MP4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat();

  const output = new Output({ format, target });
  const source = new CanvasSource(canvas, {
    codec: encoding.codec,
    quality: encoding.quality,
    keyFrameInterval: 0.5,
  });
  output.addVideoTrack(source);
  await output.start();

  const truthFrames: GroundTruthFrame[] = [];
  const defaultStepSec = 1 / testCase.targetFps;

  for (let i = 0; i < timestamps.length; i += 1) {
    const timestamp = timestamps[i]!;
    const nextTimestamp = timestamps[i + 1];
    const duration =
      nextTimestamp !== undefined ? Math.max(0.004, nextTimestamp - timestamp) : defaultStepSec;

    const { progress, state } = evaluateCaseAtTime(testCase, timestamp);
    drawTestFrame(ctx, backgroundCanvas, testCase, state);
    await source.add(timestamp, duration);

    truthFrames.push({
      index: i,
      timestamp,
      x: state.x,
      y: state.y,
      scale: state.scale,
      opacity: state.opacity,
      progress,
    });

    if (i % 6 === 0 || i === timestamps.length - 1) {
      const fraction = 0.08 + ((i + 1) / timestamps.length) * 0.86;
      onProgress?.(
        fraction,
        `Encoding frame ${i + 1} of ${timestamps.length} (${encoding.containerFormat} · ${encoding.codec.toUpperCase()})…`,
      );
    }
  }

  onProgress?.(0.96, 'Finalizing video container…');
  await output.finalize();

  if (!target.buffer) {
    throw new Error('Video encoder finished without producing any bytes.');
  }

  const fileName = `${testCase.id}${encoding.extension}`;
  const file = new File([target.buffer], fileName, { type: encoding.mimeType });
  const emptyBackgroundFrameIndex =
    testCase.from.opacity === 0 && testCase.leadInSec > 0 ? 0 : null;

  const manifest: GroundTruthManifest = {
    schemaVersion: 1,
    caseId: testCase.id,
    title: testCase.title,
    category: testCase.category,
    curve: testCase.curve,
    t0Sec: testCase.leadInSec,
    activeDurationSec: testCase.activeDurationSec,
    totalDurationSec,
    leadInSec: testCase.leadInSec,
    leadOutSec: testCase.leadOutSec,
    from: testCase.from,
    to: testCase.to,
    elementWidth: testCase.elementWidth,
    elementHeight: testCase.elementHeight,
    background: testCase.background,
    timingMode: testCase.timingMode,
    targetFps: testCase.targetFps,
    emptyBackgroundFrameIndex,
    encoded: {
      fileName,
      containerFormat: encoding.containerFormat,
      mimeType: encoding.mimeType,
      codec: encoding.codec,
      width: testCase.width,
      height: testCase.height,
      fileSizeBytes: file.size,
      targetBitrate: testCase.bitrate,
    },
    frames: truthFrames,
  };

  onProgress?.(1, `Generated ${fileName}.`);
  return { file, manifest };
}

export function triggerDownload(file: Blob, fileName: string): void {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
