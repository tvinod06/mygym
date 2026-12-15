import type { GuideMode, MediaAppKey, SessionMode, TimerPhase, UserProfile } from '../types/gym';

export interface ActiveTrainingCheckpoint {
  sessionChosen: boolean;
  selectedProgramIndex: number;
  exerciseIdx: number;
  currentSet: number;
  guideMode: GuideMode;
  timerPhase: TimerPhase;
  demoLeft: number;
  workLeft: number;
  restLeft: number;
  workDuration: number;
  restDuration: number;
  timerRunning: boolean;
  stageFullscreen: boolean;
  updatedAt: string;
}

export interface SavedMediaPlaylist {
  id: string;
  app: 'ytmusic' | 'spotify';
  title: string;
  sub: string;
  embedUrl: string;
  uri?: string;
  thumb: string;
}

export interface SpotifyAccountState {
  clientId?: string;
  accountId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  displayName?: string;
  playlists?: SavedMediaPlaylist[];
  playlistsCachedAt?: number;
  quotaExceeded?: boolean;
}

export interface MediaConfigState {
  customMusicEmbeds: Partial<Record<'ytmusic' | 'spotify', { url: string; label: string }>>;
  savedLibrary: SavedMediaPlaylist[];
  spotify?: SpotifyAccountState;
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
  updatedAt: string;
}

export async function fetchCloudHouseholdState(
  householdId: string,
): Promise<HouseholdCloudState | null> {
  try {
    const res = await fetch(
      `/api/state?household=${encodeURIComponent(householdId)}`,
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
    const res = await fetch(
      `/api/state?household=${encodeURIComponent(householdId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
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
    void fetch(`/api/checkpoint?household=${encodeURIComponent(householdId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(checkpoint),
      keepalive,
    });
  } catch {
    // ignore offline checkpoint error
  }
}
