import { describe, expect, it } from 'vitest';
import {
  CURRENT_MILESTONE,
  MILESTONE_LIST,
  formatMilestoneLabel,
  formatMilestoneStatus,
} from './appMeta';

describe('appMeta', () => {
  it('marks Milestones 0 through 7 complete for v1.0 release', () => {
    expect(CURRENT_MILESTONE.number).toBe(7);
    expect(CURRENT_MILESTONE.status).toBe('done');
    expect(MILESTONE_LIST).toHaveLength(8);
    expect(MILESTONE_LIST.every((item) => item.status === 'done')).toBe(true);
    expect(MILESTONE_LIST[7]).toEqual(CURRENT_MILESTONE);
  });

  it('keeps milestone numbers sequential and unique with zero pending milestones', () => {
    const numbers = MILESTONE_LIST.map((item) => item.number);
    expect(numbers).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const nextCount = MILESTONE_LIST.filter((item) => item.status === 'next').length;
    expect(nextCount).toBe(0);
  });

  it('formats milestone labels and statuses in plain English', () => {
    expect(formatMilestoneLabel(CURRENT_MILESTONE)).toBe(
      'Milestone 7: How it works guide and accuracy table',
    );
    expect(formatMilestoneStatus('done')).toBe('Complete');
    expect(formatMilestoneStatus('next')).toBe('Up next');
    expect(formatMilestoneStatus('planned')).toBe('Planned');
  });
});
