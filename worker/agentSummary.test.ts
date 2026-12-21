import { describe, expect, it } from 'vitest';
import { buildAgentSummary, timingSafeEqual } from './agentSummary';

const NOW = new Date('2026-12-20T12:00:00.000Z');

const state = {
  profiles: [
    {
      id: 'vinod',
      name: 'Vinod',
      goalTitle: 'Fat loss & muscle',
      currentWeightKg: 86.4,
      targetWeightKg: 75,
      history: [
        { id: 'a', dateISO: '2026-12-19', type: 'completed', dayNumber: 5 },
        { id: 'b', dateISO: '2026-12-17', type: 'completed', dayNumber: 4 },
        { id: 'c', dateISO: '2026-12-18', type: 'rest', dayNumber: 4 },
        { id: 'd', dateISO: '2026-11-25', type: 'completed', dayNumber: 1 },
        { id: 'e', dateISO: 'not-a-date', type: 'completed', dayNumber: 1 },
      ],
      weightLog: [
        { id: 'w1', dateISO: '2026-11-30', weightKg: 88.0 },
        { id: 'w2', dateISO: '2026-12-20', weightKg: 86.4 },
      ],
    },
    { id: 'ravali', name: 'Ravali', history: [], weightLog: [] },
    { name: 'no-id-profile' },
    'garbage',
  ],
  activeTraining: {
    sessionChosen: true,
    selectedProgramIndex: 2,
    exerciseIdx: 1,
    currentSet: 3,
    timerRunning: false,
    updatedAt: '2026-12-20T11:00:00.000Z',
  },
  mediaConfig: { spotify: { accountId: 'secret-ish', playlists: [] } },
  exerciseLogs: [
    { id: '1', dateISO: '2026-12-19', profileId: 'vinod' },
    { id: '2', dateISO: '2026-12-01', profileId: 'vinod' },
    { id: '3', completedAt: '2026-12-20T10:00:00.000Z', profileId: 'ravali' },
  ],
};

describe('buildAgentSummary', () => {
  it('summarizes profiles, workouts, weigh-ins and training state', () => {
    const summary = buildAgentSummary(state, NOW);
    expect(summary.exists).toBe(true);
    expect(summary.generatedAt).toBe(NOW.toISOString());
    expect(summary.profiles).toHaveLength(2);

    const vinod = summary.profiles[0];
    expect(vinod).toMatchObject({
      id: 'vinod',
      name: 'Vinod',
      goal: 'Fat loss & muscle',
      currentWeightKg: 86.4,
      targetWeightKg: 75,
      lastWorkoutDate: '2026-12-19',
      daysSinceLastWorkout: 1,
      workoutsLast7d: 2,
      workoutsLast28d: 3,
      latestWeighIn: { date: '2026-12-20', weightKg: 86.4 },
      weighInTrend28dKg: -1.6,
    });

    const ravali = summary.profiles[1];
    expect(ravali.lastWorkoutDate).toBeNull();
    expect(ravali.daysSinceLastWorkout).toBeNull();
    expect(ravali.latestWeighIn).toBeNull();
    expect(ravali.weighInTrend28dKg).toBeNull();

    expect(summary.nextProgramIndex).toBe(2);
    expect(summary.activeTraining).toMatchObject({
      sessionChosen: true,
      selectedProgramIndex: 2,
      exerciseIdx: 1,
      currentSet: 3,
    });
    expect(summary.exerciseLogsLast7d).toBe(2);
  });

  it('never leaks media/Spotify config', () => {
    const json = JSON.stringify(buildAgentSummary(state, NOW));
    expect(json).not.toContain('spotify');
    expect(json).not.toContain('secret-ish');
    expect(json).not.toContain('mediaConfig');
  });

  it('handles null / partial state gracefully', () => {
    expect(buildAgentSummary(null, NOW)).toMatchObject({
      exists: false,
      profiles: [],
      nextProgramIndex: null,
      activeTraining: null,
      exerciseLogsLast7d: 0,
    });
    expect(buildAgentSummary({}, NOW).exists).toBe(true);
    expect(buildAgentSummary({ profiles: 'nope' }, NOW).profiles).toEqual([]);
  });
});

describe('timingSafeEqual', () => {
  it('matches equal tokens and rejects others', () => {
    expect(timingSafeEqual('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqual('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqual('abc123', 'abc12')).toBe(false);
    expect(timingSafeEqual('', 'abc123')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(true);
  });
});
