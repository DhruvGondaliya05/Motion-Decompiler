import { describe, expect, it } from 'vitest';
import {
  CURRENT_MILESTONE,
  MILESTONE_LIST,
  formatMilestoneLabel,
  formatMilestoneStatus,
} from './appMeta';

describe('appMeta', () => {
  it('starts at Milestone 0 marked complete and Milestone 1 up next', () => {
    expect(CURRENT_MILESTONE.number).toBe(0);
    expect(CURRENT_MILESTONE.status).toBe('done');
    expect(MILESTONE_LIST).toHaveLength(8);
    expect(MILESTONE_LIST[0]).toEqual(CURRENT_MILESTONE);
    expect(MILESTONE_LIST[1]?.number).toBe(1);
    expect(MILESTONE_LIST[1]?.status).toBe('next');
  });

  it('formats milestone labels and statuses in plain English', () => {
    expect(formatMilestoneLabel(CURRENT_MILESTONE)).toBe(
      'Milestone 0: Project setup and deployment',
    );
    expect(formatMilestoneStatus('done')).toBe('Complete');
    expect(formatMilestoneStatus('next')).toBe('Up next');
    expect(formatMilestoneStatus('planned')).toBe('Planned');
  });
});
