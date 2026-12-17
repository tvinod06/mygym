import { DEFAULT_PROFILES, FIVE_DAY_PROGRAM } from '../data/program';
import {
  sanitizeMediaConfig,
  type ActiveTrainingCheckpoint,
  type HouseholdCloudState,
} from './cloudSync';

const STORAGE_KEY = 'mygym_tv_state_v4';
const HOUSEHOLD_ID_KEY = 'mygym_tv_household_id';

export function getHouseholdId(): string {
  try {
    return window.localStorage.getItem(HOUSEHOLD_ID_KEY) || 'default-home';
  } catch {
    return 'default-home';
  }
}

export function setHouseholdId(id: string): void {
  try {
    window.localStorage.setItem(HOUSEHOLD_ID_KEY, id.trim() || 'default-home');
  } catch {
    // ignore
  }
}

export function createDefaultCheckpoint(): ActiveTrainingCheckpoint {
  const firstDay = FIVE_DAY_PROGRAM[0];
  const firstEx = firstDay.exercises[0];
  return {
    sessionChosen: false,
    selectedProgramIndex: 0,
    exerciseIdx: 0,
    currentSet: 1,
    inWarmup: Boolean(firstDay.warmup),
    warmupLeft: firstDay.warmup?.durationSeconds ?? 240,
    completedWarmupDays: [],
    guideMode: 'video',
    timerPhase: 'work',
    demoLeft: firstEx.demoSeconds,
    workElapsed: 0,
    restLeft: firstEx.restSeconds,
    restDuration: firstEx.restSeconds,
    timerRunning: false,
    stageFullscreen: false,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultState(): HouseholdCloudState {
  return {
    profiles: DEFAULT_PROFILES,
    activeProfileId: DEFAULT_PROFILES[0].id,
    sessionMode: 'together',
    activeMediaApp: 'spotify',
    soundEnabled: true,
    voiceEnabled: true,
    oledShiftEnabled: true,
    activeTraining: createDefaultCheckpoint(),
    mediaConfig: {
      customMusicEmbeds: {},
      savedLibrary: [],
    },
    exerciseLogs: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadPersistedState(): HouseholdCloudState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<HouseholdCloudState>;
      if (Array.isArray(parsed.profiles) && parsed.profiles.length >= 2) {
        return {
          ...createDefaultState(),
          ...parsed,
          activeMediaApp: 'spotify',
          activeTraining: {
            ...createDefaultCheckpoint(),
            ...(parsed.activeTraining ?? {}),
            guideMode:
              (parsed.activeTraining?.guideMode as string | undefined) === 'demo'
                ? 'video'
                : parsed.activeTraining?.guideMode ?? 'photo',
            timerRunning: false, // resume safely paused on page load
          },
          mediaConfig: sanitizeMediaConfig(parsed.mediaConfig),
          exerciseLogs: Array.isArray(parsed.exerciseLogs) ? parsed.exerciseLogs : [],
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return createDefaultState();
}

export function savePersistedState(state: HouseholdCloudState): void {
  try {
    const sanitized: HouseholdCloudState = {
      ...state,
      mediaConfig: sanitizeMediaConfig(state.mediaConfig),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}
