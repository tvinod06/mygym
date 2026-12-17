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
  updatedAt: string;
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
  if (base) {
    const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsBase}/api/ws?household=${encodeURIComponent(householdId)}`;
  }
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/ws?household=${encodeURIComponent(householdId)}`;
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
      { cache: 'no-store' },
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
): Promise<boolean> {
  try {
    const base = getApiBaseUrl();
    const sanitizedState: HouseholdCloudState = {
      ...state,
      mediaConfig: sanitizeMediaConfig(state.mediaConfig),
    };
    const res = await fetch(
      `${base}/api/state?household=${encodeURIComponent(householdId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedState),
      },
    );
    return res.ok;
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
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(log),
    });
    return res.ok;
  } catch {
    return false;
  }
}
