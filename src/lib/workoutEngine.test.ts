import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, FIVE_DAY_PROGRAM } from '../data/program';
import {
  auditFullBodyMuscleCoverage,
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
  it('treats YOLEO 6-in-1 bench and attached barbell stand as one station with zero overlap across all 6 days', () => {
    expect(getEquipmentOverlap(['bench'], ['barbell'])).toEqual(['bench_barbell']);
    expect(getEquipmentOverlap(['bench', 'dumbbells'], ['barbell'])).toEqual(['bench_barbell']);
    expect(getEquipmentOverlap(['barbell', 'bench'], ['dumbbells'])).toEqual([]);

    const result = validateProgramNoConflicts(FIVE_DAY_PROGRAM);
    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('trains 100% of all 14 full-body muscle groups within core Days 1-5 without missing any muscle', () => {
    const audit = auditFullBodyMuscleCoverage(FIVE_DAY_PROGRAM, { includeOptional: false });
    expect(audit.missing).toEqual([]);
    expect(audit.coveredCount).toBe(14);
    expect(audit.totalMuscles).toBe(14);
  });

  it('logs a flexible rest/skip day for one user or both without breaking program sequence', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const afterWifeRest = logRestDayForProfiles(DEFAULT_PROFILES, 'wife', today);

    expect(afterWifeRest[0].programCursor).toBe(0);
    expect(afterWifeRest[1].programCursor).toBe(0);
    expect(afterWifeRest[1].restOffsetDays).toBe(1);

    const wifeSlots = getRollingPlanSlots(FIVE_DAY_PROGRAM, afterWifeRest[1], today);
    expect(wifeSlots).toHaveLength(6);
    expect(wifeSlots[0].day.dayNumber).toBe(1);
    expect(wifeSlots[0].isTodayLoggedRest).toBe(true);
    expect(wifeSlots[5].day.isOptional).toBe(true);
  });

  it('preserves 5-day core sequence when completing Optional Day 6 bonus workout', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const updated = completeWorkoutDayForProfiles(
      DEFAULT_PROFILES,
      FIVE_DAY_PROGRAM,
      5, // Day 6 Optional
      ['me', 'wife'],
      today,
    );
    expect(updated[0].programCursor).toBe(0);
    expect(updated[1].programCursor).toBe(0);
  });

  it('supports independent per-person calendar day toggles and custom YT Music / Spotify URLs', () => {
    const afterCalendar = setCalendarDayStatus(
      DEFAULT_PROFILES,
      'wife',
      '2026-12-10',
      'completed',
      1,
      'Upper Push & Abs',
    );
    expect(afterCalendar[0].history).toHaveLength(0);
    expect(afterCalendar[1].history).toHaveLength(1);
    expect(afterCalendar[1].goalMode).toBe('build_fit');

    const stats = getWeeklyStats(afterCalendar[1], new Date('2026-12-14T18:00:00Z'));
    expect(stats.workoutsLast7Days).toBe(1);

    const ytm = parseCustomMediaUrl('https://music.youtube.com/watch?v=4xDzrJKXOOY');
    expect(ytm.app).toBe('ytmusic');
    expect(ytm.embedUrl).toContain('youtube-nocookie.com/embed/4xDzrJKXOOY');

    const sp = parseCustomMediaUrl('https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP');
    expect(sp.app).toBe('spotify');
    expect(sp.embedUrl).toContain('open.spotify.com/embed/playlist/37i9dQZF1DX76Wlfdnj7AP');
  });
});
