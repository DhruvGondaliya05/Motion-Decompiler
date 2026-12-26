export type CurveSpec =
  | { readonly type: 'linear' }
  | {
      readonly type: 'cubic-bezier';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly type: 'spring';
      readonly stiffness: number;
      readonly damping: number;
      readonly mass: 1;
      readonly initialVelocity: number;
    };

export type TestCaseCategory = 'curves' | 'springs' | 'transforms' | 'stress';

export type BackgroundStyle = 'clean' | 'textured';

export interface ElementState {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly opacity: number;
}

export interface TestCaseDefinition {
  readonly id: string;
  readonly title: string;
  readonly category: TestCaseCategory;
  readonly description: string;
  readonly tags: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly elementWidth: number;
  readonly elementHeight: number;
  readonly elementColor: string;
  readonly background: BackgroundStyle;
  readonly curve: CurveSpec;
  readonly leadInSec: number;
  readonly activeDurationSec: number;
  readonly leadOutSec: number;
  readonly from: ElementState;
  readonly to: ElementState;
  readonly targetFps: 30 | 60;
  readonly timingMode: 'constant' | 'uneven';
  readonly bitrate: number;
  readonly bitrateMode: 'constant' | 'variable';
  readonly seed: number;
}

export interface GroundTruthFrame {
  readonly index: number;
  readonly timestamp: number;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly opacity: number;
  readonly progress: number;
}

export interface EncodedClipInfo {
  readonly fileName: string;
  readonly containerFormat: 'MP4' | 'WebM';
  readonly mimeType: string;
  readonly codec: string;
  readonly width: number;
  readonly height: number;
  readonly fileSizeBytes: number;
  readonly targetBitrate: number;
}

export interface GroundTruthManifest {
  readonly schemaVersion: 1;
  readonly caseId: string;
  readonly title: string;
  readonly category: TestCaseCategory;
  readonly curve: CurveSpec;
  readonly t0Sec: number;
  readonly activeDurationSec: number;
  readonly totalDurationSec: number;
  readonly leadInSec: number;
  readonly leadOutSec: number;
  readonly from: ElementState;
  readonly to: ElementState;
  readonly elementWidth: number;
  readonly elementHeight: number;
  readonly background: BackgroundStyle;
  readonly timingMode: 'constant' | 'uneven';
  readonly targetFps: 30 | 60;
  readonly emptyBackgroundFrameIndex: number | null;
  readonly encoded: EncodedClipInfo;
  readonly frames: readonly GroundTruthFrame[];
}

export interface GeneratedTestClip {
  readonly file: File;
  readonly manifest: GroundTruthManifest;
}
