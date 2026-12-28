import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_NAME } from './appMeta';
import { ClipInspector } from './components/ClipInspector';
import { CurveGraphPanel } from './components/CurveGraphPanel';
import { ExportPanel } from './components/ExportPanel';
import { HowItWorksScreen } from './components/HowItWorksScreen';
import { IconClose, IconGitHub, IconMenu } from './components/Icons';
import { LandingPage } from './components/LandingPage';
import { StartScreen } from './components/StartScreen';
import { TestLabScreen } from './components/TestLabScreen';
import { Timeline } from './components/Timeline';
import { TrackingPanel } from './components/TrackingPanel';
import { VideoStage } from './components/VideoStage';
import { evaluateAxisFit, fitTrackedMotion } from './fitting/fit';
import type { AxisName, CssExportSettings, FitChoice } from './fitting/types';
import { SAMPLE_CASE_ID, getTestCaseById } from './lab/cases';
import type { GeneratedTestClip, GroundTruthManifest } from './lab/types';
import { summarizeTrackingResult } from './tracking/errorMetrics';
import type { BoxRect, ManualAnchor, TrackedPoint, TrackingResult } from './tracking/types';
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

type AppRoute = 'landing' | 'viewer' | 'how-it-works' | 'test-lab';

function readRouteFromHash(): AppRoute {
  if (typeof window === 'undefined') {
    return 'landing';
  }
  const hash = window.location.hash;
  if (hash === '#/test-lab') return 'test-lab';
  if (hash === '#/how-it-works') return 'how-it-works';
  if (hash === '#/app') return 'viewer';
  return 'landing';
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
  const [route, setRoute] = useState<AppRoute>(readRouteFromHash);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [preference, setPreference] = useState<ThemePreference>(() =>
    loadThemePreference(getBrowserStorage()),
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(readSystemPrefersDark);

  const clientRef = useRef<VideoDecoderClient | null>(null);
  const activeBitmapRef = useRef<ImageBitmap | null>(null);
  const videoUrlRef = useRef<string | null>(null);

  const [clip, setClip] = useState<LoadedClipData | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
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
  const [isScrubbing, setIsScrubbing] = useState(false);

  // Milestone 3: position tracking state
  const [isDrawingBox, setIsDrawingBox] = useState(false);
  const [refFrameIndex, setRefFrameIndex] = useState<number | null>(null);
  const [refBox, setRefBox] = useState<BoxRect | null>(null);
  const [emptyFrameIndex, setEmptyFrameIndex] = useState<number | null>(null);
  const [trackScale, setTrackScale] = useState(false);
  const [manualAnchors, setManualAnchors] = useState<ManualAnchor[]>([]);
  const [trackingResult, setTrackingResult] = useState<TrackingResult | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [trackingProgress, setTrackingProgress] = useState<LoadProgress | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [showTrail, setShowTrail] = useState(true);

  // Milestone 4: curve fitting & CSS export state
  const [selectedAxisName, setSelectedAxisName] = useState<AxisName>('x');
  const [selectedChoiceOverride, setSelectedChoiceOverride] = useState<FitChoice | null>(null);
  const [showGhostOverlay, setShowGhostOverlay] = useState(true);
  const [exportSettings, setExportSettings] = useState<CssExportSettings>({
    recordingScale: 1,
    slowMoFactor: 1,
  });

  const resetTrackingState = useCallback(() => {
    clientRef.current?.cancelTracking();
    setIsDrawingBox(false);
    setRefFrameIndex(null);
    setRefBox(null);
    setEmptyFrameIndex(null);
    setManualAnchors([]);
    setTrackingResult(null);
    setIsTracking(false);
    setTrackingProgress(null);
    setTrackingError(null);
    setSelectedChoiceOverride(null);
  }, []);

  const motionFit = useMemo(
    () =>
      trackingResult
        ? fitTrackedMotion(trackingResult.points, {
            refBox: trackingResult.refBox,
            trackScale: trackingResult.trackScale,
            emptyFrameIndex: trackingResult.emptyFrameIndex,
            invisibleCandidateFrameIndices: trackingResult.invisibleCandidateFrameIndices,
          })
        : null,
    [trackingResult],
  );

  const activeAxisFit = useMemo(() => {
    if (!motionFit || motionFit.mode === 'none' || motionFit.mode === 'unreliable') {
      return null;
    }
    if (selectedAxisName === 'scale' && motionFit.scaleAxis) {
      return motionFit.scaleAxis;
    }
    if (selectedAxisName === 'opacity' && motionFit.opacityAxis) {
      return motionFit.opacityAxis;
    }
    if (selectedAxisName === 'y' && motionFit.yAxis) {
      return motionFit.yAxis;
    }
    if (selectedAxisName === 'x' && motionFit.xAxis) {
      return motionFit.xAxis;
    }
    return motionFit.primary;
  }, [motionFit, selectedAxisName]);

  const selectedChoice: FitChoice =
    selectedChoiceOverride ?? activeAxisFit?.recommendation ?? 'bezier';

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    setIsMobileMenuOpen(false);
    if (nextRoute !== 'viewer') {
      setIsPlaying(false);
      setIsScrubbing(false);
    }
    const targetHash =
      nextRoute === 'test-lab'
        ? '#/test-lab'
        : nextRoute === 'how-it-works'
          ? '#/how-it-works'
          : nextRoute === 'viewer'
            ? '#/app'
            : '#/';
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(readRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    const onResize = () => {
      if (window.innerWidth > 960) {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [isMobileMenuOpen]);

  const replaceBitmap = useCallback((next: ImageBitmap | null) => {
    const previous = activeBitmapRef.current;
    activeBitmapRef.current = next;
    setBitmap(next);
    if (previous && previous !== next) {
      previous.close();
    }
  }, []);

  const replaceVideoUrl = useCallback((nextUrl: string | null) => {
    const previous = videoUrlRef.current;
    videoUrlRef.current = nextUrl;
    setVideoUrl(nextUrl);
    if (previous && previous !== nextUrl) {
      URL.revokeObjectURL(previous);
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
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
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
      setIsScrubbing(false);
      resetTrackingState();
      setClip(null);
      setGroundTruth(null);
      setCurrentIndex(0);
      replaceBitmap(null);
      replaceVideoUrl(null);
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
        replaceVideoUrl(URL.createObjectURL(file));
        setClip(loaded);
        setGroundTruth(attachedTruth);
        navigate('viewer');
        // Open clips on the last frame where UI animations normally finish at rest.
        setCurrentIndex(Math.max(0, loaded.frames.length - 1));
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
    [navigate, replaceBitmap, replaceVideoUrl, resetTrackingState],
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
    setIsScrubbing(false);
    resetTrackingState();
    setClip(null);
    setGroundTruth(null);
    setCurrentIndex(0);
    setDecodeError(null);
    setLoadError(null);
    replaceBitmap(null);
    replaceVideoUrl(null);
    try {
      await clientRef.current?.disposeActiveClip();
    } catch {
      // Ignore cleanup errors when closing a clip.
    }
  }, [replaceBitmap, replaceVideoUrl, resetTrackingState]);

  useEffect(() => {
    if (!clip || isPlaying || isScrubbing) {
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
  }, [clip, currentIndex, isPlaying, isScrubbing, replaceBitmap]);

  const handlePlaybackTime = useCallback(
    (timeSec: number) => {
      if (!clip || clip.frames.length === 0) return;
      const nextIndex = findNearestFrameIndex(clip.frames, timeSec);
      setCurrentIndex((prev) => (prev === nextIndex ? prev : nextIndex));
    },
    [clip],
  );

  const handlePlaybackEnded = useCallback(() => {
    setIsPlaying(false);
  }, []);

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

  const handleCommitBox = useCallback((rect: BoxRect, frameIndex: number) => {
    setRefBox(rect);
    setRefFrameIndex(frameIndex);
    setIsDrawingBox(false);
    setManualAnchors([]);
    setTrackingResult(null);
    setTrackingError(null);
    setSelectedChoiceOverride(null);
  }, []);

  const handleManualDragCenter = useCallback(
    (frameIndex: number, centerX: number, centerY: number) => {
      if (!clip || !trackingResult) {
        return;
      }
      const frame = clip.frames[frameIndex];
      if (!frame) {
        return;
      }
      setManualAnchors((prev) => {
        const filtered = prev.filter((item) => item.frameIndex !== frameIndex);
        return [...filtered, { frameIndex, x: centerX, y: centerY }];
      });
      setTrackingResult((prev) => {
        if (!prev) return prev;
        const updatedPoints: TrackedPoint[] = prev.points.map((pt) =>
          pt.frameIndex === frameIndex
            ? {
                ...pt,
                x: centerX,
                y: centerY,
                confidence: 1,
                status: 'manual',
                usedFullFrameSearch: false,
                visibleFraction: 1,
              }
            : pt,
        );
        return summarizeTrackingResult({
          refFrameIndex: prev.refFrameIndex,
          refBox: prev.refBox,
          emptyFrameIndex: prev.emptyFrameIndex,
          trackScale: prev.trackScale,
          maskKeptFraction: prev.maskKeptFraction,
          points: updatedPoints,
          elapsedMs: prev.elapsedMs,
        });
      });
    },
    [clip, trackingResult],
  );

  const runTracking = useCallback(
    async (options?: { startFromFrameIndex?: number; emptyFrameIndexOverride?: number | null }) => {
      const client = clientRef.current;
      if (!client || !clip || !refBox || refFrameIndex === null) {
        return;
      }

      setIsPlaying(false);
      setIsDrawingBox(false);
      setTrackingError(null);
      setIsTracking(true);
      setTrackingProgress({
        stage: 'tracking',
        fraction: 0.02,
        detail: 'Preparing tracker…',
      });

      const resolvedEmptyIndex =
        options?.emptyFrameIndexOverride !== undefined
          ? options.emptyFrameIndexOverride
          : emptyFrameIndex;
      const isPartialRetrack = options?.startFromFrameIndex !== undefined;
      const startFrom = options?.startFromFrameIndex;
      const direction =
        isPartialRetrack && startFrom !== undefined
          ? startFrom > refFrameIndex
            ? 'forward'
            : 'backward'
          : 'both';

      try {
        const result = await client.trackPosition(
          {
            refFrameIndex,
            refBox,
            emptyFrameIndex: resolvedEmptyIndex,
            trackScale,
            anchors: manualAnchors,
            ...(isPartialRetrack && startFrom !== undefined
              ? {
                  startFromFrameIndex: startFrom,
                  direction,
                  existingPoints: trackingResult?.points,
                }
              : {}),
          },
          (progress) => setTrackingProgress(progress),
        );
        setSelectedChoiceOverride(null);
        setTrackingResult(result);
      } catch (error) {
        if (error instanceof Error && error.message === 'Tracking cancelled.') {
          return;
        }
        setTrackingError(error instanceof Error ? error.message : 'Position tracking failed.');
      } finally {
        setIsTracking(false);
        setTrackingProgress(null);
      }
    },
    [clip, emptyFrameIndex, manualAnchors, refBox, refFrameIndex, trackScale, trackingResult],
  );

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
      } else if (event.key === 'Escape' && isDrawingBox) {
        setIsDrawingBox(false);
      } else if (event.key === ' ' && tag !== 'button') {
        event.preventDefault();
        setIsPlaying((playing) => !playing);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clip, isDrawingBox, route]);

  const activeTrackPoint = useMemo(
    () => trackingResult?.points.find((pt) => pt.frameIndex === currentIndex) ?? null,
    [currentIndex, trackingResult],
  );

  const currentFrame = clip?.frames[currentIndex];

  const ghostState = useMemo(() => {
    if (!showGhostOverlay || !motionFit || !activeAxisFit || !currentFrame || !activeTrackPoint) {
      return null;
    }
    const ts = currentFrame.timestamp;
    const x = motionFit.xAxis
      ? motionFit.xAxis.prepared.startValue +
        evaluateAxisFit(
          motionFit.xAxis,
          motionFit.xAxis === activeAxisFit ? selectedChoice : motionFit.xAxis.recommendation,
          ts,
        ) *
          motionFit.xAxis.prepared.distancePx
      : activeTrackPoint.x;
    const y = motionFit.yAxis
      ? motionFit.yAxis.prepared.startValue +
        evaluateAxisFit(
          motionFit.yAxis,
          motionFit.yAxis === activeAxisFit ? selectedChoice : motionFit.yAxis.recommendation,
          ts,
        ) *
          motionFit.yAxis.prepared.distancePx
      : activeTrackPoint.y;
    const scale = motionFit.scaleAxis
      ? motionFit.scaleAxis.prepared.startValue +
        evaluateAxisFit(
          motionFit.scaleAxis,
          motionFit.scaleAxis === activeAxisFit
            ? selectedChoice
            : motionFit.scaleAxis.recommendation,
          ts,
        ) *
          motionFit.scaleAxis.prepared.distancePx
      : activeTrackPoint.scale;
    const opacity = motionFit.opacityAxis
      ? Math.max(
          0,
          Math.min(
            1,
            motionFit.opacityAxis.prepared.startValue +
              evaluateAxisFit(
                motionFit.opacityAxis,
                motionFit.opacityAxis === activeAxisFit
                  ? selectedChoice
                  : motionFit.opacityAxis.recommendation,
                ts,
              ) *
                motionFit.opacityAxis.prepared.distancePx,
          ),
        )
      : activeTrackPoint.opacity ?? 1;
    return { x, y, scale, opacity };
  }, [activeAxisFit, activeTrackPoint, currentFrame, motionFit, selectedChoice, showGhostOverlay]);

  const resolvedTheme = resolveTheme(preference, systemPrefersDark);

  return (
    <div className="page">
      <header className="topbar" data-scrolled={isScrolled ? 'true' : 'false'}>
        <div className="topbar-inner">
          <div className="brand-group">
            <button
              type="button"
              onClick={() => navigate('landing')}
              aria-label={`${APP_NAME} home`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                padding: 0,
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <svg
                className="brand-mark"
                width="24"
                height="24"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <rect width="256" height="256" rx="64" className="mark-bg" />
                <g transform="translate(36 36) scale(0.72)">
                  <path
                    fill="#f5f7fa"
                    d="M44 20H94A15 15 0 0 1 94 50H58A8 8 0 0 0 50 58V94A15 15 0 0 1 20 94V44A24 24 0 0 1 44 20Z"
                  />
                  <path
                    fill="#f5f7fa"
                    d="M212 236H162A15 15 0 0 1 162 206H198A8 8 0 0 0 206 198V162A15 15 0 0 1 236 162V212A24 24 0 0 1 212 236Z"
                  />
                  <path
                    fill="#6e9eff"
                    fillRule="evenodd"
                    d="M52 177A25 25 0 1 1 51.9 177Z M52 191A11 11 0 1 0 52.1 191Z"
                  />
                  <path
                    fill="#6e9eff"
                    d="M70 189C76.4 189.1 83 187.5 88.2 183.7C91.5 181.4 94.3 178.4 96.7 175.2C98.8 172.4 100.6 169.4 102.2 166.3C118.9 132.6 121.3 91.9 146.5 62.6C149.9 58.7 153.7 55.3 157.9 52.4C163.2 48.6 169.1 45.8 175.2 43.9C181.9 41.9 189 41 196 41L196 67C189.1 67 182 68.3 175.9 71.7C172.1 73.8 168.8 76.6 166 79.9C163.6 82.5 161.6 85.3 159.8 88.2C140.1 121.9 139.4 164.4 114 195.1C110.8 198.8 107.2 202.2 103.2 205C99 208 94.4 210.3 89.5 211.9C83.2 214.1 76.6 215 70 215Z"
                  />
                  <circle cx="204" cy="54" r="26" fill="#f59142" />
                </g>
              </svg>
              <span className="brand-name">{APP_NAME}</span>
            </button>
            {route === 'viewer' && clip ? (
              <span className="topbar-clip-name" title={clip.metadata.fileName}>
                {clip.metadata.fileName}
              </span>
            ) : null}
          </div>

          <nav className="top-nav" aria-label="Primary navigation">
            <button
              type="button"
              className="nav-tab"
              aria-current={route === 'landing' ? 'page' : undefined}
              onClick={() => navigate('landing')}
            >
              Home
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={route === 'how-it-works' ? 'page' : undefined}
              onClick={() => navigate('how-it-works')}
            >
              How it works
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

          <div className="topbar-actions">
            {route === 'viewer' && clip ? (
              <button type="button" className="ghost-button" onClick={() => void handleCloseClip()}>
                Open another clip
              </button>
            ) : clip ? (
              <button type="button" className="ghost-button" onClick={() => navigate('viewer')}>
                Return to clip
              </button>
            ) : route === 'landing' ? (
              <button
                type="button"
                className="primary-button"
                style={{ padding: '5px 12px', fontSize: '0.8rem', borderRadius: 'var(--radius-pill)' }}
                onClick={() => navigate('viewer')}
              >
                Try it out
              </button>
            ) : null}

            <a
              className="topbar-github-link"
              href="https://github.com/DhruvGondaliya05/Motion-Decompiler"
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub repository"
              title="View source on GitHub"
            >
              <IconGitHub />
            </a>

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

          <div className="mobile-topbar-actions">
            {route === 'landing' && !clip ? (
              <button
                type="button"
                className="primary-button mobile-cta-btn"
                onClick={() => navigate('viewer')}
              >
                Try it out
              </button>
            ) : null}
            <button
              type="button"
              className="mobile-menu-btn"
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            >
              {isMobileMenuOpen ? <IconClose size={18} /> : <IconMenu size={18} />}
            </button>
          </div>
        </div>

        {isMobileMenuOpen ? (
          <>
            <div
              className="mobile-menu-backdrop"
              aria-hidden="true"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <div id="mobile-nav-drawer" className="mobile-menu-panel" role="dialog" aria-label="Menu">
              <nav className="mobile-menu-nav" aria-label="Mobile navigation">
                <button
                  type="button"
                  className="mobile-menu-link"
                  aria-current={route === 'landing' ? 'page' : undefined}
                  onClick={() => navigate('landing')}
                >
                  Home
                </button>
                <button
                  type="button"
                  className="mobile-menu-link"
                  aria-current={route === 'how-it-works' ? 'page' : undefined}
                  onClick={() => navigate('how-it-works')}
                >
                  How it works
                </button>
                <button
                  type="button"
                  className="mobile-menu-link"
                  aria-current={route === 'test-lab' ? 'page' : undefined}
                  onClick={() => navigate('test-lab')}
                >
                  Test Lab
                </button>
              </nav>

              {clip ? (
                <div className="mobile-menu-section">
                  {route === 'viewer' ? (
                    <button
                      type="button"
                      className="ghost-button mobile-menu-action"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        void handleCloseClip();
                      }}
                    >
                      Open another clip
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary-button mobile-menu-action"
                      onClick={() => navigate('viewer')}
                    >
                      Return to clip
                    </button>
                  )}
                </div>
              ) : null}

              <div className="mobile-menu-divider" />

              <div className="mobile-menu-theme-row">
                <span className="mobile-menu-label">Theme</span>
                <div className="theme-control mobile-theme-control" role="group" aria-label="Mobile colour theme">
                  {THEME_OPTIONS.map((option) => {
                    const active = preference === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className="theme-option mobile-theme-option"
                        aria-pressed={active}
                        onClick={() => setPreference(option.value)}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <a
                className="mobile-menu-github"
                href="https://github.com/DhruvGondaliya05/Motion-Decompiler"
                target="_blank"
                rel="noreferrer"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <IconGitHub size={16} />
                <span>View on GitHub</span>
              </a>
            </div>
          </>
        ) : null}
      </header>

      {route === 'landing' ? (
        <LandingPage
          onTryItOut={() => navigate('viewer')}
          onTrySample={() => {
            navigate('viewer');
            void handleTrySample();
          }}
          onOpenHowItWorks={() => navigate('how-it-works')}
          onOpenTestLab={() => navigate('test-lab')}
          isGeneratingSample={isGeneratingSample}
        />
      ) : route === 'test-lab' ? (
        <TestLabScreen onOpenGeneratedClip={handleOpenGeneratedClip} />
      ) : route === 'how-it-works' ? (
        <HowItWorksScreen
          clip={clip}
          motionFit={motionFit}
          activeAxisFit={activeAxisFit}
          isGeneratingSample={isGeneratingSample}
          onTrySample={() => {
            navigate('viewer');
            void handleTrySample();
          }}
          onOpenWorkspace={() => navigate('viewer')}
        />
      ) : clip && currentFrame ? (
        <main className="workspace-main">
          <div className="workspace-grid">
            <div className="workspace-primary">
              <VideoStage
                metadata={clip.metadata}
                videoUrl={videoUrl}
                isPlaying={isPlaying}
                isScrubbing={isScrubbing}
                currentFrame={currentFrame}
                bitmap={bitmap}
                isDecodingFrame={isDecodingFrame}
                decodeError={decodeError}
                isDrawingBox={isDrawingBox}
                refFrameIndex={refFrameIndex}
                refBox={refBox}
                activeTrackPoint={activeTrackPoint}
                allTrackPoints={trackingResult?.points ?? []}
                ghostState={ghostState}
                showTrail={showTrail}
                onCommitBox={handleCommitBox}
                onManualDragCenter={handleManualDragCenter}
                onPlaybackTime={handlePlaybackTime}
                onPlaybackEnded={handlePlaybackEnded}
                onJumpToStart={() => handleSelectFrameIndex(0)}
                onJumpToEnd={() => handleSelectFrameIndex(clip.frames.length - 1)}
                frameCount={clip.frames.length}
              />

              <Timeline
                frames={clip.frames}
                timing={clip.metadata.timing}
                filmstrip={clip.filmstrip}
                currentIndex={currentIndex}
                isPlaying={isPlaying}
                refFrameIndex={refFrameIndex}
                emptyFrameIndex={emptyFrameIndex}
                trackPoints={trackingResult?.points ?? []}
                onSelectIndex={handleSelectFrameIndex}
                onTogglePlay={handleTogglePlay}
                onScrubStateChange={setIsScrubbing}
              />

              {motionFit && activeAxisFit ? (
                <CurveGraphPanel
                  motionFit={motionFit}
                  activeAxis={activeAxisFit}
                  selectedChoice={selectedChoice}
                  frames={clip.frames}
                  currentTimestamp={currentFrame.timestamp}
                  showGhostOverlay={showGhostOverlay}
                  onSelectAxis={(axis) => {
                    setSelectedAxisName(axis);
                    setSelectedChoiceOverride(null);
                  }}
                  onSelectChoice={setSelectedChoiceOverride}
                  onToggleGhostOverlay={() => setShowGhostOverlay((v) => !v)}
                  onScrubToFrame={handleSelectFrameIndex}
                  onScrubStateChange={setIsScrubbing}
                />
              ) : null}
            </div>

            <aside className="inspector-rail" aria-label="Tracking and export controls">
              <div className="stepper-bar" aria-label="Workflow progress">
                <div className="stepper-item" data-state={refBox ? 'done' : 'active'}>
                  <span className="stepper-step">1 Select</span>
                </div>
                <div
                  className="stepper-item"
                  data-state={trackingResult ? 'done' : refBox ? 'active' : 'pending'}
                >
                  <span className="stepper-step">2 Measure</span>
                </div>
                <div className="stepper-item" data-state={motionFit ? 'active' : 'pending'}>
                  <span className="stepper-step">3 Export</span>
                </div>
              </div>

              <TrackingPanel
                currentFrameIndex={currentIndex}
                activeTrackPoint={activeTrackPoint}
                refFrameIndex={refFrameIndex}
                refBox={refBox}
                emptyFrameIndex={emptyFrameIndex}
                trackScale={trackScale}
                isDrawingBox={isDrawingBox}
                isTracking={isTracking}
                trackingProgress={trackingProgress}
                trackingError={trackingError}
                trackingResult={trackingResult}
                manualAnchors={manualAnchors}
                showTrail={showTrail}
                groundTruth={groundTruth}
                endNotVisible={motionFit?.endNotVisible ?? false}
                partialReason={motionFit?.partialReason ?? null}
                onToggleDrawBox={() => {
                  setIsPlaying(false);
                  setIsDrawingBox((drawing) => !drawing);
                }}
                onClearSelection={resetTrackingState}
                onToggleEmptyFrame={() =>
                  setEmptyFrameIndex((prev) => (prev === currentIndex ? null : currentIndex))
                }
                onUseEmptyFrameAndRetrack={(frameIndex) => {
                  setEmptyFrameIndex(frameIndex);
                  void runTracking({ emptyFrameIndexOverride: frameIndex });
                }}
                onToggleTrackScale={() => setTrackScale((enabled) => !enabled)}
                onTrackPosition={() => void runTracking()}
                onCancelTracking={() => {
                  clientRef.current?.cancelTracking();
                  setIsTracking(false);
                  setTrackingProgress(null);
                }}
                onRetrackFromCurrent={() => void runTracking({ startFromFrameIndex: currentIndex })}
                onJumpToFrame={handleSelectFrameIndex}
                onToggleTrail={() => setShowTrail((shown) => !shown)}
              />

              {trackingResult && motionFit ? (
                <ExportPanel
                  metadata={clip.metadata}
                  trackingResult={trackingResult}
                  motionFit={motionFit}
                  activeAxis={activeAxisFit}
                  selectedChoice={selectedChoice}
                  settings={exportSettings}
                  groundTruth={groundTruth}
                  medianFrameGapMs={clip.metadata.timing.medianGapMs}
                  onSelectChoice={setSelectedChoiceOverride}
                  onChangeSettings={setExportSettings}
                />
              ) : null}

              <ClipInspector
                metadata={clip.metadata}
                groundTruth={groundTruth}
                onOpenTestLab={() => navigate('test-lab')}
              />
            </aside>
          </div>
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
          onOpenHowItWorks={() => navigate('how-it-works')}
          onDismissError={() => setLoadError(null)}
        />
      )}
    </div>
  );
}
