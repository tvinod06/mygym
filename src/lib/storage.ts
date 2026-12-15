import { DEFAULT_PROFILES } from '../data/program';
import type { MediaAppKey, SessionMode, UserProfile } from '../types/gym';

const STORAGE_KEY = 'mygym_tv_state_v3';

export interface PersistedState {
  profiles: UserProfile[];
  activeProfileId: string;
  sessionMode: SessionMode;
  activeMediaApp: MediaAppKey;
  customMusicEmbeds: Partial<Record<'ytmusic' | 'spotify', { url: string; label: string }>>;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  oledShiftEnabled: boolean;
}

export function loadPersistedState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.profiles) && parsed.profiles.length >= 2) {
        return {
          profiles: parsed.profiles,
          activeProfileId: parsed.activeProfileId ?? parsed.profiles[0].id,
          sessionMode: parsed.sessionMode === 'solo' ? 'solo' : 'together',
          activeMediaApp: parsed.activeMediaApp ?? 'ytmusic',
          customMusicEmbeds: parsed.customMusicEmbeds ?? {},
          soundEnabled: parsed.soundEnabled ?? true,
          voiceEnabled: parsed.voiceEnabled ?? true,
          oledShiftEnabled: parsed.oledShiftEnabled ?? true,
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return {
    profiles: DEFAULT_PROFILES,
    activeProfileId: DEFAULT_PROFILES[0].id,
    sessionMode: 'together',
    activeMediaApp: 'ytmusic',
    customMusicEmbeds: {},
    soundEnabled: true,
    voiceEnabled: true,
    oledShiftEnabled: true,
  };
}

export function savePersistedState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
