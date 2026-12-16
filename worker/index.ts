import { DurableObject } from 'cloudflare:workers';

export interface ActiveTrainingCheckpoint {
  sessionChosen: boolean;
  selectedProgramIndex: number;
  exerciseIdx: number;
  currentSet: number;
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
  updatedAt: string;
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
    this.broadcastState(saved);
    return saved;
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

  async logExerciseProgress(
    log: ExerciseCompletionLogPayload,
  ): Promise<{ ok: true; completedAt: string }> {
    this.upsertExerciseLog(log);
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

  private broadcastState(state: HouseholdCloudPayload): void {
    const msg = JSON.stringify({ type: 'state', data: state });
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

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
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
      return new Response(null, { status: 204, headers: CORS_HEADERS });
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
      );
    }

    if (url.pathname === '/api/ws') {
      const stub = env.GYM_HOUSEHOLD_DO.getByName(householdId);
      return stub.fetch(request);
    }

    if (url.pathname === '/api/state') {
      const stub = env.GYM_HOUSEHOLD_DO.getByName(householdId);
      if (request.method === 'GET') {
        const state = await stub.getHouseholdState();
        return withCors(Response.json({ exists: state !== null, state }));
      }
      if (request.method === 'PUT' || request.method === 'POST') {
        const body = (await request.json()) as HouseholdCloudPayload;
        const saved = await stub.saveHouseholdState(body);
        return withCors(Response.json({ ok: true, state: saved }));
      }
      return withCors(Response.json({ error: 'Method not allowed' }, { status: 405 }));
    }

    if (url.pathname === '/api/checkpoint' && (request.method === 'POST' || request.method === 'PUT')) {
      const stub = env.GYM_HOUSEHOLD_DO.getByName(householdId);
      const body = (await request.json()) as ActiveTrainingCheckpoint;
      const result = await stub.saveCheckpoint(body);
      return withCors(Response.json(result));
    }

    if (url.pathname === '/api/exercise-log' && (request.method === 'POST' || request.method === 'PUT')) {
      const stub = env.GYM_HOUSEHOLD_DO.getByName(householdId);
      const body = (await request.json()) as ExerciseCompletionLogPayload;
      const result = await stub.logExerciseProgress(body);
      return withCors(Response.json(result));
    }

    if (url.pathname.startsWith('/api/')) {
      return withCors(
        Response.json(
          { error: 'Not found', path: url.pathname },
          { status: 404 },
        ),
      );
    }

    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
