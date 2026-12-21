// Phase 2+3 agent logic: summary enrichment, coach insights, write validation.
// Pure functions over the household state payload; no media/Spotify data out.
import { FIVE_DAY_PROGRAM } from '../src/data/program';
import { buildAgentSummary, type AgentSummary } from './agentSummary';

type Rec = Record<string, unknown>;
const DAY = 86400000;
const rec = (v: unknown): Rec | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 ? v : null;
function parseMs(v: unknown): number | null {
  if (typeof v !== 'string' || !v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const ms = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}
const dstr = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;

export interface ProfileExtra {
  id: string;
  totalWorkouts: number;
  caloriesLast7d: number;
  caloriesLast28d: number;
  currentStreakDays: number;
  weeklyStreakWeeks: number;
  consistencyPct28d: number;
  lastFeeling: string | null;
  personalRecords: Array<{ exerciseName: string; bestWeightUsed: string; date: string | null }>;
  achievements: string[];
  programCursor: number | null;
}

function profileExtra(raw: unknown, logs: Rec[], nowMs: number): ProfileExtra | null {
  const p = rec(raw);
  const id = p ? str(p.id) : null;
  if (!p || !id) return null;
  const done: Array<{ ms: number; cal: number; feeling: string | null }> = [];
  for (const e of arr(p.history)) {
    const h = rec(e);
    if (!h || (str(h.type) !== null && str(h.type) !== 'completed')) continue;
    const ms = parseMs(h.dateISO);
    if (ms !== null) done.push({ ms, cal: num(h.caloriesBurned) ?? 0, feeling: str(h.feeling) });
  }
  done.sort((a, b) => a.ms - b.ms);
  const inWin = (d: number) => done.filter((w) => w.ms > nowMs - d * DAY && w.ms <= nowMs + DAY);
  const days = new Set(done.map((w) => dstr(w.ms)));
  // streak: consecutive days ending today or yesterday
  let streak = 0;
  let cursor = days.has(dstr(nowMs)) ? nowMs : nowMs - DAY;
  while (days.has(dstr(cursor))) { streak += 1; cursor -= DAY; }
  // weekly streak: consecutive 7d blocks (ending now) with >=1 workout
  let weeks = 0;
  for (let w = 0; ; w += 1) {
    const hi = nowMs - w * 7 * DAY;
    if (done.some((x) => x.ms > hi - 7 * DAY && x.ms <= hi + DAY)) weeks += 1;
    else break;
    if (w > 104) break;
  }
  const target = num(p.weeklyTargetDays) ?? 5;
  const consistency = Math.min(100, Math.round((inWin(28).length / (target * 4)) * 100));
  // PRs: max numeric weight parsed from weightUsed strings
  const prMap = new Map<string, { name: string; raw: string; val: number; ms: number }>();
  for (const l of logs) {
    if (str(l.profileId) !== id) continue;
    const name = str(l.exerciseName); const wu = str(l.weightUsed);
    if (!name || !wu) continue;
    const val = parseFloat(wu.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(val)) continue;
    const ms = parseMs(l.dateISO) ?? parseMs(l.completedAt) ?? 0;
    const cur = prMap.get(name);
    if (!cur || val > cur.val) prMap.set(name, { name, raw: wu, val, ms });
  }
  const weighDays = new Set(
    arr(p.weightLog).map((w) => { const r = rec(w); const ms = r ? parseMs(r.dateISO) : null; return ms ? dstr(ms) : null; }).filter(Boolean),
  );
  let wStreak = 0; let wc = weighDays.has(dstr(nowMs)) ? nowMs : nowMs - DAY;
  while (weighDays.has(dstr(wc))) { wStreak += 1; wc -= DAY; }
  const ach: string[] = [];
  if (done.length >= 1) ach.push('first-workout');
  if (inWin(7).length >= 4) ach.push('4-in-a-week');
  for (const n of [10, 25, 50, 100]) if (done.length >= n) ach.push(`${n}-workouts`);
  if (wStreak >= 7) ach.push('7-day-weigh-in-streak');
  const start = num(p.startWeightKg); const curW = num(p.currentWeightKg); const goal = num(p.targetWeightKg);
  if (start !== null && curW !== null && goal !== null && start !== goal) {
    const pct = ((start - curW) / (start - goal)) * 100;
    for (const n of [25, 50, 75, 100]) if (pct >= n) ach.push(`weight-${n}pct-to-target`);
  }
  return {
    id,
    totalWorkouts: done.length,
    caloriesLast7d: inWin(7).reduce((s, w) => s + w.cal, 0),
    caloriesLast28d: inWin(28).reduce((s, w) => s + w.cal, 0),
    currentStreakDays: streak,
    weeklyStreakWeeks: done.length ? weeks : 0,
    consistencyPct28d: consistency,
    lastFeeling: done.length ? done[done.length - 1].feeling : null,
    personalRecords: [...prMap.values()].sort((a, b) => b.val - a.val).slice(0, 10)
      .map((x) => ({ exerciseName: x.name, bestWeightUsed: x.raw, date: x.ms ? dstr(x.ms) : null })),
    achievements: ach,
    programCursor: num(p.programCursor),
  };
}

export function nextWorkoutPreview(index: number | null) {
  if (index === null) return null;
  const day = FIVE_DAY_PROGRAM[((index % FIVE_DAY_PROGRAM.length) + FIVE_DAY_PROGRAM.length) % FIVE_DAY_PROGRAM.length];
  if (!day) return null;
  return {
    programIndex: index,
    dayNumber: day.dayNumber,
    title: day.shortTitle,
    focus: day.focus,
    estimatedMinutes: day.estimatedMinutes,
    exercises: day.exercises.map((e) => ({
      id: e.id, name: e.name, muscleGroup: e.muscleGroup,
      sets: e.setsCount, reps: e.repsLabel, suggestedWeight: e.suggestedWeight,
    })),
  };
}

export function buildAgentSummaryV2(state: unknown, now: Date = new Date()) {
  const base: AgentSummary = buildAgentSummary(state, now);
  const root = rec(state);
  const logs = root ? arr(root.exerciseLogs).map(rec).filter((x): x is Rec => x !== null) : [];
  const extras = new Map<string, ProfileExtra>();
  if (root) for (const p of arr(root.profiles)) {
    const ex = profileExtra(p, logs, now.getTime());
    if (ex) extras.set(ex.id, ex);
  }
  return {
    ...base,
    version: 2,
    profiles: base.profiles.map((p) => ({ ...p, ...(extras.get(p.id) ?? {}) })),
    nextWorkout: nextWorkoutPreview(base.nextProgramIndex),
  };
}

export interface Insight { code: string; severity: 'info' | 'nudge' | 'warn'; profileId?: string; message: string }

export function buildCoach(state: unknown, now: Date = new Date()) {
  const s = buildAgentSummaryV2(state, now);
  const insights: Insight[] = [];
  for (const p of s.profiles) {
    const name = p.name ?? p.id;
    if (p.totalWorkouts === 0) {
      insights.push({ code: 'inactive-profile', severity: 'nudge', profileId: p.id, message: `${name} has no logged workouts yet — a short together session is the easiest start.` });
    } else if ((p.daysSinceLastWorkout ?? 0) >= 3) {
      insights.push({ code: 'missed-days', severity: 'warn', profileId: p.id, message: `${name}: ${p.daysSinceLastWorkout} days since last workout. Next up: ${s.nextWorkout?.title ?? 'next day'}.` });
    }
    if (!p.latestWeighIn) {
      insights.push({ code: 'no-weigh-in', severity: 'nudge', profileId: p.id, message: `${name}: no weigh-in logged — trend tracking needs a starting point.` });
    } else if (now.getTime() - (parseMs(p.latestWeighIn.date) ?? 0) > 7 * DAY) {
      insights.push({ code: 'weigh-in-stale', severity: 'nudge', profileId: p.id, message: `${name}: last weigh-in ${p.latestWeighIn.date} — log one this week.` });
    }
    if (p.weighInTrend28dKg !== null && Math.abs(p.weighInTrend28dKg) < 0.3 && p.workoutsLast28d >= 8) {
      insights.push({ code: 'plateau', severity: 'info', profileId: p.id, message: `${name}: weight flat over 28d (${p.weighInTrend28dKg} kg) despite ${p.workoutsLast28d} workouts — consider a small food or volume change.` });
    }
    if (p.lastFeeling === 'tough' && p.workoutsLast7d >= 5) {
      insights.push({ code: 'deload-hint', severity: 'info', profileId: p.id, message: `${name}: ${p.workoutsLast7d} workouts in 7d and last felt tough — an easy day or rest day may help consistency.` });
    }
    if ((p.consistencyPct28d ?? 0) >= 80 && (p.totalWorkouts ?? 0) > 0) {
      insights.push({ code: 'consistency-strong', severity: 'info', profileId: p.id, message: `${name}: ${p.consistencyPct28d}% of target over 28d — strong consistency.` });
    }
  }
  // exercise gaps: program exercises never logged in last 28d (household)
  const root = rec(state);
  const recent = new Set<string>();
  if (root) for (const l of arr(root.exerciseLogs)) {
    const r = rec(l); if (!r) continue;
    const ms = parseMs(r.dateISO) ?? parseMs(r.completedAt);
    if (ms !== null && ms > now.getTime() - 28 * DAY && str(r.exerciseName)) recent.add(str(r.exerciseName)!);
  }
  const allNames = FIVE_DAY_PROGRAM.flatMap((d) => d.exercises.map((e) => e.name));
  const gaps = [...new Set(allNames)].filter((n) => !recent.has(n));
  if (recent.size > 0 && gaps.length > 0) {
    insights.push({ code: 'exercise-gaps', severity: 'info', message: `Not logged in 28d: ${gaps.slice(0, 5).join(', ')}${gaps.length > 5 ? ` (+${gaps.length - 5} more)` : ''}.` });
  }
  const rank = { warn: 0, nudge: 1, info: 2 } as const;
  insights.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const recommendation = insights.length
    ? insights[0].message
    : `On track. Next workout: ${s.nextWorkout?.title ?? '—'} (${s.nextWorkout?.estimatedMinutes ?? '?'} min). Keep the streak going.`;
  return { generatedAt: s.generatedAt, insights, recommendation, nextWorkout: s.nextWorkout };
}

// ---- write validation (pure) ----
export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateWeighIn(body: unknown, now: Date = new Date()): Validation<{ profileId: string; weightKg: number; dateISO: string; note?: string }> {
  const b = rec(body);
  if (!b) return { ok: false, error: 'body must be an object' };
  const profileId = str(b.profileId);
  const weightKg = num(b.weightKg);
  if (!profileId) return { ok: false, error: 'profileId required' };
  if (weightKg === null || weightKg < 30 || weightKg > 250) return { ok: false, error: 'weightKg must be 30-250' };
  const dateISO = str(b.dateISO) ?? dstr(now.getTime());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO) || parseMs(dateISO) === null) return { ok: false, error: 'dateISO must be YYYY-MM-DD' };
  return { ok: true, value: { profileId, weightKg: round1(weightKg), dateISO, note: str(b.note) ?? undefined } };
}

export function validateExerciseLog(body: unknown, now: Date = new Date()) {
  const b = rec(body);
  if (!b) return { ok: false as const, error: 'body must be an object' };
  const profileId = str(b.profileId); const exerciseName = str(b.exerciseName);
  if (!profileId) return { ok: false as const, error: 'profileId required' };
  if (!exerciseName) return { ok: false as const, error: 'exerciseName required' };
  const setsCompleted = num(b.setsCompleted) ?? 1;
  const setsTotal = num(b.setsTotal) ?? setsCompleted;
  if (setsCompleted < 0 || setsCompleted > 20 || setsTotal < 1 || setsTotal > 20) return { ok: false as const, error: 'sets out of range' };
  const dateISO = str(b.dateISO) ?? dstr(now.getTime());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return { ok: false as const, error: 'dateISO must be YYYY-MM-DD' };
  const exerciseId = str(b.exerciseId) ?? exerciseName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const feeling = str(b.feeling);
  return {
    ok: true as const,
    value: {
      id: str(b.id) ?? `agent-${dateISO}-${profileId}-${exerciseId}`,
      dateISO, profileId,
      dayNumber: num(b.dayNumber) ?? 1,
      exerciseId, exerciseName,
      setsCompleted, setsTotal,
      elapsedSeconds: Math.max(0, num(b.elapsedSeconds) ?? 0),
      caloriesBurned: Math.max(0, num(b.caloriesBurned) ?? 0),
      weightUsed: str(b.weightUsed) ?? undefined,
      feeling: feeling && ['easy', 'just_right', 'tough'].includes(feeling) ? feeling : undefined,
      completedAt: str(b.completedAt) ?? now.toISOString(),
    },
  };
}

export function validateAdjust(body: unknown) {
  const b = rec(body);
  if (!b) return { ok: false as const, error: 'body must be an object' };
  const action = str(b.action);
  if (!action || !['rest-day', 'skip-day', 'set-next-day'].includes(action)) {
    return { ok: false as const, error: "action must be 'rest-day'|'skip-day'|'set-next-day'" };
  }
  const dayIndex = num(b.dayIndex);
  if (action === 'set-next-day' && (dayIndex === null || dayIndex < 0 || dayIndex > 5 || !Number.isInteger(dayIndex))) {
    return { ok: false as const, error: 'dayIndex must be integer 0-5' };
  }
  return { ok: true as const, value: { action, profileId: str(b.profileId) ?? undefined, dayIndex: dayIndex ?? undefined } };
}

/** Apply an adjust to a profiles array (pure; returns new array + description). */
export function applyAdjust(profiles: Rec[], adj: { action: string; profileId?: string; dayIndex?: number }, now: Date = new Date()) {
  const dateISO = dstr(now.getTime());
  let changed = 0;
  const next = profiles.map((p) => {
    if (adj.profileId && str(p.id) !== adj.profileId) return p;
    changed += 1;
    const cursor = num(p.programCursor) ?? 0;
    const history = arr(p.history).filter((h) => { const r = rec(h); return !r || str(r.dateISO) !== dateISO; });
    if (adj.action === 'rest-day') {
      return { ...p, restOffsetDays: (num(p.restOffsetDays) ?? 0) + 1,
        history: [...history, { id: `rest-${dateISO}-${str(p.id)}`, dateISO, type: 'rest', dayNumber: cursor + 1, dayTitle: 'Rest / Flexible Pace', note: 'via Muse' }] };
    }
    if (adj.action === 'skip-day') {
      return { ...p, programCursor: (cursor + 1) % 5, restOffsetDays: (num(p.restOffsetDays) ?? 0) + 1,
        history: [...history, { id: `rest-${dateISO}-${str(p.id)}`, dateISO, type: 'rest', dayNumber: cursor + 1, dayTitle: 'Rest / Flexible Pace', note: `skipped day ${cursor + 1} via Muse` }] };
    }
    return { ...p, programCursor: adj.dayIndex ?? cursor };
  });
  return { profiles: next, changed };
}

// ---- complete-workout (mirrors TV completeWorkoutDayForProfiles) ----
export interface CompleteWorkoutInput {
  profileIds: string[];
  dayIndex?: number;
  dateISO: string;
  feeling?: 'easy' | 'just_right' | 'tough';
  note?: string;
}

const denverDateISO = (now: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(now);

export function validateCompleteWorkout(body: unknown, now: Date = new Date()): Validation<CompleteWorkoutInput> {
  const b = rec(body);
  if (!b) return { ok: false, error: 'body must be an object' };
  const rawIds = arr(b.profileIds).map(str).filter((x): x is string => x !== null);
  const profileIds = [...new Set(rawIds)];
  if (!Array.isArray(b.profileIds) || profileIds.length === 0 || profileIds.length !== b.profileIds.length) {
    return { ok: false, error: 'profileIds must be a non-empty array of profile ids' };
  }
  let dayIndex: number | undefined;
  if (b.dayIndex !== undefined) {
    const d = num(b.dayIndex);
    if (d === null || !Number.isInteger(d) || d < 0 || d >= FIVE_DAY_PROGRAM.length) {
      return { ok: false, error: `dayIndex must be integer 0-${FIVE_DAY_PROGRAM.length - 1}` };
    }
    dayIndex = d;
  }
  const dateISO = str(b.dateISO) ?? denverDateISO(now);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO);
  if (!m || dstr(Date.UTC(+m[1], +m[2] - 1, +m[3])) !== dateISO) {
    return { ok: false, error: 'dateISO must be a valid YYYY-MM-DD date' };
  }
  let feeling: CompleteWorkoutInput['feeling'];
  if (b.feeling !== undefined) {
    const f = str(b.feeling);
    if (!f || !['easy', 'just_right', 'tough'].includes(f)) {
      return { ok: false, error: "feeling must be 'easy'|'just_right'|'tough'" };
    }
    feeling = f as CompleteWorkoutInput['feeling'];
  }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : undefined;
  return { ok: true, value: { profileIds, dayIndex, dateISO, feeling, note } };
}

// Same ACSM estimate as src/lib/workoutEngine.ts estimateDayCalories.
function estimateDayCalories(day: (typeof FIVE_DAY_PROGRAM)[number], weightKg: number, profileId: string): number {
  const kcal = (met: number, mins: number) =>
    Math.round(((met * 3.5 * Math.max(35, weightKg)) / 200) * Math.max(0, mins));
  return day.exercises.reduce((sum, ex) => {
    const met = profileId === 'me' ? ex.partnerA.met : profileId === 'wife' ? ex.partnerB.met : ex.met;
    const activeMins = (ex.setsCount * ex.workSeconds) / 60;
    const restMins = (ex.setsCount * ex.restSeconds) / 60;
    return sum + kcal(met, activeMins + 1.5) + kcal(1.8, restMins);
  }, 0);
}

export interface CompleteWorkoutResult {
  profileId: string;
  alreadyCompleted: boolean;
  programCursor: number;
  entry: Rec;
}

/**
 * Apply a workout completion to a profiles array (pure).
 * Mirrors TV semantics: same-date history entry is replaced, cursor advances
 * to (dayIndex+1)%coreCount only on a fresh completion of a non-optional day.
 * Backfill guard: if the cursor already sits at that next index (e.g. it was
 * moved by set-next-day before the completion was recorded), it stays put —
 * and an idempotent re-post never moves it again.
 */
export function applyCompleteWorkout(
  profiles: Rec[],
  input: CompleteWorkoutInput,
  defaultDayIndex: number,
): { profiles: Rec[]; results: CompleteWorkoutResult[]; unknownProfileIds: string[]; dayIndex: number } {
  const dayIndex = input.dayIndex ?? defaultDayIndex;
  const day = FIVE_DAY_PROGRAM[dayIndex] ?? FIVE_DAY_PROGRAM[0];
  const coreCount = Math.max(1, FIVE_DAY_PROGRAM.filter((d) => !d.isOptional).length);
  const nextCursor = (dayIndex + 1) % coreCount;
  const known = new Set(profiles.map((p) => str(p.id)).filter(Boolean));
  const unknownProfileIds = input.profileIds.filter((id) => !known.has(id));
  const targets = new Set(input.profileIds);
  const results: CompleteWorkoutResult[] = [];

  const next = profiles.map((p) => {
    const id = str(p.id);
    if (!id || !targets.has(id)) return p;
    const history = arr(p.history).map(rec).filter((h): h is Rec => h !== null);
    const existing = history.find(
      (h) => str(h.dateISO) === input.dateISO && str(h.type) === 'completed' && num(h.dayNumber) === day.dayNumber,
    );
    const entry: Rec = {
      id: (existing && str(existing.id)) || `done-${input.dateISO}-${id}-agent`,
      dateISO: input.dateISO,
      type: 'completed',
      dayNumber: day.dayNumber,
      dayTitle: day.shortTitle,
      durationMinutes: day.estimatedMinutes,
      caloriesBurned: estimateDayCalories(day, num(p.currentWeightKg) ?? 70, id),
      ...(input.feeling ?? (existing ? str(existing.feeling) : null)
        ? { feeling: input.feeling ?? str(existing!.feeling) }
        : {}),
      ...(input.note ?? (existing ? str(existing.note) : null)
        ? { note: input.note ?? str(existing!.note) }
        : {}),
    };
    const cursor = num(p.programCursor) ?? 0;
    const programCursor = existing || day.isOptional || cursor === nextCursor ? cursor : nextCursor;
    results.push({ profileId: id, alreadyCompleted: Boolean(existing), programCursor, entry });
    return {
      ...p,
      programCursor,
      history: [...history.filter((h) => str(h.dateISO) !== input.dateISO), entry],
    };
  });
  return { profiles: next, results, unknownProfileIds, dayIndex };
}

// --- Voice-through-Muse workout commands (next exercise etc.) ---
export const AGENT_COMMANDS = [
  'next-exercise', 'prev-exercise', 'set-done', 'skip-exercise',
  'pause-timer', 'resume-timer', 'add-rest-seconds', 'start-rest', 'start-set',
] as const;
export type AgentCommandAction = (typeof AGENT_COMMANDS)[number];

export interface CheckpointLike {
  selectedProgramIndex: number;
  exerciseIdx: number;
  currentSet: number;
  inWarmup?: boolean;
  timerPhase: 'demo' | 'work' | 'rest';
  demoLeft: number;
  workElapsed: number;
  restLeft: number;
  restDuration: number;
  timerRunning: boolean;
}

export function validateCommand(body: unknown) {
  const b = rec(body);
  if (!b) return { ok: false as const, error: 'body must be an object' };
  const action = str(b.action);
  if (!action || !(AGENT_COMMANDS as readonly string[]).includes(action)) {
    return { ok: false as const, error: `action must be one of ${AGENT_COMMANDS.join('|')}` };
  }
  const seconds = num(b.seconds);
  if (seconds !== null && (!Number.isInteger(seconds) || seconds < -600 || seconds > 600)) {
    return { ok: false as const, error: 'seconds must be integer -600..600' };
  }
  return {
    ok: true as const,
    value: { action: action as AgentCommandAction, seconds: seconds ?? undefined },
  };
}

/**
 * Pure checkpoint transition for voice commands. Exercise/set counts come
 * from FIVE_DAY_PROGRAM[selectedProgramIndex]; unknown index (e.g. Day 6
 * bonus queue, built client-side) falls back to clamp 0..11, 3 sets.
 * Note: TV applyCloudState applies exerciseIdx/currentSet/timerPhase/
 * restLeft/demoLeft/workElapsed/inWarmup, but not timerRunning — pause/
 * resume persist server-side and may not flip the on-screen timer until
 * a UI change applies it.
 * TV set semantics: during timerPhase 'rest', currentSet is the last
 * COMPLETED set; rest-end (advanceAfterRest) starts currentSet+1, or the
 * next exercise when currentSet >= setsCount. set-done therefore keeps
 * currentSet unchanged when entering rest — incrementing here would
 * double-count and skip a set on rest-end.
 */
export function applyCommand<T extends CheckpointLike>(
  cp: T,
  cmd: { action: AgentCommandAction; seconds?: number },
): { checkpoint: T; changed: boolean; exerciseName: string | null; atEnd: boolean } {
  const day = FIVE_DAY_PROGRAM[cp.selectedProgramIndex];
  const exercises = day?.exercises ?? [];
  const maxIdx = exercises.length > 0 ? exercises.length - 1 : 11;
  const clampIdx = (i: number) => Math.min(maxIdx, Math.max(0, i));
  const curIdx = clampIdx(Math.trunc(cp.exerciseIdx) || 0);
  const cur = exercises[curIdx];
  const setsTotal = cur?.setsCount ?? 3;
  const next: T = { ...cp, exerciseIdx: curIdx };
  let changed = true;
  let atEnd = false;

  const goTo = (idx: number) => {
    const target = clampIdx(idx);
    const ex = exercises[target];
    next.exerciseIdx = target;
    next.currentSet = 1;
    next.inWarmup = false;
    next.timerPhase = 'work';
    next.workElapsed = 0;
    if (ex) {
      next.demoLeft = ex.demoSeconds;
      next.restDuration = ex.restSeconds;
      next.restLeft = ex.restSeconds;
    }
    next.timerRunning = true;
    atEnd = target >= maxIdx;
    changed = target !== curIdx || cp.currentSet !== 1 || Boolean(cp.inWarmup);
  };

  switch (cmd.action) {
    case 'next-exercise':
    case 'skip-exercise':
      if (cp.inWarmup) goTo(0);
      else if (curIdx >= maxIdx) { atEnd = true; changed = false; }
      else goTo(curIdx + 1);
      break;
    case 'prev-exercise':
      if (curIdx <= 0) changed = false;
      else goTo(curIdx - 1);
      break;
    case 'set-done': {
      const set = Math.max(1, Math.trunc(cp.currentSet) || 1);
      if (set < setsTotal) {
        // Keep currentSet = completed set; TV rest-end advances to set+1.
        next.currentSet = set;
        next.inWarmup = false;
        next.timerPhase = 'rest';
        next.restLeft = next.restDuration > 0 ? next.restDuration : (cur?.restSeconds ?? 60);
        next.timerRunning = true;
      } else if (curIdx < maxIdx) {
        goTo(curIdx + 1);
      } else {
        atEnd = true;
        next.timerRunning = false;
        changed = cp.timerRunning !== false;
      }
      break;
    }
    case 'pause-timer':
      changed = cp.timerRunning !== false;
      next.timerRunning = false;
      break;
    case 'resume-timer':
      changed = cp.timerRunning !== true;
      next.timerRunning = true;
      break;
    case 'add-rest-seconds': {
      const delta = cmd.seconds ?? 15;
      const restLeft = Math.min(3600, Math.max(0, (cp.restLeft || 0) + delta));
      changed = restLeft !== cp.restLeft || cp.timerPhase !== 'rest';
      next.timerPhase = 'rest';
      next.restLeft = restLeft;
      if (restLeft > next.restDuration) next.restDuration = restLeft;
      next.timerRunning = true;
      break;
    }
    case 'start-rest': {
      const secs = cmd.seconds ?? (cp.restDuration > 0 ? cp.restDuration : (cur?.restSeconds ?? 60));
      next.timerPhase = 'rest';
      next.restLeft = Math.min(3600, Math.max(0, secs));
      next.restDuration = next.restLeft;
      next.timerRunning = true;
      break;
    }
    case 'start-set': {
      // End rest now; TV advanceAfterRest starts currentSet+1 (or next
      // exercise after the final set). No-op outside rest phase.
      if (cp.timerPhase !== 'rest') { changed = false; break; }
      next.restLeft = 0;
      next.timerRunning = true;
      changed = cp.restLeft !== 0 || cp.timerRunning !== true;
      break;
    }
  }
  const finalEx = exercises[next.exerciseIdx];
  return { checkpoint: next, changed, exerciseName: finalEx?.name ?? null, atEnd };
}
