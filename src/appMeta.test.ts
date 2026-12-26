import { describe, expect, it } from 'vitest';
import {
  CURRENT_MILESTONE,
  MILESTONE_LIST,
  formatMilestoneLabel,
  formatMilestoneStatus,
} from './appMeta';

describe('appMeta', () => {
  it('marks Milestones 0 through 3 complete and Milestone 4 up next', () => {
    expect(CURRENT_MILESTONE.number).toBe(3);
    expect(CURRENT_MILESTONE.status).toBe('done');
    expect(MILESTONE_LIST).toHaveLength(8);
    expect(MILESTONE_LIST[0]?.status).toBe('done');
    expect(MILESTONE_LIST[1]?.status).toBe('done');
    expect(MILESTONE_LIST[2]?.status).toBe('done');
    expect(MILESTONE_LIST[3]).toEqual(CURRENT_MILESTONE);
    expect(MILESTONE_LIST[4]?.number).toBe(4);
    expect(MILESTONE_LIST[4]?.status).toBe('next');
  });

  it('keeps milestone numbers sequential and unique with exactly one next step', () => {
    const numbers = MILESTONE_LIST.map((item) => item.number);
    expect(numbers).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const nextCount = MILESTONE_LIST.filter((item) => item.status === 'next').length;
    expect(nextCount).toBe(1);
  });

  it('formats milestone labels and statuses in plain English', () => {
    expect(formatMilestoneLabel(CURRENT_MILESTONE)).toBe(
      'Milestone 3: Position tracking and manual correction',
    );
    expect(formatMilestoneStatus('done')).toBe('Complete');
    expect(formatMilestoneStatus('next')).toBe('Up next');
    expect(formatMilestoneStatus('planned')).toBe('Planned');
  });
});
