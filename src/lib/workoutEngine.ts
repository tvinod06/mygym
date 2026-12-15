import { ALL_BODY_MUSCLES } from '../data/program';
import type {
  BodyMuscle,
  Equipment,
  EquipmentStation,
  ExerciseItem,
  HistoryEntry,
  RollingDaySlot,
  UserProfile,
  WeightLogEntry,
  WorkoutDay,
} from '../types/gym';

// YOLEO 6-in-1 Weight Bench has the barbell stand, preacher pad, and leg developer attached on one frame
export function toEquipmentStations(equipment: Equipment[]): EquipmentStation[] {
  const stations = new Set<EquipmentStation>();
  for (const item of equipment) {
    if (item === 'bench' || item === 'barbell') {
      stations.add('bench_barbell');
    } else if (item === 'dumbbells') {
      stations.add('dumbbells');
    } else if (item === 'treadmill') {
      stations.add('treadmill');
    }
  }
  return Array.from(stations);
}

export function getEquipmentOverlap(a: Equipment[], b: Equipment[]): EquipmentStation[] {
  const stationsA = toEquipmentStations(a);
  const stationsB = new Set(toEquipmentStations(b));
  return stationsA.filter((station) => stationsB.has(station));
}

export function isPartnerPairValid(exercise: ExerciseItem): boolean {
  const overlap = getEquipmentOverlap(
    exercise.partnerA.equipment,
    exercise.partnerB.equipment,
  );
  return overlap.length === 0;
}

export function validateProgramNoConflicts(program: WorkoutDay[]): {
  valid: boolean;
  violations: Array<{ dayId: string; exerciseId: string; overlap: EquipmentStation[] }>;
} {
  const violations: Array<{ dayId: string; exerciseId: string; overlap: EquipmentStation[] }> = [];
  for (const day of program) {
    for (const ex of day.exercises) {
      const overlap = getEquipmentOverlap(ex.partnerA.equipment, ex.partnerB.equipment);
      if (overlap.length > 0) {
        violations.push({ dayId: day.id, exerciseId: ex.id, overlap });
      }
    }
  }
  return { valid: violations.length === 0, violations };
}

export interface MuscleCoverageItem {
  muscle: BodyMuscle;
  covered: boolean;
  days: Array<{ dayNumber: number; shortTitle: string; exercises: string[] }>;
}

export function auditFullBodyMuscleCoverage(
  program: WorkoutDay[],
  options: { includeOptional?: boolean } = {},
): {
  totalMuscles: number;
  coveredCount: number;
  missing: BodyMuscle[];
  breakdown: MuscleCoverageItem[];
} {
  const relevantDays = options.includeOptional
    ? program
    : program.filter((d) => !d.isOptional);

  const breakdown: MuscleCoverageItem[] = ALL_BODY_MUSCLES.map((muscle) => {
    const days: Array<{ dayNumber: number; shortTitle: string; exercises: string[] }> = [];
    for (const day of relevantDays) {
      const matchedExercises = day.exercises
        .filter((ex) => ex.targetMuscles.includes(muscle))
        .map((ex) => ex.name);
      if (matchedExercises.length > 0) {
        days.push({
          dayNumber: day.dayNumber,
          shortTitle: day.shortTitle,
          exercises: matchedExercises,
        });
      }
    }
    return {
      muscle,
      covered: days.length > 0,
      days,
    };
  });

  const missing = breakdown.filter((b) => !b.covered).map((b) => b.muscle);
  return {
    totalMuscles: ALL_BODY_MUSCLES.length,
    coveredCount: ALL_BODY_MUSCLES.length - missing.length,
    missing,
    breakdown,
  };
}

export function getTodayISO(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getRollingPlanSlots(
  program: WorkoutDay[],
  profile: UserProfile,
  baseDate = new Date(),
): RollingDaySlot[] {
  const todayISO = getTodayISO(baseDate);
  const todayLoggedRest = profile.history.some(
    (entry) => entry.dateISO === todayISO && entry.type === 'rest',
  );
  const recentCompletedDayNumbers = new Set(
    profile.history
      .slice(-6)
      .filter((entry) => entry.type === 'completed')
      .map((entry) => entry.dayNumber),
  );

  const coreDays = program.filter((d) => !d.isOptional);
  const optionalDays = program.filter((d) => d.isOptional);
  const coreCount = Math.max(1, coreDays.length);

  // Rolling 5 core days anchored at user's cursor, followed by optional Day 6 bonus slot
  const coreSlots: RollingDaySlot[] = Array.from({ length: coreCount }, (_, offset) => {
    const programIndex = (profile.programCursor + offset) % coreCount;
    const day = coreDays[programIndex];
    const projected = new Date(baseDate);
    const calendarShift = offset + (todayLoggedRest ? 1 : 0);
    projected.setDate(projected.getDate() + calendarShift);

    const projectedDayName = projected.toLocaleDateString('en-US', { weekday: 'short' });
    const projectedDayNum = projected.getDate();

    return {
      programIndex,
      day,
      projectedDateLabel: `${projectedDayName} ${projectedDayNum}`,
      projectedDayName,
      projectedDayNum,
      isCurrentNext: offset === 0,
      isTodayLoggedRest: offset === 0 && todayLoggedRest,
      isCompletedRecently: recentCompletedDayNumbers.has(day.dayNumber),
    };
  });

  const optionalSlots: RollingDaySlot[] = optionalDays.map((day, idx) => {
    const programIndex = coreCount + idx;
    const projected = new Date(baseDate);
    projected.setDate(projected.getDate() + coreCount + idx + (todayLoggedRest ? 1 : 0));
    const projectedDayName = projected.toLocaleDateString('en-US', { weekday: 'short' });
    const projectedDayNum = projected.getDate();

    return {
      programIndex,
      day,
      projectedDateLabel: 'Optional',
      projectedDayName,
      projectedDayNum,
      isCurrentNext: false,
      isTodayLoggedRest: false,
      isCompletedRecently: recentCompletedDayNumbers.has(day.dayNumber),
    };
  });

  return [...coreSlots, ...optionalSlots];
}

export function logRestDayForProfiles(
  profiles: UserProfile[],
  target: 'all' | string,
  now = new Date(),
): UserProfile[] {
  const dateISO = getTodayISO(now);
  return profiles.map((profile) => {
    if (target !== 'all' && profile.id !== target) {
      return profile;
    }
    const filteredHistory = profile.history.filter((h) => h.dateISO !== dateISO);
    const entry: HistoryEntry = {
      id: `rest-${dateISO}-${profile.id}`,
      dateISO,
      type: 'rest',
      dayNumber: profile.programCursor + 1,
      dayTitle: 'Rest / Flexible Pace',
    };
    return {
      ...profile,
      restOffsetDays: profile.restOffsetDays + 1,
      history: [...filteredHistory, entry],
    };
  });
}

export function completeWorkoutDayForProfiles(
  profiles: UserProfile[],
  program: WorkoutDay[],
  dayIndex: number,
  targetIds: string[],
  now = new Date(),
): UserProfile[] {
  const dateISO = getTodayISO(now);
  const completedDay = program[dayIndex] ?? program[0];
  const coreCount = Math.max(1, program.filter((d) => !d.isOptional).length);
  const targetSet = new Set(targetIds);

  return profiles.map((profile) => {
    if (!targetSet.has(profile.id)) {
      return profile;
    }
    const filteredHistory = profile.history.filter((h) => h.dateISO !== dateISO);
    const caloriesBurned = estimateDayCalories(completedDay, profile.currentWeightKg, profile.id);
    const entry: HistoryEntry = {
      id: `done-${dateISO}-${profile.id}-${Date.now()}`,
      dateISO,
      type: 'completed',
      dayNumber: completedDay.dayNumber,
      dayTitle: completedDay.shortTitle,
      durationMinutes: completedDay.estimatedMinutes,
      caloriesBurned,
    };
    const nextCursor = completedDay.isOptional
      ? profile.programCursor
      : (dayIndex + 1) % coreCount;
    return {
      ...profile,
      programCursor: nextCursor,
      history: [...filteredHistory, entry],
    };
  });
}

// Standard ACSM Metabolic Equivalent formula: kcal/min = (MET * 3.5 * weightKg) / 200
export function estimateCalories(
  met: number,
  weightKg: number,
  durationMinutes: number,
): number {
  const safeWeight = Math.max(35, weightKg);
  const safeDuration = Math.max(0, durationMinutes);
  return Math.round(((met * 3.5 * safeWeight) / 200) * safeDuration);
}

export function estimateExerciseCalories(
  exercise: ExerciseItem,
  weightKg: number,
  partnerRole: 'solo' | 'A' | 'B' = 'solo',
): number {
  const met =
    partnerRole === 'A'
      ? exercise.partnerA.met
      : partnerRole === 'B'
        ? exercise.partnerB.met
        : exercise.met;
  // Include active work sets + active rest recovery time (avg ~1.8 MET rest between sets)
  const activeMins = (exercise.setsCount * exercise.workSeconds) / 60;
  const restMins = (exercise.setsCount * exercise.restSeconds) / 60;
  const setupMins = 1.5;
  return (
    estimateCalories(met, weightKg, activeMins + setupMins) +
    estimateCalories(1.8, weightKg, restMins)
  );
}

export function estimateDayCalories(
  day: WorkoutDay,
  weightKg: number,
  profileId?: string,
): number {
  const role: 'solo' | 'A' | 'B' =
    profileId === 'me' ? 'A' : profileId === 'wife' ? 'B' : 'solo';
  return day.exercises.reduce(
    (sum, ex) => sum + estimateExerciseCalories(ex, weightKg, role),
    0,
  );
}

export function logWeightCheckinForProfile(
  profiles: UserProfile[],
  profileId: string,
  weightKg: number,
  note?: string,
  now = new Date(),
): UserProfile[] {
  const dateISO = getTodayISO(now);
  const rounded = Number(weightKg.toFixed(1));
  return profiles.map((profile) => {
    if (profile.id !== profileId) return profile;
    const existing = profile.weightLog ?? [];
    const withoutToday = existing.filter((w) => w.dateISO !== dateISO);
    const entry: WeightLogEntry = {
      id: `wt-${dateISO}-${profile.id}`,
      dateISO,
      weightKg: rounded,
      note: note?.trim() || undefined,
    };
    const sorted = [...withoutToday, entry].sort((a, b) =>
      a.dateISO.localeCompare(b.dateISO),
    );
    return {
      ...profile,
      currentWeightKg: rounded,
      weightLog: sorted,
    };
  });
}

export function isWeeklyWeightCheckinDue(
  profile: UserProfile,
  now = new Date(),
): { due: boolean; daysSinceLast: number | null; lastDateISO: string | null } {
  if (profile.goalMode !== 'lose_weight') {
    return { due: false, daysSinceLast: null, lastDateISO: null };
  }
  const log = profile.weightLog ?? [];
  if (log.length === 0) {
    return { due: true, daysSinceLast: null, lastDateISO: null };
  }
  const latest = [...log].sort((a, b) => b.dateISO.localeCompare(a.dateISO))[0];
  const lastTime = new Date(`${latest.dateISO}T12:00:00Z`).getTime();
  const nowTime = new Date(`${getTodayISO(now)}T12:00:00Z`).getTime();
  const diffDays = Math.floor((nowTime - lastTime) / (1000 * 60 * 60 * 24));
  return {
    due: diffDays >= 7,
    daysSinceLast: Math.max(0, diffDays),
    lastDateISO: latest.dateISO,
  };
}

export function setCalendarDayStatus(
  profiles: UserProfile[],
  profileId: string,
  dateISO: string,
  status: 'completed' | 'rest' | 'clear',
  dayNumber: number,
  dayTitle: string,
): UserProfile[] {
  return profiles.map((profile) => {
    if (profile.id !== profileId) return profile;
    const withoutDate = profile.history.filter((h) => h.dateISO !== dateISO);
    if (status === 'clear') {
      return { ...profile, history: withoutDate };
    }
    const nextEntry: HistoryEntry = {
      id: `${status}-${dateISO}-${profile.id}`,
      dateISO,
      type: status,
      dayNumber,
      dayTitle: status === 'rest' ? 'Rest / Skipped' : dayTitle,
      durationMinutes: status === 'completed' ? 50 : undefined,
    };
    return { ...profile, history: [...withoutDate, nextEntry] };
  });
}

export function getWeeklyStats(profile: UserProfile, now = new Date()): {
  workoutsLast7Days: number;
  restsLast7Days: number;
  minutesLast7Days: number;
  weightLostKg: number;
  weightRemainingKg: number;
  weightProgressPct: number;
} {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffISO = getTodayISO(cutoff);

  let workoutsLast7Days = 0;
  let restsLast7Days = 0;
  let minutesLast7Days = 0;

  for (const h of profile.history) {
    if (h.dateISO >= cutoffISO) {
      if (h.type === 'completed') {
        workoutsLast7Days += 1;
        minutesLast7Days += h.durationMinutes ?? 50;
      } else {
        restsLast7Days += 1;
      }
    }
  }

  const totalToLose = Math.max(0.1, profile.startWeightKg - profile.targetWeightKg);
  const weightLostKg = Math.max(
    0,
    Number((profile.startWeightKg - profile.currentWeightKg).toFixed(1)),
  );
  const weightRemainingKg = Math.max(
    0,
    Number((profile.currentWeightKg - profile.targetWeightKg).toFixed(1)),
  );
  const weightProgressPct =
    profile.goalMode === 'lose_weight' && profile.startWeightKg > profile.targetWeightKg
      ? Math.min(100, Math.max(6, Math.round((weightLostKg / totalToLose) * 100)))
      : Math.min(100, Math.max(10, Math.round((workoutsLast7Days / profile.weeklyTargetDays) * 100)));

  return {
    workoutsLast7Days,
    restsLast7Days,
    minutesLast7Days,
    weightLostKg,
    weightRemainingKg,
    weightProgressPct,
  };
}

export function parseCustomMediaUrl(rawUrl: string): {
  app: 'ytmusic' | 'spotify' | null;
  embedUrl: string | null;
  label: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { app: null, embedUrl: null, label: '' };
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'music.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      const v = parsed.searchParams.get('v');
      const list = parsed.searchParams.get('list');
      if (v) {
        return {
          app: 'ytmusic',
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v)}?rel=0&modestbranding=1`,
          label: 'Custom YT Music Track',
        };
      }
      if (list) {
        return {
          app: 'ytmusic',
          embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`,
          label: 'Custom YT Music Playlist',
        };
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      if (id) {
        return {
          app: 'ytmusic',
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`,
          label: 'Custom YT Music Track',
        };
      }
    }
    if (host === 'open.spotify.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        ['playlist', 'album', 'track', 'episode', 'show'].includes(parts[0])
      ) {
        return {
          app: 'spotify',
          embedUrl: `https://open.spotify.com/embed/${parts[0]}/${parts[1]}?utm_source=generator&theme=0`,
          label: `Custom Spotify ${parts[0]}`,
        };
      }
    }
  } catch {
    return { app: null, embedUrl: null, label: '' };
  }
  return { app: null, embedUrl: null, label: '' };
}
