import { describe, expect, it } from 'vitest';
import {
  buildClipWarnings,
  formatBytes,
  formatCodecLabel,
  formatDeltaMs,
  formatTimestampMs,
  formatUnsupportedCodecMessage,
  normalizeRotation,
  validateVideoFile,
} from './validation';
import { analyzeFrameTiming, buildFrameEntries } from './frameTiming';

describe('video validation', () => {
  it('accepts MP4, MOV, and WebM files and rejects other formats', () => {
    expect(validateVideoFile('demo.mp4', 'video/mp4').ok).toBe(true);
    expect(validateVideoFile('phone.MOV', '').ok).toBe(true);
    expect(validateVideoFile('capture.webm', 'video/webm;codecs=vp9').ok).toBe(true);

    const rejected = validateVideoFile('clip.gif', 'image/gif');
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toContain('MP4, MOV, or WebM');
  });

  it('normalizes rotation metadata to 0, 90, 180, or 270 degrees', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
  });

  it('gives specific guidance for HEVC codecs', () => {
    const msg = formatUnsupportedCodecMessage('hevc', 'hvc1.1.6.L120.90');
    expect(msg).toContain('HEVC');
    expect(msg).toContain('H.264 MP4');
  });

  it('warns on >10s, >1080p pixel count, and VFR without false-warning portrait 1080p', () => {
    const portraitFrames = buildFrameEntries([0, 1 / 60, 2 / 60, 3 / 60], 4 / 60);
    const portraitWarnings = buildClipWarnings({
      durationSec: 4,
      displayWidth: 1080,
      displayHeight: 1920,
      timing: analyzeFrameTiming(portraitFrames),
    });
    expect(portraitWarnings).toEqual([]);

    const heavyFrames = buildFrameEntries([0, 0.016, 0.032, 0.095, 0.111], 12);
    const heavyWarnings = buildClipWarnings({
      durationSec: 12,
      displayWidth: 2560,
      displayHeight: 1440,
      timing: analyzeFrameTiming(heavyFrames),
    });
    expect(heavyWarnings.map((w) => w.code)).toEqual([
      'long-duration',
      'high-resolution',
      'variable-frame-rate',
    ]);
  });

  it('formats sizes, timestamps, gaps, and codec labels cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.00 MB');
    expect(formatTimestampMs(0.1234)).toBe('123.4 ms');
    expect(formatDeltaMs(null)).toBe('first frame');
    expect(formatDeltaMs(16.66)).toBe('16.7 ms');
    expect(formatCodecLabel({ codec: 'avc', codecParameterString: 'avc1.640028' })).toBe(
      'H.264 (AVC) · avc1.640028',
    );
  });
});
