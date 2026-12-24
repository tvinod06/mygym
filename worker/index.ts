import { DurableObject } from 'cloudflare:workers';
import { timingSafeEqual } from './agentSummary';
import { applyAdjust, applyCommand, applyCompleteWorkout, buildAgentSummaryV2, buildCoach, validateAdjust, validateCommand, validateCompleteWorkout, validateExerciseLog, validateWeighIn, type AgentCommandAction, type CompleteWorkoutInput } from './agentApi';

// Secret set via `wrangler secret put AGENT_TOKEN` (see README "Agent API").
// Declared here so the generated worker-configuration.d.ts stays untouched;
// interface merging adds it to the global Env type.
declare global {
  interface Env {
    AGENT_TOKEN?: string;
  }
}

export interface ActiveTrainingCheckpoint {
  sessionChosen: boolean;
  selectedProgramIndex: number;
  exerciseIdx: number;
  currentSet: number;
  inWarmup?: boolean;
  warmupLeft?: number;
  completedWarmupDays?: string[];
  guideMode: 'photo' | 'demo' | 'video';
  timerPhase: 'demo' | 'work' | 'rest';
  demoLeft: number;
  workElapsed: number;
  restLeft: number;
  restDuration: number;
  timerRunning: boolean;
  stageFullscreen: boolean;
  updatedAt: string;
}

export type SpotifyBackendStatus = {
  hasClientId: boolean;
  linked: boolean;
  hasRefreshToken: boolean;
  hasStreamingScope: boolean;
  expiresAt: number | null;
  grantedScope?: string;
  accountId?: string;
  displayName?: string;
};

export type SpotifyPlaylistPayload = {
  id: string;
  app: 'spotify';
  title: string;
  sub: string;
  embedUrl: string;
  uri?: string;
  thumb: string;
};

export type SpotifyPublicAccount = {
  accountId?: string;
  displayName?: string;
  playlists?: SpotifyPlaylistPayload[];
  playlistsCachedAt?: number;
  quotaExceeded?: boolean;
  grantedScope?: string;
};

type SpotifyAuthRow = {
  client_id: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: number | null;
  granted_scope: string | null;
  account_id: string | null;
  display_name: string | null;
  updated_at: string;
};

export interface ExerciseCompletionLogPayload {
  id: string;
  dateISO: string;
  profileId: string;
  dayNumber: number;
  exerciseId: string;
  exerciseName: string;
  setsCompleted: number;
  setsTotal: number;
  elapsedSeconds: number;
  caloriesBurned: number;
  weightUsed?: string;
  feeling?: string;
  completedAt: string;
}

export interface HouseholdCloudPayload {
  profiles: Array<Record<string, unknown>>;
  activeProfileId: string;
  sessionMode: 'together' | 'solo';
  activeMediaApp: 'spotify';
  soundEnabled: boolean;
  voiceEnabled: boolean;
  oledShiftEnabled: boolean;
  activeTraining: ActiveTrainingCheckpoint;
  mediaConfig: Record<string, unknown>;
  exerciseLogs?: ExerciseCompletionLogPayload[];
  clientNonce?: string;
  updatedAt: string;
}

const PIN_SESSION_TTL_MS = 1000 * 60 * 60; // 1 hour of inactivity
const PIN_SESSION_TTL_SECONDS = 60 * 60;
const PIN_MAX_FAILS = 5;
const PIN_LOCKOUT_MS = 15_000;

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeMediaConfigForCloud(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const copy: Record<string, unknown> = { ...raw };
  if (copy.spotify && typeof copy.spotify === 'object') {
    const sp = copy.spotify as Record<string, unknown>;
    copy.spotify = {
      accountId: sp.accountId,
      displayName: sp.displayName,
      playlists: sp.playlists,
      playlistsCachedAt: sp.playlistsCachedAt,
      quotaExceeded: sp.quotaExceeded,
      grantedScope: sp.grantedScope,
    };
  }
  return copy;
}

export class GymHouseholdDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS household_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          profiles_json TEXT NOT NULL,
          active_profile_id TEXT NOT NULL,
          session_mode TEXT NOT NULL,
          active_media_app TEXT NOT NULL,
          sound_enabled INTEGER NOT NULL,
          voice_enabled INTEGER NOT NULL,
          oled_shift_enabled INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS workout_history (
          entry_key TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          entry_id TEXT NOT NULL,
          date_iso TEXT NOT NULL,
          entry_type TEXT NOT NULL,
          day_number INTEGER NOT NULL,
          day_title TEXT NOT NULL,
          duration_minutes INTEGER,
          calories_burned INTEGER
        );

        CREATE TABLE IF NOT EXISTS weight_logs (
          entry_key TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          entry_id TEXT NOT NULL,
          date_iso TEXT NOT NULL,
          weight_kg REAL NOT NULL,
          note TEXT
        );

        CREATE TABLE IF NOT EXISTS active_training (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          checkpoint_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS media_connections (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          config_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS spotify_auth (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          client_id TEXT,
          access_token TEXT,
          refresh_token TEXT,
          expires_at INTEGER,
          granted_scope TEXT,
          account_id TEXT,
          display_name TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS exercise_logs (
          log_key TEXT PRIMARY KEY,
          entry_id TEXT NOT NULL,
          date_iso TEXT NOT NULL,
          profile_id TEXT NOT NULL,
          day_number INTEGER NOT NULL,
          exercise_id TEXT NOT NULL,
          exercise_name TEXT NOT NULL,
          sets_completed INTEGER NOT NULL,
          sets_total INTEGER NOT NULL,
          elapsed_seconds INTEGER NOT NULL,
          calories_burned INTEGER NOT NULL,
          weight_used TEXT,
          feeling TEXT,
          completed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_sessions (
          token TEXT PRIMARY KEY,
          expires_at INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS auth_attempts (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          fail_count INTEGER NOT NULL,
          locked_until INTEGER NOT NULL
        );
      `);

      const exCols = this.ctx.storage.sql
        .exec<{ name: string }>('PRAGMA table_info(exercise_logs)')
        .toArray()
        .map((c) => c.name);
      if (!exCols.includes('weight_used')) {
        this.ctx.storage.sql.exec('ALTER TABLE exercise_logs ADD COLUMN weight_used TEXT');
      }

      // Safe schema upgrades for existing Durable Object SQLite instances
      const cols = this.ctx.storage.sql
        .exec<{ name: string }>('PRAGMA table_info(workout_history)')
        .toArray()
        .map((c) => c.name);
      if (!cols.includes('calories_burned')) {
        this.ctx.storage.sql.exec('ALTER TABLE workout_history ADD COLUMN calories_burned INTEGER');
      }
      if (!cols.includes('feeling')) {
        this.ctx.storage.sql.exec('ALTER TABLE workout_history ADD COLUMN feeling TEXT');
      }
      if (!cols.includes('note')) {
        this.ctx.storage.sql.exec('ALTER TABLE workout_history ADD COLUMN note TEXT');
      }
    });
  }

  private readState(): HouseholdCloudPayload | null {
    const metaRow = this.ctx.storage.sql
      .exec<{
        profiles_json: string;
        active_profile_id: string;
        session_mode: string;
        active_media_app: string;
        sound_enabled: number;
        voice_enabled: number;
        oled_shift_enabled: number;
        updated_at: string;
      }>('SELECT * FROM household_meta WHERE id = 1')
      .toArray()[0];

    if (!metaRow) {
      return null;
    }

    const historyRows = this.ctx.storage.sql
      .exec<{
        profile_id: string;
        entry_id: string;
        date_iso: string;
        entry_type: string;
        day_number: number;
        day_title: string;
        duration_minutes: number | null;
        calories_burned: number | null;
        feeling: string | null;
        note: string | null;
      }>('SELECT * FROM workout_history ORDER BY date_iso ASC')
      .toArray();

    const historyByProfile = new Map<string, Array<Record<string, unknown>>>();
    for (const row of historyRows) {
      const list = historyByProfile.get(row.profile_id) ?? [];
      list.push({
        id: row.entry_id,
        dateISO: row.date_iso,
        type: row.entry_type,
        dayNumber: row.day_number,
        dayTitle: row.day_title,
        durationMinutes: row.duration_minutes ?? undefined,
        caloriesBurned: row.calories_burned ?? undefined,
        feeling: row.feeling ?? undefined,
        note: row.note ?? undefined,
      });
      historyByProfile.set(row.profile_id, list);
    }

    const weightRows = this.ctx.storage.sql
      .exec<{
        profile_id: string;
        entry_id: string;
        date_iso: string;
        weight_kg: number;
        note: string | null;
      }>('SELECT * FROM weight_logs ORDER BY date_iso ASC')
      .toArray();

    const weightByProfile = new Map<string, Array<Record<string, unknown>>>();
    for (const row of weightRows) {
      const list = weightByProfile.get(row.profile_id) ?? [];
      list.push({
        id: row.entry_id,
        dateISO: row.date_iso,
        weightKg: row.weight_kg,
        note: row.note ?? undefined,
      });
      weightByProfile.set(row.profile_id, list);
    }

    const rawProfiles = JSON.parse(metaRow.profiles_json) as Array<Record<string, unknown>>;
    const profiles = rawProfiles.map((p) => {
      const id = String(p.id);
      return {
        ...p,
        history: historyByProfile.get(id) ?? (Array.isArray(p.history) ? p.history : []),
        weightLog: weightByProfile.get(id) ?? (Array.isArray(p.weightLog) ? p.weightLog : []),
      };
    });

    const trainingRow = this.ctx.storage.sql
      .exec<{ checkpoint_json: string }>('SELECT checkpoint_json FROM active_training WHERE id = 1')
      .toArray()[0];

    const mediaRow = this.ctx.storage.sql
      .exec<{ config_json: string }>('SELECT config_json FROM media_connections WHERE id = 1')
      .toArray()[0];

    const activeTraining: ActiveTrainingCheckpoint = trainingRow
      ? {
          sessionChosen: false,
          selectedProgramIndex: 0,
          exerciseIdx: 0,
          currentSet: 1,
          guideMode: 'photo',
          timerPhase: 'demo',
          demoLeft: 10,
          workElapsed: 0,
          restLeft: 75,
          restDuration: 75,
          timerRunning: false,
          stageFullscreen: false,
          updatedAt: metaRow.updated_at,
          ...(JSON.parse(trainingRow.checkpoint_json) as Partial<ActiveTrainingCheckpoint>),
        }
      : {
          sessionChosen: false,
          selectedProgramIndex: 0,
          exerciseIdx: 0,
          currentSet: 1,
          guideMode: 'photo',
          timerPhase: 'demo',
          demoLeft: 10,
          workElapsed: 0,
          restLeft: 75,
          restDuration: 75,
          timerRunning: false,
          stageFullscreen: false,
          updatedAt: metaRow.updated_at,
        };

    const mediaConfig = mediaRow
      ? sanitizeMediaConfigForCloud(JSON.parse(mediaRow.config_json) as Record<string, unknown>)
      : {};

    const exerciseLogRows = this.ctx.storage.sql
      .exec<{
        entry_id: string;
        date_iso: string;
        profile_id: string;
        day_number: number;
        exercise_id: string;
        exercise_name: string;
        sets_completed: number;
        sets_total: number;
        elapsed_seconds: number;
        calories_burned: number;
        weight_used: string | null;
        feeling: string | null;
        completed_at: string;
      }>('SELECT * FROM exercise_logs ORDER BY completed_at DESC LIMIT 200')
      .toArray();

    const exerciseLogs: ExerciseCompletionLogPayload[] = exerciseLogRows.map((r) => ({
      id: r.entry_id,
      dateISO: r.date_iso,
      profileId: r.profile_id,
      dayNumber: r.day_number,
      exerciseId: r.exercise_id,
      exerciseName: r.exercise_name,
      setsCompleted: r.sets_completed,
      setsTotal: r.sets_total,
      elapsedSeconds: r.elapsed_seconds,
      caloriesBurned: r.calories_burned,
      weightUsed: r.weight_used ?? undefined,
      feeling: r.feeling ?? undefined,
      completedAt: r.completed_at,
    }));

    return {
      profiles,
      activeProfileId: metaRow.active_profile_id,
      sessionMode: metaRow.session_mode === 'solo' ? 'solo' : 'together',
      activeMediaApp: 'spotify',
      soundEnabled: metaRow.sound_enabled === 1,
      voiceEnabled: metaRow.voice_enabled === 1,
      oledShiftEnabled: metaRow.oled_shift_enabled === 1,
      activeTraining,
      mediaConfig,
      exerciseLogs,
      updatedAt: metaRow.updated_at,
    };
  }

  private writeFullState(payload: HouseholdCloudPayload): HouseholdCloudPayload {
    const now = new Date().toISOString();
    const profilesWithoutHistory = payload.profiles.map((p) => {
      const copy = { ...p };
      delete copy.history;
      delete copy.weightLog;
      return copy;
    });

    this.ctx.storage.sql.exec(
      `INSERT INTO household_meta (
        id, profiles_json, active_profile_id, session_mode, active_media_app,
        sound_enabled, voice_enabled, oled_shift_enabled, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        profiles_json = excluded.profiles_json,
        active_profile_id = excluded.active_profile_id,
        session_mode = excluded.session_mode,
        active_media_app = excluded.active_media_app,
        sound_enabled = excluded.sound_enabled,
        voice_enabled = excluded.voice_enabled,
        oled_shift_enabled = excluded.oled_shift_enabled,
        updated_at = excluded.updated_at`,
      JSON.stringify(profilesWithoutHistory),
      payload.activeProfileId,
      payload.sessionMode,
      payload.activeMediaApp,
      payload.soundEnabled ? 1 : 0,
      payload.voiceEnabled ? 1 : 0,
      payload.oledShiftEnabled ? 1 : 0,
      now,
    );

    // Replace normalized calendar/workout history & weight_logs tables atomically
    this.ctx.storage.sql.exec('DELETE FROM workout_history');
    this.ctx.storage.sql.exec('DELETE FROM weight_logs');
    for (const profile of payload.profiles) {
      const pid = String(profile.id);
      const history = Array.isArray(profile.history)
        ? (profile.history as Array<Record<string, unknown>>)
        : [];
      for (const h of history) {
        const dateISO = String(h.dateISO ?? '');
        if (!dateISO) continue;
        const entryKey = `${pid}:${dateISO}`;
        this.ctx.storage.sql.exec(
          `INSERT INTO workout_history (
            entry_key, profile_id, entry_id, date_iso, entry_type, day_number, day_title, duration_minutes, calories_burned, feeling, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(entry_key) DO UPDATE SET
            entry_id = excluded.entry_id,
            entry_type = excluded.entry_type,
            day_number = excluded.day_number,
            day_title = excluded.day_title,
            duration_minutes = excluded.duration_minutes,
            calories_burned = excluded.calories_burned,
            feeling = excluded.feeling,
            note = excluded.note`,
          entryKey,
          pid,
          String(h.id ?? entryKey),
          dateISO,
          String(h.type ?? 'completed'),
          Number(h.dayNumber ?? 1),
          String(h.dayTitle ?? ''),
          h.durationMinutes !== undefined ? Number(h.durationMinutes) : null,
          h.caloriesBurned !== undefined ? Number(h.caloriesBurned) : null,
          h.feeling !== undefined ? String(h.feeling) : null,
          h.note !== undefined ? String(h.note) : null,
        );
      }

      const weightLog = Array.isArray(profile.weightLog)
        ? (profile.weightLog as Array<Record<string, unknown>>)
        : [];
      for (const w of weightLog) {
        const dateISO = String(w.dateISO ?? '');
        if (!dateISO) continue;
        const entryKey = `${pid}:${dateISO}`;
        this.ctx.storage.sql.exec(
          `INSERT INTO weight_logs (
            entry_key, profile_id, entry_id, date_iso, weight_kg, note
          ) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(entry_key) DO UPDATE SET
            entry_id = excluded.entry_id,
            weight_kg = excluded.weight_kg,
            note = excluded.note`,
          entryKey,
          pid,
          String(w.id ?? entryKey),
          dateISO,
          Number(w.weightKg ?? 0),
          w.note !== undefined ? String(w.note) : null,
        );
      }
    }

    const checkpoint: ActiveTrainingCheckpoint = {
      ...payload.activeTraining,
      updatedAt: now,
    };

    this.ctx.storage.sql.exec(
      `INSERT INTO active_training (id, checkpoint_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         checkpoint_json = excluded.checkpoint_json,
         updated_at = excluded.updated_at`,
      JSON.stringify(checkpoint),
      now,
    );

    this.ctx.storage.sql.exec(
      `INSERT INTO media_connections (id, config_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`,
      JSON.stringify(sanitizeMediaConfigForCloud(payload.mediaConfig)),
      now,
    );

    if (Array.isArray(payload.exerciseLogs)) {
      for (const log of payload.exerciseLogs) {
        this.upsertExerciseLog(log);
      }
    }

    const saved = this.readState() ?? { ...payload, updatedAt: now };
    const broadcastPayload: HouseholdCloudPayload = payload.clientNonce
      ? { ...saved, clientNonce: payload.clientNonce }
      : saved;
    this.broadcastState(broadcastPayload);
    return broadcastPayload;
  }

  private upsertExerciseLog(log: ExerciseCompletionLogPayload): void {
    const logKey = `${log.dateISO}:${log.profileId}:${log.exerciseId}`;
    this.ctx.storage.sql.exec(
      `INSERT INTO exercise_logs (
        log_key, entry_id, date_iso, profile_id, day_number, exercise_id, exercise_name,
        sets_completed, sets_total, elapsed_seconds, calories_burned, weight_used, feeling, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(log_key) DO UPDATE SET
        entry_id = excluded.entry_id,
        sets_completed = MAX(exercise_logs.sets_completed, excluded.sets_completed),
        elapsed_seconds = exercise_logs.elapsed_seconds + excluded.elapsed_seconds,
        calories_burned = excluded.calories_burned,
        weight_used = COALESCE(excluded.weight_used, exercise_logs.weight_used),
        feeling = COALESCE(excluded.feeling, exercise_logs.feeling),
        completed_at = excluded.completed_at`,
      logKey,
      log.id,
      log.dateISO,
      log.profileId,
      log.dayNumber,
      log.exerciseId,
      log.exerciseName,
      log.setsCompleted,
      log.setsTotal,
      log.elapsedSeconds,
      log.caloriesBurned,
      log.weightUsed ?? null,
      log.feeling ?? null,
      log.completedAt,
    );
  }

  private bumpMetaUpdatedAt(now = new Date().toISOString()): void {
    this.ctx.storage.sql.exec(
      'UPDATE household_meta SET updated_at = ? WHERE id = 1',
      now,
    );
  }

  async logExerciseProgress(
    log: ExerciseCompletionLogPayload,
    clientNonce?: string,
  ): Promise<{ ok: true; completedAt: string }> {
    this.upsertExerciseLog(log);
    this.bumpMetaUpdatedAt();
    const state = this.readState();
    if (state) {
      const broadcastPayload: HouseholdCloudPayload = clientNonce
        ? { ...state, clientNonce }
        : state;
      this.broadcastState(broadcastPayload, 'state_updated');
    }
    return { ok: true, completedAt: log.completedAt };
  }

  private writeCheckpoint(checkpoint: ActiveTrainingCheckpoint): void {
    const now = new Date().toISOString();
    const normalized: ActiveTrainingCheckpoint = { ...checkpoint, updatedAt: now };
    this.ctx.storage.sql.exec(
      `INSERT INTO active_training (id, checkpoint_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         checkpoint_json = excluded.checkpoint_json,
         updated_at = excluded.updated_at`,
      JSON.stringify(normalized),
      now,
    );
  }

  private broadcastState(
    state: HouseholdCloudPayload,
    type: 'state' | 'state_updated' = 'state_updated',
  ): void {
    const msg = JSON.stringify({ type, data: state });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        // closed socket
      }
    }
  }

  async getHouseholdState(): Promise<HouseholdCloudPayload | null> {
    return this.readState();
  }

  async saveHouseholdState(payload: HouseholdCloudPayload): Promise<HouseholdCloudPayload> {
    return this.writeFullState(payload);
  }

  async saveCheckpoint(checkpoint: ActiveTrainingCheckpoint): Promise<{ ok: true; updatedAt: string }> {
    this.writeCheckpoint(checkpoint);
    return { ok: true, updatedAt: new Date().toISOString() };
  }

  async agentWeighIn(input: { profileId: string; weightKg: number; dateISO: string; note?: string }) {
    const state = this.readState();
    if (!state) return { ok: false as const, error: 'no household state' };
    let found = false;
    const profiles = state.profiles.map((p) => {
      if (String(p.id) !== input.profileId) return p;
      found = true;
      const log = (Array.isArray(p.weightLog) ? p.weightLog : []) as Array<Record<string, unknown>>;
      const rest = log.filter((w) => String(w.dateISO) !== input.dateISO);
      const entry = { id: `agent-weigh-${input.dateISO}-${input.profileId}`, dateISO: input.dateISO, weightKg: input.weightKg, note: input.note ?? 'via Muse' };
      const weightLog = [...rest, entry].sort((a, b) => String(a.dateISO).localeCompare(String(b.dateISO)));
      const isLatest = weightLog[weightLog.length - 1] === entry;
      return { ...p, weightLog, ...(isLatest ? { currentWeightKg: input.weightKg } : {}) };
    });
    if (!found) return { ok: false as const, error: 'profile not found' };
    this.writeFullState({ ...state, profiles });
    return { ok: true as const, profileId: input.profileId, weightKg: input.weightKg, dateISO: input.dateISO };
  }

  async agentAdjust(adj: { action: string; profileId?: string; dayIndex?: number }) {
    const state = this.readState();
    if (!state) return { ok: false as const, error: 'no household state' };
    if (adj.profileId && !state.profiles.some((p) => String(p.id) === adj.profileId)) {
      return { ok: false as const, error: 'profile not found' };
    }
    const { profiles, changed } = applyAdjust(state.profiles as Array<Record<string, unknown>>, adj);
    const training = { ...state.activeTraining };
    if (adj.action === 'set-next-day' && adj.dayIndex !== undefined) training.selectedProgramIndex = adj.dayIndex;
    if (adj.action === 'skip-day') training.selectedProgramIndex = ((training.selectedProgramIndex ?? 0) + 1) % 5;
    this.writeFullState({ ...state, profiles, activeTraining: training });
    return { ok: true as const, action: adj.action, changed, reversibleVia: 'set-next-day' };
  }

  async agentCompleteWorkout(input: CompleteWorkoutInput) {
    const state = this.readState();
    if (!state) return { ok: false as const, error: 'no household state' };
    const { profiles, results, unknownProfileIds, dayIndex } = applyCompleteWorkout(
      state.profiles as Array<Record<string, unknown>>,
      input,
      state.activeTraining.selectedProgramIndex ?? 0,
    );
    if (unknownProfileIds.length > 0) {
      return { ok: false as const, error: `profile not found: ${unknownProfileIds.join(', ')}` };
    }
    const training = { ...state.activeTraining };
    // Completing the day currently on screen moves the TV session to the
    // next day (like the TV feedback flow); a backfill for another day
    // leaves the current session untouched.
    if (training.selectedProgramIndex === dayIndex && dayIndex < 5) {
      training.selectedProgramIndex = (dayIndex + 1) % 5;
      training.exerciseIdx = 0;
      training.currentSet = 1;
      training.timerRunning = false;
    }
    this.writeFullState({ ...state, profiles, activeTraining: training });
    return {
      ok: true as const,
      dayIndex,
      dateISO: input.dateISO,
      completed: results.map((r) => ({
        profileId: r.profileId,
        alreadyCompleted: r.alreadyCompleted,
        programCursor: r.programCursor,
        entry: r.entry,
      })),
    };
  }

  async agentCommand(cmd: { action: AgentCommandAction; seconds?: number }) {
    const state = this.readState();
    if (!state) return { ok: false as const, error: 'no household state' };
    const { checkpoint, changed, exerciseName, atEnd } = applyCommand(state.activeTraining, cmd);
    const now = new Date().toISOString();
    const activeTraining = { ...checkpoint, updatedAt: now };
    this.writeCheckpoint(activeTraining);
    const updated = this.readState();
    if (updated) this.broadcastState(updated, 'state_updated');
    return {
      ok: true as const,
      action: cmd.action,
      changed,
      atEnd,
      exerciseIdx: activeTraining.exerciseIdx,
      exerciseName,
      currentSet: activeTraining.currentSet,
      timerPhase: activeTraining.timerPhase,
      timerRunning: activeTraining.timerRunning,
      restLeft: activeTraining.restLeft,
      selectedProgramIndex: activeTraining.selectedProgramIndex,
    };
  }

  private getExpectedPin(): string {
    const raw = (this.env as unknown as Record<string, string | undefined>).APP_PIN?.trim();
    return raw && /^\d{4,8}$/.test(raw) ? raw : '2554';
  }

  async verifyPin(pinInput: string): Promise<{
    ok: boolean;
    sessionToken?: string;
    expiresAt?: number;
    error?: string;
    retryAfterSeconds?: number;
  }> {
    const nowMs = Date.now();
    // Prune expired sessions lazily
    this.ctx.storage.sql.exec('DELETE FROM app_sessions WHERE expires_at <= ?', nowMs);

    const attempt = this.ctx.storage.sql
      .exec<{ fail_count: number; locked_until: number }>(
        'SELECT fail_count, locked_until FROM auth_attempts WHERE id = 1',
      )
      .toArray()[0];

    if (attempt && attempt.locked_until > nowMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((attempt.locked_until - nowMs) / 1000));
      return {
        ok: false,
        error: `Too many incorrect attempts. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      };
    }

    const cleaned = String(pinInput ?? '').trim();
    const expected = this.getExpectedPin();
    if (!cleaned || !constantTimeEqual(cleaned, expected)) {
      const nextFails = (attempt && attempt.locked_until <= nowMs ? attempt.fail_count : 0) + 1;
      const shouldLock = nextFails >= PIN_MAX_FAILS;
      const lockedUntil = shouldLock ? nowMs + PIN_LOCKOUT_MS : 0;
      const storedFails = shouldLock ? 0 : nextFails;
      this.ctx.storage.sql.exec(
        `INSERT INTO auth_attempts (id, fail_count, locked_until)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           fail_count = excluded.fail_count,
           locked_until = excluded.locked_until`,
        storedFails,
        lockedUntil,
      );
      return {
        ok: false,
        error: shouldLock
          ? 'Too many incorrect PIN attempts. Locked for 15 seconds.'
          : 'Incorrect PIN. Please try again.',
        retryAfterSeconds: shouldLock ? Math.ceil(PIN_LOCKOUT_MS / 1000) : undefined,
      };
    }

    // Valid PIN — clear failed attempt counter and create session
    this.ctx.storage.sql.exec(
      `INSERT INTO auth_attempts (id, fail_count, locked_until)
       VALUES (1, 0, 0)
       ON CONFLICT(id) DO UPDATE SET fail_count = 0, locked_until = 0`,
    );
    const sessionToken = generateSessionToken();
    const expiresAt = nowMs + PIN_SESSION_TTL_MS;
    this.ctx.storage.sql.exec(
      'INSERT INTO app_sessions (token, expires_at, created_at) VALUES (?, ?, ?)',
      sessionToken,
      expiresAt,
      new Date(nowMs).toISOString(),
    );
    return { ok: true, sessionToken, expiresAt };
  }

  async touchSession(token: string | null | undefined): Promise<{ valid: boolean; expiresAt?: number }> {
    if (!token || token.length < 16) return { valid: false };
    const nowMs = Date.now();
    this.ctx.storage.sql.exec('DELETE FROM app_sessions WHERE expires_at <= ?', nowMs);
    const row = this.ctx.storage.sql
      .exec<{ expires_at: number }>('SELECT expires_at FROM app_sessions WHERE token = ?', token)
      .toArray()[0];
    if (!row || row.expires_at <= nowMs) {
      return { valid: false };
    }
    const nextExpiresAt = nowMs + PIN_SESSION_TTL_MS;
    this.ctx.storage.sql.exec(
      'UPDATE app_sessions SET expires_at = ? WHERE token = ?',
      nextExpiresAt,
      token,
    );
    return { valid: true, expiresAt: nextExpiresAt };
  }

  async checkSession(token: string | null | undefined): Promise<boolean> {
    const res = await this.touchSession(token);
    return res.valid;
  }

  async revokeSession(token: string | null | undefined): Promise<void> {
    if (!token) return;
    this.ctx.storage.sql.exec('DELETE FROM app_sessions WHERE token = ?', token);
  }

  private readSpotifyAuthRow(): SpotifyAuthRow | null {
    return (
      this.ctx.storage.sql
        .exec<SpotifyAuthRow>('SELECT * FROM spotify_auth WHERE id = 1')
        .toArray()[0] ?? null
    );
  }

  private resolveSpotifyClientId(override?: string): string {
    const trimmedOverride = override?.trim();
    if (trimmedOverride) return trimmedOverride;
    const row = this.readSpotifyAuthRow();
    if (row?.client_id?.trim()) return row.client_id.trim();
    const envClient = (this.env as unknown as Record<string, string | undefined>).SPOTIFY_CLIENT_ID;
    return envClient?.trim() || '';
  }

  private upsertSpotifyAuthRow(next: Partial<SpotifyAuthRow>): void {
    const existing = this.readSpotifyAuthRow();
    const now = new Date().toISOString();
    const merged: SpotifyAuthRow = {
      client_id: next.client_id !== undefined ? next.client_id : existing?.client_id ?? null,
      access_token: next.access_token !== undefined ? next.access_token : existing?.access_token ?? null,
      refresh_token: next.refresh_token !== undefined ? next.refresh_token : existing?.refresh_token ?? null,
      expires_at: next.expires_at !== undefined ? next.expires_at : existing?.expires_at ?? null,
      granted_scope: next.granted_scope !== undefined ? next.granted_scope : existing?.granted_scope ?? null,
      account_id: next.account_id !== undefined ? next.account_id : existing?.account_id ?? null,
      display_name: next.display_name !== undefined ? next.display_name : existing?.display_name ?? null,
      updated_at: now,
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO spotify_auth (
        id, client_id, access_token, refresh_token, expires_at,
        granted_scope, account_id, display_name, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        client_id = excluded.client_id,
        access_token = excluded.access_token,
        refresh_token = excluded.refresh_token,
        expires_at = excluded.expires_at,
        granted_scope = excluded.granted_scope,
        account_id = excluded.account_id,
        display_name = excluded.display_name,
        updated_at = excluded.updated_at`,
      merged.client_id,
      merged.access_token,
      merged.refresh_token,
      merged.expires_at,
      merged.granted_scope,
      merged.account_id,
      merged.display_name,
      merged.updated_at,
    );
  }

  private syncSpotifyMetadataToCloud(meta: SpotifyPublicAccount | undefined): void {
    const mediaRow = this.ctx.storage.sql
      .exec<{ config_json: string }>('SELECT config_json FROM media_connections WHERE id = 1')
      .toArray()[0];
    const currentConfig = mediaRow
      ? (JSON.parse(mediaRow.config_json) as Record<string, unknown>)
      : { customMusicEmbeds: {}, savedLibrary: [] };
    const nextConfig = sanitizeMediaConfigForCloud({
      ...currentConfig,
      spotify: meta,
    });
    const now = new Date().toISOString();
    this.ctx.storage.sql.exec(
      `INSERT INTO media_connections (id, config_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`,
      JSON.stringify(nextConfig),
      now,
    );
    this.bumpMetaUpdatedAt(now);
    const updatedState = this.readState();
    if (updatedState) {
      this.broadcastState(updatedState, 'state_updated');
    }
  }

  async getSpotifyStatus(): Promise<SpotifyBackendStatus> {
    const row = this.readSpotifyAuthRow();
    const clientId = this.resolveSpotifyClientId();
    const scope = row?.granted_scope ?? undefined;
    return {
      hasClientId: Boolean(clientId),
      linked: Boolean(row?.access_token || row?.refresh_token),
      hasRefreshToken: Boolean(row?.refresh_token),
      hasStreamingScope: Boolean(scope?.split(/\s+/).includes('streaming')),
      expiresAt: row?.expires_at ?? null,
      grantedScope: scope,
      accountId: row?.account_id ?? undefined,
      displayName: row?.display_name ?? undefined,
    };
  }

  async saveSpotifyClientId(clientId: string): Promise<SpotifyBackendStatus> {
    const cleanId = clientId.trim();
    if (cleanId) {
      const existing = this.readSpotifyAuthRow();
      const switchedApp = Boolean(existing?.client_id && existing.client_id !== cleanId);
      if (switchedApp) {
        this.upsertSpotifyAuthRow({
          client_id: cleanId,
          access_token: null,
          refresh_token: null,
          expires_at: null,
          granted_scope: null,
          account_id: null,
          display_name: null,
        });
      } else {
        this.upsertSpotifyAuthRow({ client_id: cleanId });
      }
    }
    return this.getSpotifyStatus();
  }

  async buildSpotifyAuthorizeUrl(params: {
    clientId?: string;
    redirectUri: string;
    codeChallenge: string;
    state: string;
    scopes: string;
  }): Promise<{ ok: boolean; authorizeUrl?: string; error?: string }> {
    if (params.clientId?.trim()) {
      await this.saveSpotifyClientId(params.clientId);
    }
    const resolvedId = this.resolveSpotifyClientId(params.clientId);
    if (!resolvedId) {
      return {
        ok: false,
        error: 'Enter your Spotify App Client ID once to save it for the whole household.',
      };
    }
    const qs = new URLSearchParams({
      client_id: resolvedId,
      response_type: 'code',
      redirect_uri: params.redirectUri,
      state: params.state,
      code_challenge_method: 'S256',
      code_challenge: params.codeChallenge,
      scope: params.scopes,
    });
    return {
      ok: true,
      authorizeUrl: `https://accounts.spotify.com/authorize?${qs.toString()}`,
    };
  }

  async exchangeSpotifyCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId?: string;
  }): Promise<{
    ok: boolean;
    status?: number;
    error?: string;
    accessToken?: string;
    expiresAt?: number;
    grantedScope?: string;
    account?: SpotifyPublicAccount;
    backendStatus?: SpotifyBackendStatus;
  }> {
    const resolvedId = this.resolveSpotifyClientId(params.clientId);
    if (!resolvedId) {
      return { ok: false, status: 400, error: 'Missing Spotify Client ID on backend.' };
    }

    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: resolvedId,
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: params.redirectUri,
        code_verifier: params.codeVerifier,
      }),
    });

    if (!tokenRes.ok) {
      let msg = 'Check your Redirect URI in Spotify Dashboard.';
      try {
        const errJson = (await tokenRes.json()) as { error_description?: string; message?: string };
        msg = errJson.error_description || errJson.message || msg;
      } catch {
        // ignore parse failure
      }
      return {
        ok: false,
        status: tokenRes.status,
        error: `Spotify authorization failed (${tokenRes.status}): ${msg}`,
      };
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope?: string;
    };
    const expiresAt = Date.now() + tokenData.expires_in * 1000;

    let accountId = 'spotify-user';
    let displayName = 'Spotify Member';
    let playlists: SpotifyPlaylistPayload[] = [];

    try {
      const meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (meRes.ok) {
        const me = (await meRes.json()) as {
          account_id?: string;
          id?: string;
          display_name?: string | null;
        };
        accountId = me.account_id || me.id || accountId;
        displayName = me.display_name || accountId || displayName;
      }
      const plRes = await fetch('https://api.spotify.com/v1/me/playlists?limit=8', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (plRes.ok) {
        const plData = (await plRes.json()) as {
          items?: Array<{
            id: string;
            name: string;
            uri: string;
            items?: { total?: number };
            tracks?: { total?: number };
            images?: Array<{ url: string }>;
          }>;
        };
        playlists = (plData.items ?? []).map((pl) => ({
          id: `sp-${pl.id}`,
          app: 'spotify',
          title: pl.name,
          sub: `Spotify · ${pl.items?.total ?? pl.tracks?.total ?? 0} tracks`,
          embedUrl: `https://open.spotify.com/embed/playlist/${pl.id}?utm_source=generator&theme=0`,
          uri: pl.uri,
          thumb: pl.images?.[0]?.url || '/images/juice-2.jpg',
        }));
      }
    } catch {
      // Keep valid OAuth tokens even if initial profile lookup is transient
    }

    this.upsertSpotifyAuthRow({
      client_id: resolvedId,
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token ?? null,
      expires_at: expiresAt,
      granted_scope: tokenData.scope ?? null,
      account_id: accountId,
      display_name: displayName,
    });

    const publicAccount: SpotifyPublicAccount = {
      accountId,
      displayName,
      playlists,
      playlistsCachedAt: Date.now(),
      quotaExceeded: false,
      grantedScope: tokenData.scope,
    };
    this.syncSpotifyMetadataToCloud(publicAccount);

    return {
      ok: true,
      accessToken: tokenData.access_token,
      expiresAt,
      grantedScope: tokenData.scope,
      account: publicAccount,
      backendStatus: await this.getSpotifyStatus(),
    };
  }

  async getSpotifySdkToken(): Promise<{
    ok: boolean;
    status?: number;
    code?: string;
    error?: string;
    accessToken?: string;
    expiresAt?: number;
    grantedScope?: string;
    accountId?: string;
    displayName?: string;
  }> {
    const row = this.readSpotifyAuthRow();
    const clientId = this.resolveSpotifyClientId();
    if (!row || (!row.access_token && !row.refresh_token)) {
      return {
        ok: false,
        status: 401,
        code: 'reauth_required',
        error: 'Spotify session not linked in cloud yet.',
      };
    }

    const validNow =
      Boolean(row.access_token) &&
      typeof row.expires_at === 'number' &&
      Date.now() < row.expires_at - 90_000;

    if (validNow && row.access_token) {
      return {
        ok: true,
        accessToken: row.access_token,
        expiresAt: row.expires_at ?? Date.now() + 300_000,
        grantedScope: row.granted_scope ?? undefined,
        accountId: row.account_id ?? undefined,
        displayName: row.display_name ?? undefined,
      };
    }

    if (!row.refresh_token || !clientId) {
      this.upsertSpotifyAuthRow({
        access_token: null,
        expires_at: null,
      });
      return {
        ok: false,
        status: 401,
        code: 'reauth_required',
        error: 'Spotify refresh token unavailable. Please sign in once.',
      };
    }

    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: row.refresh_token,
      }),
    });

    if (!res.ok) {
      this.upsertSpotifyAuthRow({
        access_token: null,
        refresh_token: null,
        expires_at: null,
        granted_scope: null,
      });
      return {
        ok: false,
        status: res.status,
        code: 'reauth_required',
        error: 'Spotify session expired. Please sign in to Spotify again.',
      };
    }

    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope?: string;
    };
    const nextExpiresAt = Date.now() + data.expires_in * 1000;
    const nextScope = data.scope ?? row.granted_scope ?? undefined;

    this.upsertSpotifyAuthRow({
      access_token: data.access_token,
      refresh_token: data.refresh_token ?? row.refresh_token,
      expires_at: nextExpiresAt,
      granted_scope: nextScope ?? null,
    });

    return {
      ok: true,
      accessToken: data.access_token,
      expiresAt: nextExpiresAt,
      grantedScope: nextScope,
      accountId: row.account_id ?? undefined,
      displayName: row.display_name ?? undefined,
    };
  }

  async disconnectSpotify(clearClientId = false): Promise<{
    ok: true;
    backendStatus: SpotifyBackendStatus;
  }> {
    this.upsertSpotifyAuthRow({
      ...(clearClientId ? { client_id: null } : {}),
      access_token: null,
      refresh_token: null,
      expires_at: null,
      granted_scope: null,
      account_id: null,
      display_name: null,
    });
    this.syncSpotifyMetadataToCloud(undefined);
    return {
      ok: true,
      backendStatus: await this.getSpotifyStatus(),
    };
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      const current = this.readState();
      if (current) {
        server.send(JSON.stringify({ type: 'state', data: current }));
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('Method not allowed', { status: 405 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    try {
      const parsed = JSON.parse(message) as { type?: string; data?: unknown };
      if (parsed.type === 'checkpoint' && parsed.data) {
        this.writeCheckpoint(parsed.data as ActiveTrainingCheckpoint);
      } else if (parsed.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
      }
    } catch {
      // ignore invalid frames
    }
  }
}

const SESSION_COOKIE_NAME = 'mygym_session';

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function extractSessionToken(request: Request, url: URL): string | null {
  const headerToken = request.headers.get('X-MyGym-Session')?.trim();
  if (headerToken) return headerToken;
  const queryToken = url.searchParams.get('session')?.trim();
  if (queryToken) return queryToken;
  return parseCookieValue(request.headers.get('Cookie'), SESSION_COOKIE_NAME);
}

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-MyGym-Session, Authorization',
    ...(origin ? { 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' } : {}),
  };
}

function buildSessionCookieHeader(token: string, request: Request, clear = false): string {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  if (clear) {
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  }
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${PIN_SESSION_TTL_SECONDS}${secure}`;
}

function withCors(res: Response, request?: Request): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(buildCorsHeaders(request))) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const householdId = url.searchParams.get('household') || 'default-home';

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
    }

    if (url.pathname === '/api/health') {
      console.log(
        JSON.stringify({
          message: 'health check',
          method: request.method,
          path: url.pathname,
          timestamp: new Date().toISOString(),
        }),
      );
      return withCors(
        Response.json({
          ok: true,
          app: 'mygym-tv',
          runtime: 'cloudflare-workers-durable-objects',
          timestamp: new Date().toISOString(),
        }),
        request,
      );
    }

    const stub = env.GYM_HOUSEHOLD_DO.getByName(householdId);
    const sessionToken = extractSessionToken(request, url);

    if (url.pathname === '/api/auth/status' && request.method === 'GET') {
      const check = await stub.touchSession(sessionToken);
      const res = withCors(
        Response.json({
          authenticated: check.valid,
          pinRequired: true,
          expiresAt: check.expiresAt,
        }),
        request,
      );
      if (check.valid && sessionToken) {
        res.headers.append('Set-Cookie', buildSessionCookieHeader(sessionToken, request, false));
      } else if (sessionToken) {
        res.headers.append('Set-Cookie', buildSessionCookieHeader('', request, true));
      }
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/auth/touch' && request.method === 'POST') {
      const check = await stub.touchSession(sessionToken);
      if (!check.valid || !sessionToken) {
        const res = withCors(
          Response.json({ ok: false, error: 'Session expired', code: 'PIN_REQUIRED' }, { status: 401 }),
          request,
        );
        res.headers.append('Set-Cookie', buildSessionCookieHeader('', request, true));
        res.headers.set('Cache-Control', 'no-store');
        return res;
      }
      const res = withCors(
        Response.json({ ok: true, expiresAt: check.expiresAt }),
        request,
      );
      res.headers.append('Set-Cookie', buildSessionCookieHeader(sessionToken, request, false));
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/auth/pin' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { pin?: string };
      const result = await stub.verifyPin(body.pin ?? '');
      if (!result.ok || !result.sessionToken) {
        const res = withCors(
          Response.json(
            {
              ok: false,
              error: result.error ?? 'Incorrect PIN.',
              retryAfterSeconds: result.retryAfterSeconds,
            },
            { status: result.retryAfterSeconds ? 429 : 401 },
          ),
          request,
        );
        res.headers.set('Cache-Control', 'no-store');
        return res;
      }

      const res = withCors(
        Response.json({
          ok: true,
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
        }),
        request,
      );
      res.headers.append('Set-Cookie', buildSessionCookieHeader(result.sessionToken, request, false));
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      await stub.revokeSession(sessionToken);
      const res = withCors(Response.json({ ok: true }), request);
      res.headers.append('Set-Cookie', buildSessionCookieHeader('', request, true));
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    // All household data, live WebSocket sync, and Spotify routes require an unlocked TV PIN session
    const protectedRoute =
      url.pathname === '/api/ws' ||
      url.pathname === '/api/state' ||
      url.pathname === '/api/checkpoint' ||
      url.pathname === '/api/exercise-log' ||
      url.pathname.startsWith('/api/spotify/');

    if (protectedRoute) {
      const authenticated = await stub.checkSession(sessionToken);
      if (!authenticated) {
        if (url.pathname === '/api/ws') {
          return withCors(
            Response.json({ error: 'PIN authentication required' }, { status: 401 }),
            request,
          );
        }
        const res = withCors(
          Response.json({ error: 'PIN authentication required', code: 'PIN_REQUIRED' }, { status: 401 }),
          request,
        );
        res.headers.set('Cache-Control', 'no-store');
        return res;
      }
    }

    // Token-protected agent API for Muse (summary/coach/weigh-in/log/adjust).
    if (url.pathname.startsWith('/api/agent/')) {
      const expected = env.AGENT_TOKEN?.trim();
      if (!expected) {
        return withCors(Response.json({ error: 'agent api not configured' }, { status: 503 }), request);
      }
      const auth = request.headers.get('Authorization') ?? '';
      const presented = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
      if (!presented || !timingSafeEqual(presented, expected)) {
        const res = withCors(Response.json({ error: 'unauthorized' }, { status: 401 }), request);
        res.headers.set('Cache-Control', 'no-store');
        return res;
      }
      const json = (body: unknown, status = 200) => {
        const res = withCors(Response.json(body, { status }), request);
        res.headers.set('Cache-Control', 'no-store');
        return res;
      };
      const readBody = async () => request.json().catch(() => null);
      if (url.pathname === '/api/agent/summary' && request.method === 'GET') {
        return json(buildAgentSummaryV2(await stub.getHouseholdState()));
      }
      if (url.pathname === '/api/agent/coach' && request.method === 'GET') {
        return json(buildCoach(await stub.getHouseholdState()));
      }
      if (url.pathname === '/api/agent/weigh-in' && request.method === 'POST') {
        const v = validateWeighIn(await readBody());
        if (!v.ok) return json({ error: v.error }, 400);
        const r = await stub.agentWeighIn(v.value);
        return json(r, r.ok ? 200 : 404);
      }
      if (url.pathname === '/api/agent/log-exercise' && request.method === 'POST') {
        const v = validateExerciseLog(await readBody());
        if (!v.ok) return json({ error: v.error }, 400);
        const r = await stub.logExerciseProgress(v.value as ExerciseCompletionLogPayload);
        return json({ ...r, log: v.value });
      }
      if (url.pathname === '/api/agent/adjust' && request.method === 'POST') {
        const v = validateAdjust(await readBody());
        if (!v.ok) return json({ error: v.error }, 400);
        const r = await stub.agentAdjust(v.value);
        return json(r, r.ok ? 200 : 404);
      }
      if (url.pathname === '/api/agent/complete-workout' && request.method === 'POST') {
        const v = validateCompleteWorkout(await readBody());
        if (!v.ok) return json({ error: v.error }, 400);
        const r = await stub.agentCompleteWorkout(v.value);
        return json(r, r.ok ? 200 : 404);
      }
      if (url.pathname === '/api/agent/command' && request.method === 'POST') {
        const v = validateCommand(await readBody());
        if (!v.ok) return json({ error: v.error }, 400);
        const r = await stub.agentCommand(v.value);
        return json(r, r.ok ? 200 : 404);
      }
      return json({ error: 'Not found', path: url.pathname }, 404);
    }

    if (url.pathname === '/api/ws') {
      return stub.fetch(request);
    }

    if (url.pathname === '/api/state') {
      if (request.method === 'GET') {
        const state = await stub.getHouseholdState();
        return withCors(Response.json({ exists: state !== null, state }), request);
      }
      if (request.method === 'PUT' || request.method === 'POST') {
        const body = (await request.json()) as HouseholdCloudPayload;
        const saved = await stub.saveHouseholdState(body);
        return withCors(Response.json({ ok: true, state: saved }), request);
      }
      return withCors(Response.json({ error: 'Method not allowed' }, { status: 405 }), request);
    }

    if (url.pathname === '/api/checkpoint' && (request.method === 'POST' || request.method === 'PUT')) {
      const body = (await request.json()) as ActiveTrainingCheckpoint;
      const result = await stub.saveCheckpoint(body);
      return withCors(Response.json(result), request);
    }

    if (url.pathname === '/api/exercise-log' && (request.method === 'POST' || request.method === 'PUT')) {
      const body = (await request.json()) as ExerciseCompletionLogPayload & { clientNonce?: string };
      const { clientNonce, ...log } = body;
      const result = await stub.logExerciseProgress(
        log,
        typeof clientNonce === 'string' && clientNonce.length > 0 ? clientNonce : undefined,
      );
      return withCors(Response.json(result), request);
    }

    if (url.pathname === '/api/spotify/status' && request.method === 'GET') {
      const status = await stub.getSpotifyStatus();
      const res = withCors(Response.json(status), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/spotify/client' && request.method === 'POST') {
      const body = (await request.json()) as { clientId?: string };
      const status = await stub.saveSpotifyClientId(body.clientId ?? '');
      const res = withCors(Response.json({ ok: true, backendStatus: status }), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/spotify/authorize-url' && request.method === 'POST') {
      const body = (await request.json()) as {
        clientId?: string;
        redirectUri: string;
        codeChallenge: string;
        state: string;
        scopes: string;
      };
      const result = await stub.buildSpotifyAuthorizeUrl(body);
      const res = withCors(Response.json(result, { status: result.ok ? 200 : 400 }), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/spotify/exchange' && request.method === 'POST') {
      const body = (await request.json()) as {
        code: string;
        codeVerifier: string;
        redirectUri: string;
        clientId?: string;
      };
      const result = await stub.exchangeSpotifyCode(body);
      const res = withCors(Response.json(result, { status: result.ok ? 200 : result.status || 400 }), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/spotify/sdk-token' && request.method === 'POST') {
      const result = await stub.getSpotifySdkToken();
      const res = withCors(Response.json(result, { status: result.ok ? 200 : result.status || 401 }), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname === '/api/spotify/disconnect' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { clearClientId?: boolean };
      const result = await stub.disconnectSpotify(Boolean(body.clearClientId));
      const res = withCors(Response.json(result), request);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }

    if (url.pathname.startsWith('/api/')) {
      return withCors(
        Response.json(
          { error: 'Not found', path: url.pathname },
          { status: 404 },
        ),
        request,
      );
    }

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
