import type {
  TrackPositionRequestParams,
  TrackingResult,
} from '../tracking/types';

export type RotationDegrees = 0 | 90 | 180 | 270;

export interface FrameEntry {
  readonly index: number;
  /** Exact presentation timestamp from the file, in seconds. */
  readonly timestamp: number;
  /** Estimated display duration until the next frame (or track end), in seconds. */
  readonly duration: number;
  /** Gap from the previous frame in milliseconds (`null` for the first frame). */
  readonly deltaMs: number | null;
}

export interface TimingSummary {
  readonly isVariableFrameRate: boolean;
  readonly minGapMs: number | null;
  readonly medianGapMs: number | null;
  readonly maxGapMs: number | null;
  /** Display-only summary calculated from total span. Never used to compute frame timestamps. */
  readonly averageFps: number | null;
  /** Frame indices whose gap from the previous frame significantly differs from the median. */
  readonly irregularFrameIndices: readonly number[];
}

export type ClipWarningCode = 'long-duration' | 'high-resolution' | 'variable-frame-rate';

export interface ClipWarning {
  readonly code: ClipWarningCode;
  readonly title: string;
  readonly detail: string;
}

export interface ClipMetadata {
  readonly fileName: string;
  readonly fileSizeBytes: number;
  readonly containerFormat: string;
  readonly codec: string;
  readonly codecParameterString: string | null;
  readonly displayWidth: number;
  readonly displayHeight: number;
  readonly codedWidth: number;
  readonly codedHeight: number;
  readonly rotation: RotationDegrees;
  readonly durationSec: number;
  readonly frameCount: number;
  readonly timing: TimingSummary;
  readonly warnings: readonly ClipWarning[];
}

export interface FilmstripThumbnail {
  readonly frameIndex: number;
  readonly timestamp: number;
  readonly width: number;
  readonly height: number;
  readonly blob: Blob;
}

export interface LoadedClipData {
  readonly metadata: ClipMetadata;
  readonly frames: readonly FrameEntry[];
  readonly filmstrip: readonly FilmstripThumbnail[];
}

export type WorkerRequest =
  | { readonly type: 'load'; readonly requestId: number; readonly file: File }
  | { readonly type: 'request-frame'; readonly requestId: number; readonly frameIndex: number }
  | {
      readonly type: 'track-position';
      readonly requestId: number;
      readonly params: TrackPositionRequestParams;
    }
  | { readonly type: 'cancel-tracking' }
  | { readonly type: 'dispose'; readonly requestId: number };

export type WorkerResponse =
  | {
      readonly type: 'progress';
      readonly requestId: number;
      readonly stage: 'reading' | 'indexing' | 'thumbnails' | 'tracking';
      readonly fraction: number;
      readonly detail: string;
    }
  | {
      readonly type: 'loaded';
      readonly requestId: number;
      readonly clip: LoadedClipData;
    }
  | {
      readonly type: 'frame';
      readonly requestId: number;
      readonly frameIndex: number;
      readonly timestamp: number;
      readonly width: number;
      readonly height: number;
      readonly bitmap: ImageBitmap;
    }
  | {
      readonly type: 'tracked';
      readonly requestId: number;
      readonly result: TrackingResult;
    }
  | {
      readonly type: 'disposed';
      readonly requestId: number;
    }
  | {
      readonly type: 'error';
      readonly requestId: number;
      readonly message: string;
    };
