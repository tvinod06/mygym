import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, FIVE_DAY_PROGRAM } from '../data/program';
import {
  PIN_IDLE_TIMEOUT_MS,
  TAB_CLIENT_NONCE,
  getSessionHeaders,
  sanitizeMediaConfig,
} from './cloudSync';
import { SILENT_KEEPAWAKE_MP4_DATA_URI } from './wakeLock';
import {
  auditFullBodyMuscleCoverage,
  buildDay6Queue,
  completeWorkoutDayForProfiles,
  estimateDayCalories,
  estimateExerciseCalories,
  getEquipmentOverlap,
  getRollingPlanSlots,
  getStreaks,
  getMiniCalendarDays,
  getWeeklyStats,
  isWeeklyWeightCheckinDue,
  logRestDayForProfiles,
  logWeightCheckinForProfile,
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

  it('supports independent per-person calendar day toggles and custom Spotify URLs', () => {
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

    const sp = parseCustomMediaUrl('https://open.spotify.com/playlist/37i9dQZF1DX76Wlfdnj7AP');
    expect(sp.app).toBe('spotify');
    expect(sp.embedUrl).toContain('open.spotify.com/embed/playlist/37i9dQZF1DX76Wlfdnj7AP');
    expect(sp.uri).toBe('spotify:playlist:37i9dQZF1DX76Wlfdnj7AP');

    const invalid = parseCustomMediaUrl('https://music.youtube.com/watch?v=4xDzrJKXOOY');
    expect(invalid.app).toBeNull();
  });

  it('estimates MET calories per exercise and day and tracks weekly weight check-ins', () => {
    const day1 = FIVE_DAY_PROGRAM[0];
    const exCals = estimateExerciseCalories(day1.exercises[0], 87, 'A');
    const dayCals = estimateDayCalories(day1, 87, 'me');
    expect(exCals).toBeGreaterThan(25);
    expect(dayCals).toBeGreaterThan(180);

    const week1 = new Date('2026-12-07T18:00:00Z');
    const week2 = new Date('2026-12-14T18:00:00Z');
    const afterCheckin = logWeightCheckinForProfile(DEFAULT_PROFILES, 'me', 85.8, 'Week 1', week1);
    expect(afterCheckin[0].currentWeightKg).toBe(85.8);
    expect(afterCheckin[0].weightLog).toHaveLength(1);

    expect(isWeeklyWeightCheckinDue(afterCheckin[0], week1).due).toBe(false);
    expect(isWeeklyWeightCheckinDue(afterCheckin[0], week2).due).toBe(true);
    expect(isWeeklyWeightCheckinDue(afterCheckin[1], week2).due).toBe(false);
  });

  it('uses compliant 127.0.0.1 loopback redirect URI (never localhost) for Spotify PKCE', async () => {
    const { getSpotifyRedirectUri } = await import('./spotifyAuth');
    const uri = getSpotifyRedirectUri();
    expect(uri).not.toContain('localhost');
    expect(uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  });

  it('orders missed workouts first on Day 6 followed by optional bonus workouts', () => {
    const today = new Date('2026-12-14T18:00:00Z');
    // Simulate completing Day 1 and logging a Rest day on Day 2
    let profiles = completeWorkoutDayForProfiles(DEFAULT_PROFILES, FIVE_DAY_PROGRAM, 0, ['me'], today);
    const tomorrow = new Date('2026-12-15T18:00:00Z');
    profiles = logRestDayForProfiles(profiles, 'me', tomorrow);

    const q = buildDay6Queue(FIVE_DAY_PROGRAM, profiles[0], [], tomorrow);
    expect(q.missedCount).toBeGreaterThan(0);
    expect(q.items[0].origin).toBe('missed');
    expect(q.items[0].sourceDayNumber).toBe(2);
    // Optional Day 6 items must appear AFTER all missed items
    const firstOptionalIdx = q.items.findIndex((i) => i.origin === 'optional');
    expect(firstOptionalIdx).toBe(q.missedCount);
  });

  it('computes daily & weekly streaks and mini-calendar status tiles', () => {
    const d1 = new Date('2026-12-13T18:00:00'); // Sunday
    const d2 = new Date('2026-12-14T18:00:00'); // Monday
    let profiles = completeWorkoutDayForProfiles(DEFAULT_PROFILES, FIVE_DAY_PROGRAM, 0, ['me'], d1);
    profiles = completeWorkoutDayForProfiles(profiles, FIVE_DAY_PROGRAM, 1, ['me'], d2);

    const streaks = getStreaks(profiles[0], d2);
    expect(streaks.dailyStreak).toBe(2);
    expect(streaks.weeklyStreak).toBe(2);

    const tiles = getMiniCalendarDays(profiles[0], 12, d2);
    expect(tiles).toHaveLength(12);
    expect(tiles.find((t) => t.dateISO === '2026-12-14')?.status).toBe('done');
    expect(tiles.find((t) => t.dateISO === '2026-12-12')?.status).toBe('missed');
  });

  it('redacts Spotify access tokens, refresh tokens, and client IDs from synced household state', () => {
    const dirty = {
      customMusicEmbeds: {},
      savedLibrary: [],
      spotify: {
        clientId: 'secret-client-id',
        accessToken: 'BQA-secret-access-token',
        refreshToken: 'AQA-secret-refresh-token',
        expiresAt: 999999999,
        displayName: 'Vinod',
        grantedScope: 'streaming',
      },
    } as unknown as Parameters<typeof sanitizeMediaConfig>[0];

    const cleaned = sanitizeMediaConfig(dirty);
    expect(cleaned.spotify?.displayName).toBe('Vinod');
    expect(JSON.stringify(cleaned)).not.toContain('BQA-secret-access-token');
    expect(JSON.stringify(cleaned)).not.toContain('AQA-secret-refresh-token');
    expect(JSON.stringify(cleaned)).not.toContain('secret-client-id');
  });

  it('includes a shared full-body warm-up and one exact verified video per split exercise', () => {
    const deprecatedMismatchedIds = new Set([
      '9R-3UT1Vd9o',
      'dZ-ScqoKicw',
      '1DlLe1r0i74',
      'wyU4gwpOO3k',
      'VIZX2Ru9qU8',
      'FZMyLHr00Y4',
    ]);
    let exerciseCount = 0;
    for (const day of FIVE_DAY_PROGRAM) {
      expect(day.warmup).toBeDefined();
      expect(day.warmup!.title).toBe('Pre-Workout Warm-Up');
      expect(day.warmup!.durationSeconds).toBeGreaterThanOrEqual(180);
      expect(day.warmup!.sequence).toHaveLength(6);

      for (const ex of day.exercises) {
        exerciseCount += 1;
        expect(deprecatedMismatchedIds.has(ex.youtubeFormVideoId)).toBe(false);
        expect(ex.youtubeFormVideoId).toMatch(/^[A-Za-z0-9_-]{11}$/);
        if (day.dayNumber === 1 || day.dayNumber === 2) {
          expect(ex.equipment).not.toContain('treadmill');
        }
      }
    }
    expect(exerciseCount).toBe(36);
  });

  it('keeps PIN verification strictly server-side and generates valid keepawake MP4 & tab nonce', () => {
    const clientFiles = [
      resolve(process.cwd(), 'src/App.tsx'),
      resolve(process.cwd(), 'src/components/PinLockScreen.tsx'),
      resolve(process.cwd(), 'src/lib/cloudSync.ts'),
    ];
    const forbiddenPinLiteral = ['2', '5', '5', '4'].join('');
    for (const file of clientFiles) {
      const contents = readFileSync(file, 'utf-8');
      expect(contents).not.toContain(forbiddenPinLiteral);
    }

    expect(PIN_IDLE_TIMEOUT_MS).toBe(60 * 60 * 1000);
    expect(TAB_CLIENT_NONCE.length).toBeGreaterThan(6);
    expect(getSessionHeaders({ 'Content-Type': 'application/json' })['Content-Type']).toBe(
      'application/json',
    );

    const b64 = SILENT_KEEPAWAKE_MP4_DATA_URI.replace(/^data:video\/mp4;base64,/, '');
    const decoded = Buffer.from(b64, 'base64');
    expect(decoded.length).toBeGreaterThan(500);
    const ascii = decoded.toString('latin1');
    expect(ascii).toContain('ftypisom');
    expect(ascii).toContain('moov');
    expect(ascii).toContain('avc1');
    expect(ascii).toContain('avcC');
    expect(ascii).toContain('mdat');
  });
});
