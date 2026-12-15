import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, FIVE_DAY_PROGRAM } from '../data/program';
import {
  completeWorkoutDayForProfiles,
  getEquipmentOverlap,
  getRollingPlanSlots,
  getWeeklyStats,
  logRestDayForProfiles,
  parseCustomMediaUrl,
  validateProgramNoConflicts,
} from './workoutEngine';

describe('workoutEngine', () => {
  it('guarantees zero equipment conflicts across every paired exercise in all 5 days', () => {
    const result = validateProgramNoConflicts(FIVE_DAY_PROGRAM);
    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);

    for (const day of FIVE_DAY_PROGRAM) {
      for (const ex of day.exercises) {
        expect(getEquipmentOverlap(ex.partnerA.equipment, ex.partnerB.equipment)).toEqual([]);
      }
    }
  });

  it('logs a flexible rest/skip day for one user or both without advancing program sequence', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const afterWifeRest = logRestDayForProfiles(DEFAULT_PROFILES, 'wife', today);

    expect(afterWifeRest[0].programCursor).toBe(0);
    expect(afterWifeRest[0].restOffsetDays).toBe(0);
    expect(afterWifeRest[1].programCursor).toBe(0);
    expect(afterWifeRest[1].restOffsetDays).toBe(1);

    const wifeSlots = getRollingPlanSlots(FIVE_DAY_PROGRAM, afterWifeRest[1], today);
    expect(wifeSlots[0].day.dayNumber).toBe(1);
    expect(wifeSlots[0].isTodayLoggedRest).toBe(true);
    // Calendar shifts +1 day to Dec 15 while Day 1 remains next in sequence
    expect(wifeSlots[0].projectedDayNum).toBe(15);

    const afterBothRest = logRestDayForProfiles(DEFAULT_PROFILES, 'all', today);
    expect(afterBothRest[0].restOffsetDays).toBe(1);
    expect(afterBothRest[1].restOffsetDays).toBe(1);
  });

  it('advances sequence cleanly when completing a workout day', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    const updated = completeWorkoutDayForProfiles(
      DEFAULT_PROFILES,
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

  it('parses custom YouTube and Spotify URLs into safe embed URLs', () => {
    const yt = parseCustomMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(yt.app).toBe('youtube');
    expect(yt.embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');

    const sp = parseCustomMediaUrl('https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP');
    expect(sp.app).toBe('spotify');
    expect(sp.embedUrl).toContain('open.spotify.com/embed/playlist/37i9dQZF1DX76Wlfdnj7AP');
  });
});
