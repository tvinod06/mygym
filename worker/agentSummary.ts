// Pure builder for GET /api/agent/summary.
// Deliberately excludes mediaConfig / Spotify data and any secrets:
// only training, profile-goal, and weigh-in aggregates leave the Worker.

export interface AgentProfileSummary {
  id: string;
  name: string | null;
  goal: string | null;
  currentWeightKg: number | null;
  targetWeightKg: number | null;
  lastWorkoutDate: string | null;
  daysSinceLastWorkout: number | null;
  workoutsLast7d: number;
  workoutsLast28d: number;
  latestWeighIn: { date: string; weightKg: number } | null;
  weighInTrend28dKg: number | null;
}

export interface AgentSummary {
  generatedAt: string;
  exists: boolean;
  profiles: AgentProfileSummary[];
  nextProgramIndex: number | null;
  activeTraining: {
    sessionChosen: boolean;
    selectedProgramIndex: number;
    exerciseIdx: number;
    currentSet: number;
    timerRunning: boolean;
    updatedAt: string | null;
  } | null;
  exerciseLogsLast7d: number;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Parse a YYYY-MM-DD date (or full ISO timestamp) to UTC epoch ms, or null. */
function parseDateMs(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const ms = Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function toDateString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function summarizeProfile(raw: unknown, nowMs: number): AgentProfileSummary | null {
  const profile = asRecord(raw);
  if (!profile) return null;
  const id = asString(profile.id) ?? (profile.id != null ? String(profile.id) : null);
  if (!id) return null;

  // Completed workouts only; rest entries do not count as training.
  const workoutMs: number[] = [];
  for (const entry of asArray(profile.history)) {
    const h = asRecord(entry);
    if (!h) continue;
    const type = asString(h.type);
    if (type !== null && type !== 'completed') continue;
    const ms = parseDateMs(h.dateISO);
    if (ms !== null) workoutMs.push(ms);
  }
  workoutMs.sort((a, b) => a - b);
  const lastWorkoutMs = workoutMs.length > 0 ? workoutMs[workoutMs.length - 1] : null;
  const within = (days: number) =>
    workoutMs.filter((ms) => ms > nowMs - days * DAY_MS && ms <= nowMs + DAY_MS).length;

  const weighIns: Array<{ ms: number; weightKg: number }> = [];
  for (const entry of asArray(profile.weightLog)) {
    const w = asRecord(entry);
    if (!w) continue;
    const ms = parseDateMs(w.dateISO);
    const weightKg = asNumber(w.weightKg);
    if (ms !== null && weightKg !== null) weighIns.push({ ms, weightKg });
  }
  weighIns.sort((a, b) => a.ms - b.ms);
  const latest = weighIns.length > 0 ? weighIns[weighIns.length - 1] : null;

  // Trend: latest weigh-in minus the earliest weigh-in inside the 28d window
  // ending at the latest weigh-in. Needs at least two points in the window.
  let trend: number | null = null;
  if (latest) {
    const inWindow = weighIns.filter((w) => w.ms > latest.ms - 28 * DAY_MS && w.ms <= latest.ms);
    if (inWindow.length >= 2) {
      trend = Math.round((latest.weightKg - inWindow[0].weightKg) * 10) / 10;
    }
  }

  return {
    id,
    name: asString(profile.name),
    goal: asString(profile.goalTitle) ?? asString(profile.goalMode),
    currentWeightKg: asNumber(profile.currentWeightKg) ?? latest?.weightKg ?? null,
    targetWeightKg: asNumber(profile.targetWeightKg),
    lastWorkoutDate: lastWorkoutMs !== null ? toDateString(lastWorkoutMs) : null,
    daysSinceLastWorkout:
      lastWorkoutMs !== null ? Math.max(0, Math.floor((nowMs - lastWorkoutMs) / DAY_MS)) : null,
    workoutsLast7d: within(7),
    workoutsLast28d: within(28),
    latestWeighIn: latest ? { date: toDateString(latest.ms), weightKg: latest.weightKg } : null,
    weighInTrend28dKg: trend,
  };
}

/**
 * Build the agent summary from the household state payload (or null when no
 * state has been saved yet). Never copies mediaConfig/Spotify fields through.
 */
export function buildAgentSummary(state: unknown, now: Date = new Date()): AgentSummary {
  const nowMs = now.getTime();
  const root = asRecord(state);

  const profiles = root
    ? asArray(root.profiles)
        .map((p) => summarizeProfile(p, nowMs))
        .filter((p): p is AgentProfileSummary => p !== null)
    : [];

  const training = root ? asRecord(root.activeTraining) : null;
  const selectedProgramIndex = training ? asNumber(training.selectedProgramIndex) : null;

  let exerciseLogsLast7d = 0;
  if (root) {
    for (const entry of asArray(root.exerciseLogs)) {
      const log = asRecord(entry);
      if (!log) continue;
      const ms = parseDateMs(log.dateISO) ?? parseDateMs(log.completedAt);
      if (ms !== null && ms > nowMs - 7 * DAY_MS && ms <= nowMs + DAY_MS) {
        exerciseLogsLast7d += 1;
      }
    }
  }

  return {
    generatedAt: now.toISOString(),
    exists: root !== null,
    profiles,
    nextProgramIndex: selectedProgramIndex,
    activeTraining: training
      ? {
          sessionChosen: training.sessionChosen === true,
          selectedProgramIndex: selectedProgramIndex ?? 0,
          exerciseIdx: asNumber(training.exerciseIdx) ?? 0,
          currentSet: asNumber(training.currentSet) ?? 1,
          timerRunning: training.timerRunning === true,
          updatedAt: asString(training.updatedAt),
        }
      : null,
    exerciseLogsLast7d,
  };
}

/** Constant-time-ish string comparison (length still leaks, contents do not). */
export function timingSafeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    diff |=
      (a.charCodeAt(i % Math.max(a.length, 1)) || 0) ^
      (b.charCodeAt(i % Math.max(b.length, 1)) || 0);
  }
  return diff === 0;
}
