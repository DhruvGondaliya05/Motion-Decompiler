import { useEffect, useState } from 'react';
import {
  APP_NAME,
  APP_TAGLINE,
  CURRENT_MILESTONE,
  MILESTONE_LIST,
  formatMilestoneLabel,
  formatMilestoneStatus,
} from './appMeta';

type ThemeMode = 'auto' | 'light' | 'dark';

const THEME_LABELS: Record<ThemeMode, string> = {
  auto: 'Theme: system',
  light: 'Theme: light',
  dark: 'Theme: dark',
};

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  auto: 'light',
  light: 'dark',
  dark: 'auto',
};

export function App() {
  const [theme, setTheme] = useState<ThemeMode>('auto');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
  }, [theme]);

  return (
    <div className="page">
      <header className="header">
        <span className="brand">{APP_NAME}</span>
        <button
          type="button"
          className="theme-button"
          onClick={() => setTheme((current) => NEXT_THEME[current])}
          aria-label={`Switch colour theme. Currently ${theme}.`}
        >
          {THEME_LABELS[theme]}
        </button>
      </header>

      <main className="main">
        <section className="panel" aria-labelledby="page-title">
          <p className="status-badge">
            <span className="status-dot" aria-hidden="true" />
            {formatMilestoneLabel(CURRENT_MILESTONE)}
          </p>

          <h1 id="page-title" className="title">
            {APP_NAME}
          </h1>
          <p className="description">{APP_TAGLINE}</p>

          <div className="notice">
            <p className="notice-heading">Setup placeholder</p>
            <p className="notice-body">
              This page confirms the project builds, passes automated checks, and deploys cleanly.
              Video loading and frame-by-frame stepping arrive in Milestone 1.
            </p>
          </div>

          <p className="privacy">
            No uploads, no accounts, no analytics. The deployed page enforces a Content-Security-Policy
            that blocks requests to other websites.
          </p>

          <details className="roadmap">
            <summary className="roadmap-summary">Planned milestones</summary>
            <ol className="roadmap-list">
              {MILESTONE_LIST.map((milestone) => (
                <li key={milestone.number} className="roadmap-item" data-status={milestone.status}>
                  <span>{formatMilestoneLabel(milestone)}</span>
                  <span className="roadmap-status">{formatMilestoneStatus(milestone.status)}</span>
                </li>
              ))}
            </ol>
          </details>
        </section>
      </main>
    </div>
  );
}
