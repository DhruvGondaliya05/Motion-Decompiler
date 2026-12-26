import type { ClipMetadata, ClipWarning, RotationDegrees, TimingSummary } from './types';

export const MAX_RECOMMENDED_DURATION_SEC = 10;
export const MAX_RECOMMENDED_PIXELS = 1920 * 1080;

const ACCEPTED_EXTENSIONS = ['.mp4', '.mov', '.webm'] as const;
const ACCEPTED_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
]);

export interface FileValidationResult {
  readonly ok: boolean;
  readonly error?: string;
}

export function validateVideoFile(fileName: string, mimeType: string): FileValidationResult {
  const lowerName = fileName.trim().toLowerCase();
  const hasSupportedExtension = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const normalizedMime = mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const hasSupportedMime = normalizedMime.length > 0 && ACCEPTED_MIME_TYPES.has(normalizedMime);

  if (hasSupportedExtension || hasSupportedMime) {
    return { ok: true };
  }

  return {
    ok: false,
    error: `Unsupported file type for "${fileName}". Drop an MP4, MOV, or WebM screen recording.`,
  };
}

export function normalizeRotation(degrees: number): RotationDegrees {
  const wrapped = ((Math.round(degrees / 90) * 90) % 360 + 360) % 360;
  if (wrapped === 90 || wrapped === 180 || wrapped === 270) {
    return wrapped;
  }
  return 0;
}

export function formatUnsupportedCodecMessage(
  codec: string | null,
  codecParameterString: string | null,
): string {
  const raw = `${codec ?? ''} ${codecParameterString ?? ''}`.toLowerCase();
  if (raw.includes('hevc') || raw.includes('hvc1') || raw.includes('hev1') || raw.includes('h265')) {
    return 'This clip uses HEVC (H.265), which this browser cannot decode here. Export or re-save the clip as an H.264 MP4 and drop it again.';
  }
  const label = codecParameterString ?? codec ?? 'unknown codec';
  return `This browser cannot decode the video codec (${label}). Try exporting the clip as an H.264 MP4 or VP9 WebM and drop it again.`;
}

export function buildClipWarnings(params: {
  durationSec: number;
  displayWidth: number;
  displayHeight: number;
  timing: TimingSummary;
}): ClipWarning[] {
  const warnings: ClipWarning[] = [];

  if (params.durationSec > MAX_RECOMMENDED_DURATION_SEC) {
    warnings.push({
      code: 'long-duration',
      title: 'Clip is longer than 10 seconds',
      detail: `This recording is ${params.durationSec.toFixed(1)} s long. Trimming to 2–5 s around one animation will make browsing and later tracking faster.`,
    });
  }

  if (params.displayWidth * params.displayHeight > MAX_RECOMMENDED_PIXELS) {
    warnings.push({
      code: 'high-resolution',
      title: 'Resolution is above 1080p',
      detail: `This clip is ${params.displayWidth} × ${params.displayHeight} px. Larger frames take longer to decode and track in the browser.`,
    });
  }

  if (params.timing.isVariableFrameRate && params.timing.minGapMs !== null && params.timing.maxGapMs !== null) {
    warnings.push({
      code: 'variable-frame-rate',
      title: 'Uneven frame timing detected',
      detail: `Gaps between frames vary from ${params.timing.minGapMs.toFixed(1)} ms to ${params.timing.maxGapMs.toFixed(1)} ms. Highlighted ticks on the timeline mark those uneven jumps; real timestamps are used for every frame.`,
    });
  }

  return warnings;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return 'not measured';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestampMs(timestampSec: number): string {
  if (!Number.isFinite(timestampSec)) {
    return 'not measured';
  }
  return `${(timestampSec * 1000).toFixed(1)} ms`;
}

export function formatDeltaMs(deltaMs: number | null): string {
  if (deltaMs === null || !Number.isFinite(deltaMs)) {
    return 'first frame';
  }
  return `${deltaMs.toFixed(1)} ms`;
}

export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return 'not measured';
  }
  return `${seconds.toFixed(2)} s`;
}

export function formatCodecLabel(meta: Pick<ClipMetadata, 'codec' | 'codecParameterString'>): string {
  const normalized = meta.codec.toLowerCase();
  const friendly =
    normalized === 'avc'
      ? 'H.264 (AVC)'
      : normalized === 'hevc'
        ? 'H.265 (HEVC)'
        : normalized === 'vp9'
          ? 'VP9'
          : normalized === 'vp8'
            ? 'VP8'
            : normalized === 'av1'
              ? 'AV1'
              : meta.codec.toUpperCase();

  return meta.codecParameterString ? `${friendly} · ${meta.codecParameterString}` : friendly;
}
