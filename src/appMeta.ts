export interface MilestoneSummary {
  readonly number: number;
  readonly title: string;
  readonly status: 'done' | 'next' | 'planned';
}

export const APP_NAME = 'Motion Decompiler';

export const APP_TAGLINE =
  'Measure a UI animation from a short screen recording and turn it into code, right in your browser.';

export const CURRENT_MILESTONE: MilestoneSummary = {
  number: 0,
  title: 'Project setup and deployment',
  status: 'done',
};

export const MILESTONE_LIST: readonly MilestoneSummary[] = [
  CURRENT_MILESTONE,
  { number: 1, title: 'Load video and step through frames', status: 'next' },
  { number: 2, title: 'Test Lab clip generator', status: 'planned' },
  { number: 3, title: 'Position tracking and manual correction', status: 'planned' },
  { number: 4, title: 'Curve fitting, graph, overlay, and CSS export', status: 'planned' },
  { number: 5, title: 'Scale and opacity measurement', status: 'planned' },
  { number: 6, title: 'GSAP, Motion, and JSON export', status: 'planned' },
  { number: 7, title: 'How it works guide and accuracy table', status: 'planned' },
];

export function formatMilestoneLabel(milestone: MilestoneSummary): string {
  return `Milestone ${milestone.number}: ${milestone.title}`;
}

export function formatMilestoneStatus(status: MilestoneSummary['status']): string {
  switch (status) {
    case 'done':
      return 'Complete';
    case 'next':
      return 'Up next';
    case 'planned':
      return 'Planned';
  }
}
