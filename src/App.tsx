import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_NAME } from './appMeta';
import { ClipInspector } from './components/ClipInspector';
import { StartScreen } from './components/StartScreen';
import { TestLabScreen } from './components/TestLabScreen';
import { Timeline } from './components/Timeline';
import { VideoStage } from './components/VideoStage';
import { SAMPLE_CASE_ID, getTestCaseById } from './lab/cases';
import type { GeneratedTestClip, GroundTruthManifest } from './lab/types';
import {
  THEME_OPTIONS,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from './theme';
import { findNearestFrameIndex, stepFrameIndex } from './video/frameTiming';
import type { LoadedClipData } from './video/types';
import { validateVideoFile } from './video/validation';
import { VideoDecoderClient, type LoadProgress } from './video/workerClient';

type RouteId = 'viewer' | 'test-lab';

function readRouteFromHash(): RouteId {
  if (typeof window === 'undefined') {
    return 'viewer';
  }
  return window.location.hash === '#/test-lab' ? 'test-lab' : 'viewer';
}

function readSystemPrefersDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function getBrowserStorage() {
  return typeof window !== 'undefined' ? window.localStorage : undefined;
}

export function App() {
  const [route, setRoute] = useState<RouteId>(readRouteFromHash);
  const [preference, setPreference] = useState<ThemePreference>(() =>
    loadThemePreference(getBrowserStorage()),
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(readSystemPrefersDark);

  const clientRef = useRef<VideoDecoderClient | null>(null);
  const activeBitmapRef = useRef<ImageBitmap | null>(null);
  const playbackAnchorRef = useRef<{ wallStartMs: number; clipStartSec: number } | null>(null);

  const [clip, setClip] = useState<LoadedClipData | null>(null);
  const [groundTruth, setGroundTruth] = useState<GroundTruthManifest | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [isLoadingClip, setIsLoadingClip] = useState(false);
  const [loadProgress, setLoadProgress] = useState<LoadProgress | null>(null);
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);
  const [sampleProgress, setSampleProgress] = useState<{
    readonly fraction: number;
    readonly detail: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDecodingFrame, setIsDecodingFrame] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const navigate = useCallback((nextRoute: RouteId) => {
    setRoute(nextRoute);
    if (nextRoute !== 'viewer') {
      setIsPlaying(false);
    }
    const targetHash = nextRoute === 'test-lab' ? '#/test-lab' : '#/';
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(readRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const replaceBitmap = useCallback((next: ImageBitmap | null) => {
    const previous = activeBitmapRef.current;
    activeBitmapRef.current = next;
    setBitmap(next);
    if (previous && previous !== next) {
      previous.close();
    }
  }, []);

  useEffect(() => {
    const client = new VideoDecoderClient();
    clientRef.current = client;
    return () => {
      client.terminate();
      clientRef.current = null;
      if (activeBitmapRef.current) {
        activeBitmapRef.current.close();
        activeBitmapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (preference === 'auto') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = preference;
    }
    saveThemePreference(getBrowserStorage(), preference);
  }, [preference]);

  const handleSelectFile = useCallback(
    async (file: File, attachedTruth: GroundTruthManifest | null = null) => {
      const validation = validateVideoFile(file.name, file.type);
      if (!validation.ok) {
        setLoadError(validation.error ?? 'Unsupported file type.');
        return;
      }

      const client = clientRef.current;
      if (!client) {
        return;
      }

      setIsPlaying(false);
      setLoadError(null);
      setDecodeError(null);
      setIsLoadingClip(true);
      setLoadProgress({
        stage: 'reading',
        fraction: 0.05,
        detail: 'Checking file format and video codec…',
      });

      try {
        const loaded = await client.loadFile(file, (progress) => setLoadProgress(progress));
        replaceBitmap(null);
        setClip(loaded);
        setGroundTruth(attachedTruth);
        setCurrentIndex(0);
      } catch (error) {
        if (error instanceof Error && error.message === 'Replaced by a newer clip.') {
          return;
        }
        setLoadError(error instanceof Error ? error.message : 'Could not open this video file.');
      } finally {
        setIsLoadingClip(false);
        setLoadProgress(null);
      }
    },
    [replaceBitmap],
  );

  const handleOpenGeneratedClip = useCallback(
    (generated: GeneratedTestClip) => {
      navigate('viewer');
      void handleSelectFile(generated.file, generated.manifest);
    },
    [handleSelectFile, navigate],
  );

  const handleTrySample = useCallback(async () => {
    const sampleCase = getTestCaseById(SAMPLE_CASE_ID);
    if (!sampleCase || isGeneratingSample || isLoadingClip) {
      return;
    }

    setLoadError(null);
    setIsGeneratingSample(true);
    setSampleProgress({ fraction: 0.03, detail: 'Preparing sample animation…' });

    try {
      const { generateTestClip } = await import('./lab/generator');
      const generated = await generateTestClip(sampleCase, (fraction, detail) => {
        setSampleProgress({ fraction, detail });
      });
      setIsGeneratingSample(false);
      setSampleProgress(null);
      await handleSelectFile(generated.file, generated.manifest);
    } catch (error) {
      setIsGeneratingSample(false);
      setSampleProgress(null);
      setLoadError(
        error instanceof Error ? error.message : 'Could not generate the sample video.',
      );
    }
  }, [handleSelectFile, isGeneratingSample, isLoadingClip]);

  const handleCloseClip = useCallback(async () => {
    setIsPlaying(false);
    setClip(null);
    setGroundTruth(null);
    setCurrentIndex(0);
    setDecodeError(null);
    setLoadError(null);
    replaceBitmap(null);
    try {
      await clientRef.current?.disposeActiveClip();
    } catch {
      // Ignore cleanup errors when closing a clip.
    }
  }, [replaceBitmap]);

  useEffect(() => {
    if (!clip) {
      return;
    }
    const client = clientRef.current;
    if (!client) {
      return;
    }

    let cancelled = false;
    setIsDecodingFrame(true);
    setDecodeError(null);

    client
      .requestFrame(currentIndex)
      .then((result) => {
        if (!result) {
          return;
        }
        if (cancelled) {
          result.bitmap.close();
          return;
        }
        replaceBitmap(result.bitmap);
        setIsDecodingFrame(false);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof Error && error.message === 'Clip closed.') {
          return;
        }
        setDecodeError(
          error instanceof Error ? error.message : 'Could not decode this video frame.',
        );
        setIsDecodingFrame(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clip, currentIndex, replaceBitmap]);

  // Real-timestamp playback loop (never advances by fixed frameNumber / fps).
  useEffect(() => {
    if (!isPlaying || !clip || clip.frames.length < 2 || route !== 'viewer') {
      playbackAnchorRef.current = null;
      return;
    }

    const firstTs = clip.frames[0]!.timestamp;
    const lastTs = clip.frames[clip.frames.length - 1]!.timestamp;
    const startTs = clip.frames[currentIndex]?.timestamp ?? firstTs;
    const initialClipSec = startTs >= lastTs ? firstTs : startTs;
    if (startTs >= lastTs) {
      setCurrentIndex(0);
    }

    playbackAnchorRef.current = {
      wallStartMs: performance.now(),
      clipStartSec: initialClipSec,
    };

    let rafId = 0;
    const tick = (nowMs: number) => {
      const anchor = playbackAnchorRef.current;
      if (!anchor) {
        return;
      }
      const elapsedSec = (nowMs - anchor.wallStartMs) / 1000;
      const targetSec = anchor.clipStartSec + elapsedSec;
      if (targetSec >= lastTs) {
        setCurrentIndex(clip.frames.length - 1);
        setIsPlaying(false);
        return;
      }
      const nextIndex = findNearestFrameIndex(clip.frames, targetSec);
      setCurrentIndex((prev) => (prev === nextIndex ? prev : nextIndex));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      playbackAnchorRef.current = null;
    };
    // Intentionally start playback anchor only when play toggles, route changes, or clip changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, clip, route]);

  const handleSelectFrameIndex = useCallback(
    (index: number) => {
      if (!clip) {
        return;
      }
      setIsPlaying(false);
      setCurrentIndex(stepFrameIndex(index, 0, clip.frames.length));
    },
    [clip],
  );

  const handleTogglePlay = useCallback(() => {
    if (!clip || clip.frames.length < 2) {
      return;
    }
    setIsPlaying((playing) => !playing);
  }, [clip]);

  useEffect(() => {
    if (!clip || route !== 'viewer') {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) =>
          stepFrameIndex(prev, event.shiftKey ? 10 : 1, clip.frames.length),
        );
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) =>
          stepFrameIndex(prev, event.shiftKey ? -10 : -1, clip.frames.length),
        );
      } else if (event.key === 'Home') {
        event.preventDefault();
        setIsPlaying(false);
        setCurrentIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setIsPlaying(false);
        setCurrentIndex(clip.frames.length - 1);
      } else if (event.key === ' ' && tag !== 'button') {
        event.preventDefault();
        setIsPlaying((playing) => !playing);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clip, route]);

  const resolvedTheme = resolveTheme(preference, systemPrefersDark);
  const currentFrame = clip?.frames[currentIndex];

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <svg
              className="brand-mark"
              width="24"
              height="24"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
            >
              <rect width="32" height="32" rx="7" className="mark-bg" />
              <rect x="6" y="6" width="12" height="12" rx="2" className="mark-box" strokeWidth="2" />
              <path
                d="M10 23C15 23 15 11 25 9"
                className="mark-curve"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray="2.5 2.5"
              />
              <circle cx="25" cy="9" r="2.2" className="mark-dot" />
            </svg>
            <span className="brand-name">{APP_NAME}</span>
            <nav className="top-nav" aria-label="Primary navigation">
              <button
                type="button"
                className="nav-tab"
                aria-current={route === 'viewer' ? 'page' : undefined}
                onClick={() => navigate('viewer')}
              >
                Viewer
              </button>
              <button
                type="button"
                className="nav-tab"
                aria-current={route === 'test-lab' ? 'page' : undefined}
                onClick={() => navigate('test-lab')}
              >
                Test Lab
              </button>
            </nav>
          </div>

          <div className="topbar-actions">
            {route === 'viewer' && clip ? (
              <button type="button" className="ghost-button" onClick={() => void handleCloseClip()}>
                Open another clip
              </button>
            ) : null}

            <div className="theme-control" role="group" aria-label="Colour theme">
              {THEME_OPTIONS.map((option) => {
                const active = preference === option.value;
                const text =
                  option.value === 'auto' && preference === 'auto'
                    ? `${option.label} (${resolvedTheme})`
                    : option.label;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className="theme-option"
                    aria-pressed={active}
                    onClick={() => setPreference(option.value)}
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {route === 'test-lab' ? (
        <TestLabScreen onOpenGeneratedClip={handleOpenGeneratedClip} />
      ) : clip && currentFrame ? (
        <main className="workspace-main">
          <div className="workspace-grid">
            <VideoStage
              metadata={clip.metadata}
              currentFrame={currentFrame}
              bitmap={bitmap}
              isDecodingFrame={isDecodingFrame}
              decodeError={decodeError}
            />
            <ClipInspector
              metadata={clip.metadata}
              groundTruth={groundTruth}
              onOpenTestLab={() => navigate('test-lab')}
            />
          </div>

          <Timeline
            frames={clip.frames}
            timing={clip.metadata.timing}
            filmstrip={clip.filmstrip}
            currentIndex={currentIndex}
            isPlaying={isPlaying}
            onSelectIndex={handleSelectFrameIndex}
            onTogglePlay={handleTogglePlay}
          />
        </main>
      ) : (
        <StartScreen
          isLoading={isLoadingClip}
          isGeneratingSample={isGeneratingSample}
          progress={loadProgress}
          sampleProgress={sampleProgress}
          errorMessage={loadError}
          onFileSelected={(file) => void handleSelectFile(file)}
          onTrySample={() => void handleTrySample()}
          onOpenTestLab={() => navigate('test-lab')}
          onDismissError={() => setLoadError(null)}
        />
      )}
    </div>
  );
}
