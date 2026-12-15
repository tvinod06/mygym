import type {
  Equipment,
  EquipmentStation,
  ExerciseItem,
  HistoryEntry,
  RollingDaySlot,
  UserProfile,
  WorkoutDay,
} from '../types/gym';

// Weight bench has the barbell stand attached, so bench + barbell share one physical station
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
      .slice(-5)
      .filter((entry) => entry.type === 'completed')
      .map((entry) => entry.dayNumber),
  );

  return Array.from({ length: program.length }, (_, offset) => {
    const programIndex = (profile.programCursor + offset) % program.length;
    const day = program[programIndex];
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
  const targetSet = new Set(targetIds);

  return profiles.map((profile) => {
    if (!targetSet.has(profile.id)) {
      return profile;
    }
    const filteredHistory = profile.history.filter((h) => h.dateISO !== dateISO);
    const entry: HistoryEntry = {
      id: `done-${dateISO}-${profile.id}-${Date.now()}`,
      dateISO,
      type: 'completed',
      dayNumber: completedDay.dayNumber,
      dayTitle: completedDay.shortTitle,
      durationMinutes: completedDay.estimatedMinutes,
    };
    const nextCursor = (dayIndex + 1) % program.length;
    return {
      ...profile,
      programCursor: nextCursor,
      history: [...filteredHistory, entry],
    };
  });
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
  app: 'youtube' | null;
  embedUrl: string | null;
  label: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { app: null, embedUrl: null, label: '' };
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = parsed.searchParams.get('v');
      const list = parsed.searchParams.get('list');
      if (v) {
        return {
          app: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v)}?rel=0&modestbranding=1`,
          label: 'Custom YouTube Video',
        };
      }
      if (list) {
        return {
          app: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`,
          label: 'Custom YouTube Playlist',
        };
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      if (id) {
        return {
          app: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`,
          label: 'Custom YouTube Video',
        };
      }
    }
  } catch {
    return { app: null, embedUrl: null, label: '' };
  }
  return { app: null, embedUrl: null, label: '' };
}
