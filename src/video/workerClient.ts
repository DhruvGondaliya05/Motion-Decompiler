import type { TrackPositionRequestParams, TrackingResult } from '../tracking/types';
import type { LoadedClipData, WorkerRequest, WorkerResponse } from './types';

export interface DecodedFrameResult {
  readonly frameIndex: number;
  readonly timestamp: number;
  readonly width: number;
  readonly height: number;
  readonly bitmap: ImageBitmap;
}

export interface LoadProgress {
  readonly stage: 'reading' | 'indexing' | 'thumbnails' | 'tracking';
  readonly fraction: number;
  readonly detail: string;
}

interface PendingRequest<T> {
  readonly kind: 'load' | 'frame' | 'track' | 'dispose';
  readonly resolve: (value: T) => void;
  readonly reject: (error: Error) => void;
  readonly onProgress?: (progress: LoadProgress) => void;
}

export class VideoDecoderClient {
  private readonly worker: Worker;
  private nextRequestId = 1;
  private pending = new Map<number, PendingRequest<unknown>>();

  constructor() {
    this.worker = new Worker(new URL('./decoder.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      this.handleMessage(event.data);
    };
    this.worker.onerror = () => {
      const error = new Error(
        'The video decoder worker stopped unexpectedly. Try reloading the clip.',
      );
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
    };
  }

  loadFile(file: File, onProgress?: (progress: LoadProgress) => void): Promise<LoadedClipData> {
    this.cancelPending('Replaced by a newer clip.');
    const requestId = this.nextRequestId++;
    return new Promise<LoadedClipData>((resolve, reject) => {
      this.pending.set(requestId, {
        kind: 'load',
        resolve: resolve as (value: unknown) => void,
        reject,
        onProgress,
      });
      this.post({ type: 'load', requestId, file });
    });
  }

  requestFrame(frameIndex: number): Promise<DecodedFrameResult | null> {
    for (const [id, entry] of this.pending.entries()) {
      if (entry.kind === 'frame') {
        this.pending.delete(id);
        entry.resolve(null);
      }
    }
    const requestId = this.nextRequestId++;
    return new Promise<DecodedFrameResult | null>((resolve, reject) => {
      this.pending.set(requestId, {
        kind: 'frame',
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.post({ type: 'request-frame', requestId, frameIndex });
    });
  }

  trackPosition(
    params: TrackPositionRequestParams,
    onProgress?: (progress: LoadProgress) => void,
  ): Promise<TrackingResult> {
    for (const [id, entry] of this.pending.entries()) {
      if (entry.kind === 'track') {
        this.pending.delete(id);
        entry.reject(new Error('Tracking cancelled.'));
      }
    }
    const requestId = this.nextRequestId++;
    return new Promise<TrackingResult>((resolve, reject) => {
      this.pending.set(requestId, {
        kind: 'track',
        resolve: resolve as (value: unknown) => void,
        reject,
        onProgress,
      });
      this.post({ type: 'track-position', requestId, params });
    });
  }

  cancelTracking(): void {
    for (const [id, entry] of this.pending.entries()) {
      if (entry.kind === 'track') {
        this.pending.delete(id);
        entry.reject(new Error('Tracking cancelled.'));
      }
    }
    this.post({ type: 'cancel-tracking' });
  }

  disposeActiveClip(): Promise<void> {
    this.cancelPending('Clip closed.');
    const requestId = this.nextRequestId++;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(requestId, {
        kind: 'dispose',
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.post({ type: 'dispose', requestId });
    });
  }

  terminate(): void {
    this.cancelPending('Decoder closed.');
    this.worker.terminate();
  }

  private cancelPending(reason: string): void {
    const error = new Error(reason);
    for (const entry of this.pending.values()) {
      entry.reject(error);
    }
    this.pending.clear();
  }

  private post(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }

  private handleMessage(message: WorkerResponse): void {
    const entry = this.pending.get(message.requestId);
    if (!entry) {
      if (message.type === 'frame') {
        message.bitmap.close();
      }
      return;
    }

    switch (message.type) {
      case 'progress':
        entry.onProgress?.({
          stage: message.stage,
          fraction: message.fraction,
          detail: message.detail,
        });
        break;
      case 'loaded':
        this.pending.delete(message.requestId);
        entry.resolve(message.clip);
        break;
      case 'frame':
        this.pending.delete(message.requestId);
        entry.resolve({
          frameIndex: message.frameIndex,
          timestamp: message.timestamp,
          width: message.width,
          height: message.height,
          bitmap: message.bitmap,
        });
        break;
      case 'tracked':
        this.pending.delete(message.requestId);
        entry.resolve(message.result);
        break;
      case 'disposed':
        this.pending.delete(message.requestId);
        entry.resolve(undefined);
        break;
      case 'error':
        this.pending.delete(message.requestId);
        entry.reject(new Error(message.message));
        break;
    }
  }
}
