import type {
  ExerciseCompletionLog,
  GuideMode,
  MediaAppKey,
  SessionMode,
  TimerPhase,
  UserProfile,
} from '../types/gym';

export interface ActiveTrainingCheckpoint {
  sessionChosen: boolean;
  selectedProgramIndex: number;
  exerciseIdx: number;
  currentSet: number;
  inWarmup?: boolean;
  warmupLeft?: number;
  completedWarmupDays?: string[];
  guideMode: GuideMode;
  timerPhase: TimerPhase;
  demoLeft: number;
  workElapsed: number;
  restLeft: number;
  restDuration: number;
  timerRunning: boolean;
  stageFullscreen: boolean;
  updatedAt: string;
}

export interface SavedMediaPlaylist {
  id: string;
  app: 'spotify';
  title: string;
  sub: string;
  embedUrl: string;
  uri?: string;
  thumb: string;
}

export interface SpotifyAccountState {
  accountId?: string;
  displayName?: string;
  playlists?: SavedMediaPlaylist[];
  playlistsCachedAt?: number;
  quotaExceeded?: boolean;
  grantedScope?: string;
}

export interface MediaConfigState {
  customMusicEmbeds: Partial<Record<'spotify', { url: string; label: string }>>;
  savedLibrary: SavedMediaPlaylist[];
  spotify?: SpotifyAccountState;
}

export function sanitizeMediaConfig(config?: MediaConfigState): MediaConfigState {
  const sp = config?.spotify as (SpotifyAccountState & Record<string, unknown>) | undefined;
  return {
    customMusicEmbeds: config?.customMusicEmbeds ?? {},
    savedLibrary: config?.savedLibrary ?? [],
    spotify: sp
      ? {
          accountId: sp.accountId,
          displayName: sp.displayName,
          playlists: sp.playlists,
          playlistsCachedAt: sp.playlistsCachedAt,
          quotaExceeded: sp.quotaExceeded,
          grantedScope: sp.grantedScope,
        }
      : undefined,
  };
}

export interface HouseholdCloudState {
  profiles: UserProfile[];
  activeProfileId: string;
  sessionMode: SessionMode;
  activeMediaApp: MediaAppKey;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  oledShiftEnabled: boolean;
  activeTraining: ActiveTrainingCheckpoint;
  mediaConfig: MediaConfigState;
  exerciseLogs: ExerciseCompletionLog[];
  clientNonce?: string;
  updatedAt: string;
}

export const TAB_CLIENT_NONCE =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

export const PIN_IDLE_TIMEOUT_MS = 1000 * 60 * 60; // 1 hour of inactivity

const LEGACY_PIN_SESSION_KEY = 'mygym_pin_session_v1';
const PIN_SESSION_CACHE_KEY = 'mygym_pin_session_cache_v1';

interface CachedPinSession {
  token: string;
  expiresAt: number;
}

function readCachedPinSession(): CachedPinSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PIN_SESSION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedPinSession>;
      if (
        typeof parsed.token === 'string' &&
        parsed.token.length >= 16 &&
        typeof parsed.expiresAt === 'number'
      ) {
        if (parsed.expiresAt > Date.now()) {
          return { token: parsed.token, expiresAt: parsed.expiresAt };
        }
        window.localStorage.removeItem(PIN_SESSION_CACHE_KEY);
        return null;
      }
    }
    // Migrate cleanly from legacy sessionStorage key if present
    const legacy = window.sessionStorage.getItem(LEGACY_PIN_SESSION_KEY)?.trim();
    if (legacy && legacy.length >= 16) {
      const migrated: CachedPinSession = {
        token: legacy,
        expiresAt: Date.now() + PIN_IDLE_TIMEOUT_MS,
      };
      window.localStorage.setItem(PIN_SESSION_CACHE_KEY, JSON.stringify(migrated));
      window.sessionStorage.removeItem(LEGACY_PIN_SESSION_KEY);
      return migrated;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function getPinSessionToken(): string | null {
  return readCachedPinSession()?.token ?? null;
}

export function getPinSessionExpiresAt(): number | null {
  return readCachedPinSession()?.expiresAt ?? null;
}

export function setPinSessionToken(token: string, expiresAt?: number): void {
  if (typeof window === 'undefined' || !token) return;
  try {
    const entry: CachedPinSession = {
      token,
      expiresAt:
        typeof expiresAt === 'number' && expiresAt > Date.now()
          ? expiresAt
          : Date.now() + PIN_IDLE_TIMEOUT_MS,
    };
    window.localStorage.setItem(PIN_SESSION_CACHE_KEY, JSON.stringify(entry));
    window.sessionStorage.removeItem(LEGACY_PIN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function extendLocalPinSessionExpiry(expiresAt?: number): void {
  const existing = readCachedPinSession();
  if (!existing) return;
  setPinSessionToken(existing.token, expiresAt ?? Date.now() + PIN_IDLE_TIMEOUT_MS);
}

export function clearPinSessionToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PIN_SESSION_CACHE_KEY);
    window.sessionStorage.removeItem(LEGACY_PIN_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function getSessionHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getPinSessionToken();
  return token ? { ...extra, 'X-MyGym-Session': token } : { ...extra };
}

export async function fetchPinAuthStatus(
  householdId = 'default-home',
): Promise<{
  authenticated: boolean;
  pinRequired: boolean;
  expiresAt?: number;
  offline?: boolean;
}> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/auth/status?household=${encodeURIComponent(householdId)}`,
      {
        headers: getSessionHeaders(),
        credentials: 'include',
        cache: 'no-store',
      },
    );
    if (!res.ok) {
      clearPinSessionToken();
      return { authenticated: false, pinRequired: true };
    }
    const data = (await res.json()) as {
      authenticated?: boolean;
      pinRequired?: boolean;
      expiresAt?: number;
    };
    if (data.authenticated) {
      extendLocalPinSessionExpiry(data.expiresAt);
    } else {
      clearPinSessionToken();
    }
    return {
      authenticated: Boolean(data.authenticated),
      pinRequired: data.pinRequired !== false,
      expiresAt: data.expiresAt,
    };
  } catch {
    return { authenticated: false, pinRequired: true, offline: true };
  }
}

export async function touchAppPinSession(
  householdId = 'default-home',
): Promise<{ ok: boolean; expiresAt?: number }> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/auth/touch?household=${encodeURIComponent(householdId)}`,
      {
        method: 'POST',
        headers: getSessionHeaders(),
        credentials: 'include',
        cache: 'no-store',
      },
    );
    if (!res.ok) {
      if (res.status === 401) {
        clearPinSessionToken();
      }
      return { ok: false };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; expiresAt?: number };
    if (data.ok) {
      extendLocalPinSessionExpiry(data.expiresAt);
      return { ok: true, expiresAt: data.expiresAt };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function verifyAppPin(
  pin: string,
  householdId = 'default-home',
): Promise<{
  ok: boolean;
  sessionToken?: string;
  expiresAt?: number;
  error?: string;
  retryAfterSeconds?: number;
}> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/auth/pin?household=${encodeURIComponent(householdId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ pin }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sessionToken?: string;
      expiresAt?: number;
      error?: string;
      retryAfterSeconds?: number;
    };
    if (!res.ok || !data.ok || !data.sessionToken) {
      return {
        ok: false,
        error: data.error || 'Incorrect PIN. Please try again.',
        retryAfterSeconds: data.retryAfterSeconds,
      };
    }
    setPinSessionToken(data.sessionToken, data.expiresAt);
    return { ok: true, sessionToken: data.sessionToken, expiresAt: data.expiresAt };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach server to verify PIN.',
    };
  }
}

export async function logoutAppPin(householdId = 'default-home'): Promise<void> {
  const token = getPinSessionToken();
  clearPinSessionToken();
  try {
    const base = getApiBaseUrl();
    await fetch(`${base}/api/auth/logout?household=${encodeURIComponent(householdId)}`, {
      method: 'POST',
      headers: token ? { 'X-MyGym-Session': token } : undefined,
      credentials: 'include',
    });
  } catch {
    // ignore network error on lock
  }
}

export function getApiBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE
      ? String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE).replace(/\/+$/, '')
      : '';
  if (envBase) return envBase;
  if (typeof window !== 'undefined') {
    try {
      const override = window.localStorage.getItem('mygym_tv_api_base')?.trim();
      if (override) return override.replace(/\/+$/, '');
    } catch {
      // ignore
    }
  }
  return '';
}

export function getWebSocketUrl(householdId: string): string | null {
  const base = getApiBaseUrl();
  const token = getPinSessionToken();
  const sessionSuffix = token ? `&session=${encodeURIComponent(token)}` : '';
  if (base) {
    const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsBase}/api/ws?household=${encodeURIComponent(householdId)}${sessionSuffix}`;
  }
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/ws?household=${encodeURIComponent(householdId)}${sessionSuffix}`;
  }
  return null;
}

export async function fetchCloudHouseholdState(
  householdId: string,
): Promise<HouseholdCloudState | null> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/state?household=${encodeURIComponent(householdId)}`,
      {
        headers: getSessionHeaders(),
        credentials: 'include',
        cache: 'no-store',
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { exists: boolean; state: HouseholdCloudState | null };
    return data.exists ? data.state : null;
  } catch {
    return null;
  }
}

export async function pushCloudHouseholdState(
  householdId: string,
  state: HouseholdCloudState,
  onSaved?: (updatedAt: string) => void,
): Promise<boolean> {
  try {
    const base = getApiBaseUrl();
    const sanitizedState: HouseholdCloudState = {
      ...state,
      clientNonce: state.clientNonce ?? TAB_CLIENT_NONCE,
      mediaConfig: sanitizeMediaConfig(state.mediaConfig),
    };
    const res = await fetch(
      `${base}/api/state?household=${encodeURIComponent(householdId)}`,
      {
        method: 'PUT',
        headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify(sanitizedState),
      },
    );
    if (!res.ok) return false;
    if (onSaved) {
      const data = (await res.json().catch(() => null)) as { state?: { updatedAt?: string } } | null;
      if (data?.state?.updatedAt) {
        onSaved(data.state.updatedAt);
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function pushTrainingCheckpoint(
  householdId: string,
  checkpoint: ActiveTrainingCheckpoint,
  keepalive = false,
): void {
  try {
    const base = getApiBaseUrl();
    void fetch(`${base}/api/checkpoint?household=${encodeURIComponent(householdId)}`, {
      method: 'POST',
      headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(checkpoint),
      keepalive,
    });
  } catch {
    // ignore offline checkpoint error
  }
}

export async function pushExerciseCompletionLog(
  householdId: string,
  log: ExerciseCompletionLog,
): Promise<boolean> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(`${base}/api/exercise-log?household=${encodeURIComponent(householdId)}`, {
      method: 'POST',
      headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ ...log, clientNonce: TAB_CLIENT_NONCE }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
