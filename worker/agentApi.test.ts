import { describe, expect, it } from 'vitest';
import { applyAdjust, buildAgentSummaryV2, buildCoach, validateAdjust, validateExerciseLog, validateWeighIn } from './agentApi';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const state = {
  profiles: [
    { id: 'me', name: 'Vinod', goalTitle: 'Fat Loss', startWeightKg: 87, currentWeightKg: 84, targetWeightKg: 75,
      weeklyTargetDays: 5, programCursor: 4, restOffsetDays: 0,
      history: [
        { id: '1', dateISO: '2026-12-20', type: 'completed', dayNumber: 4, caloriesBurned: 300, feeling: 'tough' },
        { id: '2', dateISO: '2026-12-19', type: 'completed', dayNumber: 3, caloriesBurned: 250 },
        { id: '3', dateISO: '2026-12-18', type: 'completed', dayNumber: 2, caloriesBurned: 200 },
        { id: '4', dateISO: '2026-12-17', type: 'completed', dayNumber: 1, caloriesBurned: 200 },
        { id: '5', dateISO: '2026-12-16', type: 'completed', dayNumber: 5, caloriesBurned: 200 },
      ],
      weightLog: [{ id: 'w', dateISO: '2026-12-19', weightKg: 84 }] },
    { id: 'wife', name: 'Ravali', history: [], weightLog: [], programCursor: 0 },
  ],
  activeTraining: { sessionChosen: true, selectedProgramIndex: 4, exerciseIdx: 0, currentSet: 1, timerRunning: false, updatedAt: '2026-12-20T10:00:00Z' },
  mediaConfig: { spotify: { accountId: 'x' } },
  exerciseLogs: [
    { id: 'a', dateISO: '2026-12-19', profileId: 'me', exerciseName: 'Barbell Deadlift', weightUsed: '85 lb', setsCompleted: 4 },
    { id: 'b', dateISO: '2026-12-10', profileId: 'me', exerciseName: 'Barbell Deadlift', weightUsed: '75 lb', setsCompleted: 4 },
  ],
};

describe('summary v2', () => {
  it('enriches streaks, calories, PRs, achievements, preview', () => {
    const s = buildAgentSummaryV2(state, NOW);
    const me = s.profiles[0];
    expect(s.version).toBe(2);
    expect(me.totalWorkouts).toBe(5);
    expect(me.caloriesLast7d).toBe(1150);
    expect(me.currentStreakDays).toBe(5);
    expect(me.consistencyPct28d).toBe(25);
    expect(me.lastFeeling).toBe('tough');
    expect(me.personalRecords?.[0]).toMatchObject({ exerciseName: 'Barbell Deadlift', bestWeightUsed: '85 lb' });
    expect(me.achievements).toContain('first-workout');
    expect(me.achievements).toContain('4-in-a-week');
    expect(me.achievements).toContain('weight-25pct-to-target');
    expect(s.nextWorkout?.title).toBe('Full Body');
    expect(s.nextWorkout?.exercises.length).toBeGreaterThan(3);
    expect(JSON.stringify(s)).not.toContain('spotify');
  });
});

describe('coach', () => {
  it('flags inactive profile and gives one recommendation', () => {
    const c = buildCoach(state, NOW);
    expect(c.insights.some((i) => i.code === 'inactive-profile' && i.profileId === 'wife')).toBe(true);
    expect(c.insights.some((i) => i.code === 'deload-hint')).toBe(true);
    expect(c.recommendation.length).toBeGreaterThan(0);
  });
  it('handles empty state', () => {
    expect(buildCoach(null, NOW).insights).toEqual([]);
  });
});

describe('validation', () => {
  it('weigh-in range and date', () => {
    expect(validateWeighIn({ profileId: 'me', weightKg: 83.26 }, NOW)).toMatchObject({ ok: true, value: { weightKg: 83.3, dateISO: '2026-12-20' } });
    expect(validateWeighIn({ profileId: 'me', weightKg: 500 }, NOW).ok).toBe(false);
    expect(validateWeighIn({ weightKg: 80 }, NOW).ok).toBe(false);
  });
  it('exercise log defaults for voice logging', () => {
    const v = validateExerciseLog({ profileId: 'me', exerciseName: 'Barbell Deadlift', weightUsed: '85 lb' }, NOW);
    expect(v.ok && v.value.setsCompleted).toBe(1);
    expect(validateExerciseLog({ profileId: 'me' }, NOW).ok).toBe(false);
  });
  it('adjust validation + apply', () => {
    expect(validateAdjust({ action: 'set-next-day', dayIndex: 9 }).ok).toBe(false);
    const profiles = [{ id: 'me', programCursor: 4, restOffsetDays: 0, history: [] }];
    const skipped = applyAdjust(profiles, { action: 'skip-day', profileId: 'me' }, NOW);
    expect(skipped.profiles[0].programCursor).toBe(0);
    expect((skipped.profiles[0].history as unknown[]).length).toBe(1);
    const set = applyAdjust(profiles, { action: 'set-next-day', profileId: 'me', dayIndex: 2 }, NOW);
    expect(set.profiles[0].programCursor).toBe(2);
    const rest = applyAdjust(profiles, { action: 'rest-day', profileId: 'me' }, NOW);
    expect(rest.profiles[0].programCursor).toBe(4);
    expect(rest.profiles[0].restOffsetDays).toBe(1);
  });
});

import { applyCommand, validateCommand } from './agentApi';

describe('agent command (voice next exercise)', () => {
  const cp = {
    sessionChosen: true, selectedProgramIndex: 4, exerciseIdx: 0, currentSet: 2,
    inWarmup: false, guideMode: 'photo' as const, timerPhase: 'work' as const,
    demoLeft: 10, workElapsed: 30, restLeft: 75, restDuration: 75,
    timerRunning: true, stageFullscreen: false, updatedAt: '2026-12-20T10:00:00Z',
  };
  it('next-exercise advances, resets set, loads next exercise timers', () => {
    const r = applyCommand(cp, { action: 'next-exercise' });
    expect(r.changed).toBe(true);
    expect(r.checkpoint.exerciseIdx).toBe(1);
    expect(r.checkpoint.currentSet).toBe(1);
    expect(r.checkpoint.timerPhase).toBe('work');
    expect(r.checkpoint.workElapsed).toBe(0);
    expect(r.exerciseName).toBeTruthy();
    expect(cp.exerciseIdx).toBe(0); // pure
  });
  it('next-exercise clamps at last exercise', () => {
    const last = applyCommand({ ...cp, exerciseIdx: 99 }, { action: 'next-exercise' });
    expect(last.atEnd).toBe(true);
    expect(last.changed).toBe(false);
    expect(last.checkpoint.exerciseIdx).toBeLessThan(99);
  });
  it('prev-exercise goes back, clamps at 0', () => {
    expect(applyCommand({ ...cp, exerciseIdx: 2 }, { action: 'prev-exercise' }).checkpoint.exerciseIdx).toBe(1);
    expect(applyCommand(cp, { action: 'prev-exercise' }).changed).toBe(false);
  });
  it('set-done keeps completed set + starts rest (TV rest-end advances)', () => {
    // Day 5 exercise 0 has 4 sets. During rest currentSet = completed set;
    // incrementing here double-counted and skipped a set on rest-end.
    const r = applyCommand({ ...cp, currentSet: 1 }, { action: 'set-done' });
    expect(r.checkpoint.currentSet).toBe(1);
    expect(r.checkpoint.timerPhase).toBe('rest');
    expect(r.checkpoint.restLeft).toBeGreaterThan(0);
    expect(r.checkpoint.timerRunning).toBe(true);
    const third = applyCommand({ ...cp, currentSet: 3 }, { action: 'set-done' });
    expect(third.checkpoint.currentSet).toBe(3);
    expect(third.checkpoint.exerciseIdx).toBe(0);
    expect(third.checkpoint.timerPhase).toBe('rest');
  });
  it('set-done on final set moves to next exercise set 1', () => {
    const done = applyCommand({ ...cp, currentSet: 4 }, { action: 'set-done' });
    expect(done.checkpoint.exerciseIdx).toBe(1);
    expect(done.checkpoint.currentSet).toBe(1);
    expect(done.checkpoint.timerPhase).toBe('work');
    const over = applyCommand({ ...cp, currentSet: 99 }, { action: 'set-done' });
    expect(over.checkpoint.exerciseIdx).toBe(1);
    expect(over.checkpoint.currentSet).toBe(1);
  });
  it('set-done on last exercise final set is atEnd, timer stopped', () => {
    const last = applyCommand(
      { ...cp, exerciseIdx: 99, currentSet: 99 }, { action: 'set-done' });
    expect(last.atEnd).toBe(true);
    expect(last.checkpoint.timerRunning).toBe(false);
  });
  it('start-set ends rest immediately, no-op in work phase', () => {
    const resting = { ...cp, currentSet: 2, timerPhase: 'rest' as const, restLeft: 60 };
    const r = applyCommand(resting, { action: 'start-set' });
    expect(r.changed).toBe(true);
    expect(r.checkpoint.restLeft).toBe(0);
    expect(r.checkpoint.currentSet).toBe(2); // TV advanceAfterRest -> set 3
    expect(r.checkpoint.timerRunning).toBe(true);
    const work = applyCommand(cp, { action: 'start-set' });
    expect(work.changed).toBe(false);
    expect(work.checkpoint.currentSet).toBe(cp.currentSet);
    expect(work.checkpoint.timerPhase).toBe('work');
  });
  it('pause/resume/add-rest/start-rest', () => {
    expect(applyCommand(cp, { action: 'pause-timer' }).checkpoint.timerRunning).toBe(false);
    expect(applyCommand({ ...cp, timerRunning: false }, { action: 'resume-timer' }).checkpoint.timerRunning).toBe(true);
    const add = applyCommand(cp, { action: 'add-rest-seconds', seconds: 15 });
    expect(add.checkpoint.restLeft).toBe(90);
    expect(add.checkpoint.timerPhase).toBe('rest');
    const start = applyCommand(cp, { action: 'start-rest', seconds: 45 });
    expect(start.checkpoint.restLeft).toBe(45);
    expect(start.checkpoint.timerRunning).toBe(true);
  });
  it('validates action and seconds', () => {
    expect(validateCommand({ action: 'next-exercise' }).ok).toBe(true);
    expect(validateCommand({ action: 'start-set' }).ok).toBe(true);
    expect(validateCommand({ action: 'bogus' }).ok).toBe(false);
    expect(validateCommand({ action: 'add-rest-seconds', seconds: 9999 }).ok).toBe(false);
    expect(validateCommand(null).ok).toBe(false);
  });
});

import { applyCompleteWorkout, validateCompleteWorkout } from './agentApi';

describe('agent complete-workout', () => {
  const profiles = () => ([
    { id: 'me', currentWeightKg: 87, programCursor: 4, history: [
      { id: 'h1', dateISO: '2026-12-18', type: 'completed', dayNumber: 4, caloriesBurned: 300 },
    ] },
    { id: 'wife', currentWeightKg: 57, programCursor: 4, history: [] },
  ]);
  const input = { profileIds: ['me', 'wife'], dayIndex: 4, dateISO: '2026-12-21' };

  it('writes history for both profiles and advances cursor Day5 -> Day1', () => {
    const r = applyCompleteWorkout(profiles(), input, 4);
    expect(r.unknownProfileIds).toEqual([]);
    expect(r.results).toHaveLength(2);
    for (const p of r.profiles) {
      expect(p.programCursor).toBe(0);
      const hist = p.history as Array<Record<string, unknown>>;
      const entry = hist.find((h) => h.dateISO === '2026-12-21');
      expect(entry).toMatchObject({ type: 'completed', dayNumber: 5, dayTitle: 'Full Body', durationMinutes: 55 });
      expect(entry?.caloriesBurned as number).toBeGreaterThan(0);
    }
    // existing history preserved
    expect((r.profiles[0].history as unknown[]).length).toBe(2);
    // partner calorie estimates differ by weight/role
    const cals = r.results.map((x) => x.entry.caloriesBurned as number);
    expect(cals[0]).toBeGreaterThan(cals[1]);
  });

  it('is idempotent: re-post does not duplicate history or move cursor', () => {
    const once = applyCompleteWorkout(profiles(), input, 4);
    const twice = applyCompleteWorkout(once.profiles, input, 4);
    expect(twice.results.every((x) => x.alreadyCompleted)).toBe(true);
    for (const p of twice.profiles) {
      expect(p.programCursor).toBe(0);
      const hist = p.history as Array<Record<string, unknown>>;
      expect(hist.filter((h) => h.dateISO === '2026-12-21')).toHaveLength(1);
    }
    expect(twice.results[0].entry.id).toBe(once.results[0].entry.id);
  });

  it('backfill with cursor already advanced leaves cursor put', () => {
    const moved = profiles().map((p) => ({ ...p, programCursor: 0 }));
    const r = applyCompleteWorkout(moved, input, 0);
    expect(r.profiles.map((p) => p.programCursor)).toEqual([0, 0]);
    expect(r.results.every((x) => !x.alreadyCompleted)).toBe(true);
  });

  it('replaces a same-date rest entry and reports unknown profiles', () => {
    const withRest = [{ id: 'me', currentWeightKg: 87, programCursor: 4, history: [
      { id: 'rest-2026-12-21-me', dateISO: '2026-12-21', type: 'rest', dayNumber: 5 },
    ] }];
    const r = applyCompleteWorkout(withRest, { profileIds: ['me', 'nobody'], dayIndex: 4, dateISO: '2026-12-21' }, 4);
    expect(r.unknownProfileIds).toEqual(['nobody']);
    const hist = r.profiles[0].history as Array<Record<string, unknown>>;
    expect(hist).toHaveLength(1);
    expect(hist[0].type).toBe('completed');
  });

  it('defaults dayIndex to the current program index', () => {
    const r = applyCompleteWorkout(profiles(), { profileIds: ['me'], dateISO: '2026-12-21' }, 4);
    expect(r.dayIndex).toBe(4);
    expect(r.results[0].entry.dayNumber).toBe(5);
  });

  it('validates profileIds, dayIndex, date, feeling', () => {
    expect(validateCompleteWorkout({ profileIds: ['me', 'wife'], dayIndex: 4, dateISO: '2026-12-21' }, NOW))
      .toMatchObject({ ok: true, value: { profileIds: ['me', 'wife'], dayIndex: 4, dateISO: '2026-12-21' } });
    expect(validateCompleteWorkout({ profileIds: [] }, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({}, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({ profileIds: ['me'], dayIndex: 9 }, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({ profileIds: ['me'], dayIndex: 1.5 }, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({ profileIds: ['me'], dateISO: '2026-02-30' }, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({ profileIds: ['me'], dateISO: '21-12-2026' }, NOW).ok).toBe(false);
    expect(validateCompleteWorkout({ profileIds: ['me'], feeling: 'great' }, NOW).ok).toBe(false);
    // default date is today in America/Denver (2026-12-20T12:00Z = Dec 20 MST)
    expect(validateCompleteWorkout({ profileIds: ['me'] }, NOW))
      .toMatchObject({ ok: true, value: { dateISO: '2026-12-20' } });
  });
});
