import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, FIVE_DAY_PROGRAM } from '../data/program';
import {
  completeWorkoutDayForProfiles,
  getEquipmentOverlap,
  getRollingPlanSlots,
  getWeeklyStats,
  logRestDayForProfiles,
  parseCustomMediaUrl,
  setCalendarDayStatus,
  validateProgramNoConflicts,
} from './workoutEngine';

describe('workoutEngine', () => {
  it('treats bench and attached barbell stand as one station and guarantees zero overlap across all 5 days', () => {
    expect(getEquipmentOverlap(['bench'], ['barbell'])).toEqual(['bench_barbell']);
    expect(getEquipmentOverlap(['bench', 'dumbbells'], ['barbell'])).toEqual(['bench_barbell']);
    expect(getEquipmentOverlap(['barbell', 'bench'], ['dumbbells'])).toEqual([]);

    const result = validateProgramNoConflicts(FIVE_DAY_PROGRAM);
    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('logs a flexible rest/skip day for one user or both without breaking program sequence', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const afterWifeRest = logRestDayForProfiles(DEFAULT_PROFILES, 'wife', today);

    expect(afterWifeRest[0].programCursor).toBe(0);
    expect(afterWifeRest[0].restOffsetDays).toBe(0);
    expect(afterWifeRest[1].programCursor).toBe(0);
    expect(afterWifeRest[1].restOffsetDays).toBe(1);

    const wifeSlots = getRollingPlanSlots(FIVE_DAY_PROGRAM, afterWifeRest[1], today);
    expect(wifeSlots[0].day.dayNumber).toBe(1);
    expect(wifeSlots[0].isTodayLoggedRest).toBe(true);
    expect(wifeSlots[0].projectedDayNum).toBe(15);

    const afterBothRest = logRestDayForProfiles(DEFAULT_PROFILES, 'all', today);
    expect(afterBothRest[0].restOffsetDays).toBe(1);
    expect(afterBothRest[1].restOffsetDays).toBe(1);
  });

  it('supports independent per-person calendar day toggles and completion advancement', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const afterCalendar = setCalendarDayStatus(
      DEFAULT_PROFILES,
      'wife',
      '2026-12-10',
      'completed',
      1,
      'Upper Push',
    );
    expect(afterCalendar[0].history).toHaveLength(0);
    expect(afterCalendar[1].history).toHaveLength(1);
    expect(afterCalendar[1].goalMode).toBe('build_fit');

    const updated = completeWorkoutDayForProfiles(
      afterCalendar,
      FIVE_DAY_PROGRAM,
      0,
      ['me', 'wife'],
      today,
    );
    expect(updated[0].programCursor).toBe(1);
    expect(updated[1].programCursor).toBe(1);

    const stats = getWeeklyStats(updated[0], today);
    expect(stats.workoutsLast7Days).toBe(1);
    expect(stats.minutesLast7Days).toBe(FIVE_DAY_PROGRAM[0].estimatedMinutes);
  });

  it('parses custom YouTube URLs into safe embed URLs', () => {
    const yt = parseCustomMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(yt.app).toBe('youtube');
    expect(yt.embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });
});
