import { useEffect, useState } from 'react';
import {
  APP_NAME,
  APP_TAGLINE,
  CURRENT_MILESTONE,
  MILESTONE_LIST,
  formatMilestoneLabel,
  formatMilestoneStatus,
} from './appMeta';
import {
  THEME_OPTIONS,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from './theme';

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

// Static schematic illustrating the planned curve view (Milestone 4).
// Contains no real video measurements.
const SAMPLE_DOTS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 40, y: 170 },
  { x: 67, y: 163 },
  { x: 91, y: 145 },
  { x: 115, y: 120 },
  { x: 143, y: 93 },
  { x: 178, y: 68 },
  { x: 224, y: 49 },
  { x: 292, y: 40 },
];

export function App() {
  const [preference, setPreference] = useState<ThemePreference>(() =>
    loadThemePreference(getBrowserStorage()),
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(readSystemPrefersDark);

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

  const resolvedTheme = resolveTheme(preference, systemPrefersDark);
  const completedCount = MILESTONE_LIST.filter((item) => item.status === 'done').length;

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
            <span className="brand-meta">Milestone {CURRENT_MILESTONE.number} · Setup</span>
          </div>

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
      </header>

      <main className="container">
        <section className="hero-grid" aria-labelledby="page-title">
          <div className="intro-column">
            <p className="status-chip">
              <span className="status-dot" aria-hidden="true" />
              {formatMilestoneLabel(CURRENT_MILESTONE)} — live
            </p>

            <h1 id="page-title" className="title">
              {APP_NAME}
            </h1>
            <p className="description">{APP_TAGLINE}</p>

            <div className="notice">
              <p className="notice-heading">You are looking at the Milestone 0 placeholder</p>
              <p className="notice-body">
                This URL is where the finished app will live. Video loading, tracking, curve
                fitting, and code export replace this screen step by step across Milestones 1 to 7.
              </p>
            </div>

            <dl className="facts" aria-label="Current build facts">
              <div className="fact-row">
                <dt>Where work runs</dt>
                <dd>Inside your browser only (no uploads)</dd>
              </div>
              <div className="fact-row">
                <dt>Outside requests</dt>
                <dd>Blocked by Content-Security-Policy</dd>
              </div>
              <div className="fact-row">
                <dt>Deploy pipeline</dt>
                <dd>GitHub Actions builds and updates this page on push</dd>
              </div>
              <div className="fact-row">
                <dt>Not built yet</dt>
                <dd>Video loader, tracker, curve fitter, code exports</dd>
              </div>
            </dl>
          </div>

          <figure className="schematic-card">
            <div className="schematic-header">
              <span className="schematic-title">Planned curve view</span>
              <span className="schematic-tag">Static illustration</span>
            </div>
            <svg
              className="schematic-svg"
              viewBox="0 0 332 210"
              role="img"
              aria-label="Static illustration showing measured points along a dashed curve from 0 to 1 progress."
            >
              <line x1="40" y1="40" x2="292" y2="40" className="grid-line" />
              <line x1="40" y1="83" x2="292" y2="83" className="grid-line" />
              <line x1="40" y1="127" x2="292" y2="127" className="grid-line" />
              <line x1="40" y1="170" x2="292" y2="170" className="axis-line" />
              <line x1="40" y1="40" x2="40" y2="170" className="axis-line" />

              <text x="28" y="44" className="axis-label" textAnchor="end">
                1.0
              </text>
              <text x="28" y="109" className="axis-label" textAnchor="end">
                0.5
              </text>
              <text x="28" y="174" className="axis-label" textAnchor="end">
                0.0
              </text>
              <text x="40" y="192" className="axis-label" textAnchor="start">
                t0
              </text>
              <text x="166" y="192" className="axis-label" textAnchor="middle">
                frame timestamps
              </text>
              <text x="292" y="192" className="axis-label" textAnchor="end">
                settle
              </text>

              <path
                d="M 40 170 C 110 170, 128 40, 292 40"
                className="curve-fitted"
                fill="none"
                strokeWidth="2.5"
                strokeDasharray="6 4"
              />

              {SAMPLE_DOTS.map((point) => (
                <circle key={point.x} cx={point.x} cy={point.y} r="4" className="curve-measured" />
              ))}
            </svg>
            <figcaption className="schematic-caption">
              <span className="legend-item">
                <span className="legend-dot" aria-hidden="true" />
                Measured frames
              </span>
              <span className="legend-item">
                <span className="legend-dash" aria-hidden="true" />
                Fitted curve
              </span>
              <span className="legend-note">No video loaded yet.</span>
            </figcaption>
          </figure>
        </section>

        <section className="roadmap-section" aria-labelledby="roadmap-heading">
          <div className="roadmap-header">
            <h2 id="roadmap-heading" className="section-title">
              Build roadmap
            </h2>
            <p className="roadmap-progress">
              {completedCount} of {MILESTONE_LIST.length} milestones complete
            </p>
          </div>

          <div
            className="progress-track"
            role="progressbar"
            aria-label="Milestones completed"
            aria-valuenow={completedCount}
            aria-valuemin={0}
            aria-valuemax={MILESTONE_LIST.length}
          >
            <span className="progress-fill" data-step="1-of-8" />
          </div>

          <ol className="roadmap-grid">
            {MILESTONE_LIST.map((milestone) => (
              <li key={milestone.number} className="roadmap-card" data-status={milestone.status}>
                <div className="roadmap-card-top">
                  <span className="roadmap-num">M{milestone.number}</span>
                  <span className="roadmap-pill">{formatMilestoneStatus(milestone.status)}</span>
                </div>
                <p className="roadmap-card-title">{milestone.title}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
