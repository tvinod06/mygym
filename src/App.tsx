import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarModal } from './components/CalendarModal';
import { CelebrationOverlay } from './components/CelebrationOverlay';
import { ExerciseVideoGuide } from './components/ExerciseVideoGuide';
import { LandingScreen } from './components/LandingScreen';
import { LogWorkoutWeightsModal } from './components/LogWorkoutWeightsModal';
import { MediaHub } from './components/MediaHub';
import { MuscleCoverageModal } from './components/MuscleCoverageModal';
import { PinLockScreen } from './components/PinLockScreen';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RestSkipModal } from './components/RestSkipModal';
import { WarmupStage } from './components/WarmupStage';
import { WeightCheckinModal } from './components/WeightCheckinModal';
import { WorkoutFeedbackModal } from './components/WorkoutFeedbackModal';
import { EQUIPMENT_LABELS, FIVE_DAY_PROGRAM } from './data/program';
import {
  PIN_IDLE_TIMEOUT_MS,
  TAB_CLIENT_NONCE,
  extendLocalPinSessionExpiry,
  fetchCloudHouseholdState,
  fetchPinAuthStatus,
  getPinSessionExpiresAt,
  getWebSocketUrl,
  logoutAppPin,
  pushCloudHouseholdState,
  pushExerciseCompletionLog,
  pushTrainingCheckpoint,
  sanitizeMediaConfig,
  touchAppPinSession,
  type ActiveTrainingCheckpoint,
  type HouseholdCloudState,
  type MediaConfigState,
} from './lib/cloudSync';
import {
  findNextSpatialFocusable,
  focusPrimaryInContainer,
  registerTizenRemoteKeys,
  type Direction,
} from './lib/remoteNav';
import { playTone, speakCoach, stopCoachSpeech } from './lib/sound';
import {
  completeSpotifyCallbackIfPresent,
  hydrateSpotifyFromBackend,
  type SpotifyBackendStatus,
} from './lib/spotifyAuth';
import { useTvFullscreen, useTvScreenWakeLock } from './lib/wakeLock';
import {
  getHouseholdId,
  loadPersistedState,
  savePersistedState,
  setHouseholdId as saveHouseholdId,
} from './lib/storage';
import {
  buildDay6Queue,
  completeWorkoutDayForProfiles,
  estimateDayCalories,
  estimateExerciseCalories,
  getMiniCalendarDays,
  getRollingPlanSlots,
  getStreaks,
  getTodayISO,
  getWeeklyStats,
  isWeeklyWeightCheckinDue,
  logRestDayForProfiles,
  logWeightCheckinForProfile,
  setCalendarDayStatus,
} from './lib/workoutEngine';
import type {
  Equipment,
  ExerciseCompletionLog,
  ExerciseItem,
  MediaAppKey,
  SessionMode,
  TimerPhase,
  UserProfile,
  WorkoutFeeling,
} from './types/gym';

type AppScreen = 'landing' | 'home' | 'workout';

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function formatClock(now: Date): string {
  return now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDateLabel(now: Date): string {
  return now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function formatEquipmentGroup(list: Equipment[]): string {
  return list.length > 0 ? list.map((eq) => EQUIPMENT_LABELS[eq]).join(' + ') : 'Bodyweight / Mat';
}

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);
  const [householdId, setHouseholdId] = useState<string>(() => getHouseholdId());
  const [profiles, setProfiles] = useState<UserProfile[]>(initial.profiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(initial.activeProfileId);
  const [sessionMode, setSessionMode] = useState<SessionMode>(initial.sessionMode);
  const [activeMediaApp, setActiveMediaApp] = useState<MediaAppKey>(initial.activeMediaApp);
  const [mediaConfig, setMediaConfig] = useState<MediaConfigState>(initial.mediaConfig);
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseCompletionLog[]>(initial.exerciseLogs);
  const [soundEnabled, setSoundEnabled] = useState(initial.soundEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(initial.voiceEnabled);

  // TV PIN Gate (cached across reloads; expires after 1 hour of inactivity)
  const [pinStatus, setPinStatus] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [pinOfflineHint, setPinOfflineHint] = useState(false);
  const [pinExpiredNotice, setPinExpiredNotice] = useState(false);

  // Always start on the Landing Screen asking "Who is training right now?"
  const [screen, setScreen] = useState<AppScreen>('landing');
  const [musicMinimized, setMusicMinimized] = useState<boolean>(true);
  const [spotifyBackendStatus, setSpotifyBackendStatus] = useState<SpotifyBackendStatus | null>(
    null,
  );
  const [spotifyPlaying, setSpotifyPlaying] = useState<boolean>(false);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const partnerAProfile = profiles[0];
  const partnerBProfile = profiles[1] ?? profiles[0];

  // Shared Together turn tracker (rotates during rest periods)
  const [activeTurnPartner, setActiveTurnPartner] = useState<'A' | 'B'>('A');

  // Active Training Checkpoint (persisted in real-time to Cloudflare DO + localStorage)
  const [selectedProgramIndex, setSelectedProgramIndex] = useState<number>(
    initial.activeTraining.selectedProgramIndex,
  );
  const [exerciseIdx, setExerciseIdx] = useState<number>(initial.activeTraining.exerciseIdx);
  const [currentSet, setCurrentSet] = useState<number>(initial.activeTraining.currentSet);
  const [completedWarmupDays, setCompletedWarmupDays] = useState<string[]>(
    initial.activeTraining.completedWarmupDays ?? [],
  );
  const [inWarmup, setInWarmup] = useState<boolean>(() => {
    const startDay =
      FIVE_DAY_PROGRAM[initial.activeTraining.selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
    const startWarmKey = `${getTodayISO()}:day${startDay.dayNumber}`;
    if ((initial.activeTraining.completedWarmupDays ?? []).includes(startWarmKey)) {
      return false;
    }
    return initial.activeTraining.inWarmup ?? Boolean(startDay.warmup);
  });
  const [warmupLeft, setWarmupLeft] = useState<number>(() => {
    const startDay =
      FIVE_DAY_PROGRAM[initial.activeTraining.selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
    return initial.activeTraining.warmupLeft ?? startDay.warmup?.durationSeconds ?? 240;
  });

  // Modals & Celebrations
  const [restModalOpen, setRestModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [muscleModalOpen, setMuscleModalOpen] = useState(false);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [logWeightsModalOpen, setLogWeightsModalOpen] = useState(false);
  const [workoutCelebration, setWorkoutCelebration] = useState<{
    exerciseName: string;
    weightLabel: string;
    caloriesBurned: number;
    workoutNumber: number;
    totalWorkouts: number;
    nextExerciseName?: string;
    advanceOnClose: boolean;
  } | null>(null);
  const [completedDaySummary, setCompletedDaySummary] = useState<{
    dayIndex: number;
    dayNumber: number;
    dayTitle: string;
    doneCount: number;
    totalCount: number;
    calories: number;
  } | null>(null);

  const activeDay = FIVE_DAY_PROGRAM[selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
  const day6Queue = useMemo(
    () => buildDay6Queue(FIVE_DAY_PROGRAM, activeProfile, exerciseLogs),
    [activeProfile, exerciseLogs],
  );
  const activeDayExercises = useMemo(
    () =>
      activeDay.isOptional && day6Queue.items.length > 0
        ? day6Queue.items.map((item) => item.exercise)
        : activeDay.exercises,
    [activeDay.exercises, activeDay.isOptional, day6Queue.items],
  );
  const activeDay6Entry = activeDay.isOptional
    ? day6Queue.items[exerciseIdx % Math.max(1, day6Queue.items.length)]
    : undefined;
  const activeExercise =
    activeDayExercises[exerciseIdx % activeDayExercises.length] ?? activeDay.exercises[0];

  const [demoLeft, setDemoLeft] = useState(initial.activeTraining.demoLeft);
  const [workElapsed, setWorkElapsed] = useState(initial.activeTraining.workElapsed ?? 0);
  const [restDuration, setRestDuration] = useState(initial.activeTraining.restDuration);
  const [restLeft, setRestLeft] = useState(initial.activeTraining.restLeft);
  const [timerPhase, setTimerPhase] = useState<TimerPhase>(initial.activeTraining.timerPhase);
  const [timerRunning, setTimerRunning] = useState(false);

  const [nowDate, setNowDate] = useState(() => new Date());
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const shellRef = useRef<HTMLDivElement>(null);
  const suppressCloudPushRef = useRef(true);
  const latestCloudPayloadRef = useRef<HouseholdCloudState | null>(null);
  const lastServerUpdatedAtRef = useRef<number>(0);
  // Track fast 1s timer ticks via ref so semantic state pushes and localStorage writes
  // do NOT fire every single second during an active workout (eliminates sync/WS self-echo thrashing).
  const timerLiveRef = useRef({
    demoLeft,
    workElapsed,
    restLeft,
    warmupLeft,
    timerRunning,
  });
  timerLiveRef.current = {
    demoLeft,
    workElapsed,
    restLeft,
    warmupLeft,
    timerRunning,
  };

  const buildCurrentPayload = useCallback((): HouseholdCloudState => {
    const nowIso = new Date().toISOString();
    const liveTimers = timerLiveRef.current;
    const checkpoint: ActiveTrainingCheckpoint = {
      sessionChosen: true,
      selectedProgramIndex,
      exerciseIdx,
      currentSet,
      inWarmup,
      warmupLeft: liveTimers.warmupLeft,
      completedWarmupDays,
      guideMode: 'video',
      timerPhase,
      demoLeft: liveTimers.demoLeft,
      workElapsed: liveTimers.workElapsed,
      restLeft: liveTimers.restLeft,
      restDuration,
      timerRunning: liveTimers.timerRunning,
      stageFullscreen: false,
      updatedAt: nowIso,
    };
    return {
      profiles,
      activeProfileId,
      sessionMode,
      activeMediaApp,
      soundEnabled,
      voiceEnabled,
      oledShiftEnabled: false,
      activeTraining: checkpoint,
      mediaConfig: sanitizeMediaConfig(mediaConfig),
      exerciseLogs,
      clientNonce: TAB_CLIENT_NONCE,
      updatedAt: nowIso,
    };
  }, [
    activeMediaApp,
    activeProfileId,
    completedWarmupDays,
    currentSet,
    exerciseIdx,
    exerciseLogs,
    inWarmup,
    mediaConfig,
    profiles,
    restDuration,
    selectedProgramIndex,
    sessionMode,
    soundEnabled,
    timerPhase,
    timerRunning,
    voiceEnabled,
  ]);

  latestCloudPayloadRef.current = buildCurrentPayload();

  const lastActivityAtRef = useRef<number>(Date.now());
  const lastLocalTouchAtRef = useRef<number>(Date.now());
  const lastServerTouchAtRef = useRef<number>(Date.now());

  // Check whether this browser/TV session has a valid (non-idle-expired) PIN session on startup/reload
  useEffect(() => {
    let active = true;
    setPinStatus('checking');
    void fetchPinAuthStatus(householdId).then((status) => {
      if (!active) return;
      const now = Date.now();
      lastActivityAtRef.current = now;
      lastLocalTouchAtRef.current = now;
      lastServerTouchAtRef.current = now;
      setPinOfflineHint(Boolean(status.offline));
      setPinStatus(status.authenticated ? 'unlocked' : 'locked');
    });
    return () => {
      active = false;
    };
  }, [householdId]);

  const wakeLock = useTvScreenWakeLock(
    pinStatus === 'unlocked' && (screen === 'home' || screen === 'workout'),
  );
  const fullscreen = useTvFullscreen(() => wakeLock.retryWakeLock());

  const handleLockApp = useCallback(
    (expired = false) => {
      setTimerRunning(false);
      stopCoachSpeech();
      setSpotifyPlaying(false);
      setPinExpiredNotice(expired);
      setPinStatus('locked');
      setScreen('landing');
      void logoutAppPin(householdId);
    },
    [householdId],
  );

  // Slide 1-hour inactivity expiry during active remote/touch usage or active workouts,
  // and automatically lock after 1 full hour without user interaction.
  useEffect(() => {
    if (pinStatus !== 'unlocked') return;

    const recordActivity = () => {
      const now = Date.now();
      lastActivityAtRef.current = now;
      if (now - lastLocalTouchAtRef.current >= 15_000) {
        lastLocalTouchAtRef.current = now;
        extendLocalPinSessionExpiry(now + PIN_IDLE_TIMEOUT_MS);
      }
      if (now - lastServerTouchAtRef.current >= 300_000) {
        lastServerTouchAtRef.current = now;
        void touchAppPinSession(householdId).then((res) => {
          if (!res.ok) {
            // Confirm only if server explicitly invalidated session (keep local alive if transient offline)
            const exp = getPinSessionExpiresAt();
            if (!exp || exp <= Date.now()) {
              handleLockApp(true);
            }
          }
        });
      }
    };

    const checkIdle = () => {
      const now = Date.now();
      if (timerLiveRef.current.timerRunning) {
        recordActivity();
        return;
      }
      const cachedExpiry = getPinSessionExpiresAt();
      const idleExceeded = now - lastActivityAtRef.current >= PIN_IDLE_TIMEOUT_MS;
      const cacheExpired = cachedExpiry !== null && now >= cachedExpiry;
      if (idleExceeded || cacheExpired) {
        handleLockApp(true);
      }
    };

    const onVisibilityOrFocus = () => {
      if (!document.hidden) {
        checkIdle();
      }
    };

    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    window.addEventListener('touchstart', recordActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    const idleInterval = window.setInterval(checkIdle, 30_000);
    return () => {
      window.clearInterval(idleInterval);
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [handleLockApp, householdId, pinStatus]);

  const applyCloudState = useCallback((cloud: HouseholdCloudState) => {
    suppressCloudPushRef.current = true;
    setProfiles(cloud.profiles);
    setActiveProfileId(cloud.activeProfileId);
    setSessionMode(cloud.sessionMode);
    setActiveMediaApp(cloud.activeMediaApp);
    setMediaConfig(sanitizeMediaConfig(cloud.mediaConfig));
    setExerciseLogs(cloud.exerciseLogs ?? []);
    setSoundEnabled(cloud.soundEnabled);
    setVoiceEnabled(cloud.voiceEnabled);

    const cp = cloud.activeTraining;
    if (cp) {
      setSelectedProgramIndex(cp.selectedProgramIndex);
      setExerciseIdx(cp.exerciseIdx);
      setCurrentSet(cp.currentSet);
      const dayForCp = FIVE_DAY_PROGRAM[cp.selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
      const warmKey = `${getTodayISO()}:day${dayForCp.dayNumber}`;
      const cpDoneWarmups = cp.completedWarmupDays ?? [];
      setCompletedWarmupDays(cpDoneWarmups);
      setInWarmup(
        cp.inWarmup !== undefined
          ? cp.inWarmup
          : !cpDoneWarmups.includes(warmKey) && Boolean(dayForCp.warmup),
      );
      setWarmupLeft(cp.warmupLeft ?? dayForCp.warmup?.durationSeconds ?? 240);
      setTimerPhase(cp.timerPhase);
      setDemoLeft(cp.demoLeft);
      setWorkElapsed(cp.workElapsed ?? 0);
      setRestLeft(cp.restLeft);
      setRestDuration(cp.restDuration);
    }
    const serverTs = new Date(cloud.updatedAt || 0).getTime();
    if (Number.isFinite(serverTs) && serverTs > lastServerUpdatedAtRef.current) {
      lastServerUpdatedAtRef.current = serverTs;
    }
    savePersistedState(cloud);
    window.setTimeout(() => {
      suppressCloudPushRef.current = false;
    }, 50);
  }, []);

  // 1. Cloudflare Durable Object hydration + backend Spotify persistence + auto-reconnecting WebSocket sync
  useEffect(() => {
    if (pinStatus !== 'unlocked') return;
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let reconnectAttempt = 0;
    suppressCloudPushRef.current = true;

    const clearWsTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const connectWebSocket = () => {
      if (!active) return;
      const wsEndpoint = getWebSocketUrl(householdId);
      if (!wsEndpoint) return;

      try {
        const socket = new WebSocket(wsEndpoint);
        ws = socket;

        socket.onopen = () => {
          reconnectAttempt = 0;
          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (socket.readyState === WebSocket.OPEN && !document.hidden) {
              socket.send(JSON.stringify({ type: 'ping' }));
            }
          }, 30_000);
        };

        socket.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              type?: string;
              data?: HouseholdCloudState;
              state?: HouseholdCloudState;
            };
            if (msg.type === 'pong') return;
            const incoming = msg.data ?? msg.state;
            if ((msg.type === 'state' || msg.type === 'state_updated') && incoming) {
              const incomingTime = new Date(incoming.updatedAt || 0).getTime();
              if (incoming.clientNonce && incoming.clientNonce === TAB_CLIENT_NONCE) {
                if (Number.isFinite(incomingTime) && incomingTime > lastServerUpdatedAtRef.current) {
                  lastServerUpdatedAtRef.current = incomingTime;
                }
                return;
              }
              // Always apply explicit live backend mutations from other devices/agents
              // (avoids clock-skew or local render timestamps silently dropping realtime updates).
              if (msg.type === 'state_updated' || incomingTime > lastServerUpdatedAtRef.current) {
                applyCloudState(incoming);
              }
            }
          } catch {
            // ignore non-json frames
          }
        };

        socket.onclose = () => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!active) return;
          const delayMs = Math.min(15_000, 1000 * Math.pow(2, reconnectAttempt));
          reconnectAttempt += 1;
          reconnectTimer = window.setTimeout(connectWebSocket, delayMs);
        };

        socket.onerror = () => {
          try {
            socket.close();
          } catch {
            // ignore close error
          }
        };
      } catch {
        if (!active) return;
        const delayMs = Math.min(15_000, 1000 * Math.pow(2, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connectWebSocket, delayMs);
      }
    };

    const handleOnline = () => {
      if (!active) return;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        reconnectAttempt = 0;
        connectWebSocket();
      }
    };

    async function hydrate() {
      const localSnapshot = loadPersistedState();
      const cloudState = await fetchCloudHouseholdState(householdId);
      if (!active) return;

      let baseState = cloudState ?? localSnapshot;
      if (cloudState) {
        const mergedProfiles =
          cloudState.profiles[0]?.history.length ||
          cloudState.profiles[0]?.weightLog?.length ||
          cloudState.exerciseLogs?.length
            ? cloudState
            : localSnapshot.profiles[0]?.history.length
              ? localSnapshot
              : cloudState;
        baseState = mergedProfiles;
        const serverTs = new Date(cloudState.updatedAt || 0).getTime();
        if (Number.isFinite(serverTs) && serverTs > lastServerUpdatedAtRef.current) {
          lastServerUpdatedAtRef.current = serverTs;
        }
      }

      try {
        const callbackRes = await completeSpotifyCallbackIfPresent(householdId);
        if (callbackRes && active) {
          setSpotifyBackendStatus(callbackRes.backendStatus ?? null);
          baseState = {
            ...baseState,
            mediaConfig: {
              ...baseState.mediaConfig,
              spotify: callbackRes.account,
            },
            updatedAt: new Date().toISOString(),
          };
          setStatusBanner(`Spotify connected: ${callbackRes.account.displayName}`);
          applyCloudState(baseState);
          void pushCloudHouseholdState(householdId, baseState, (savedAt) => {
            const ts = new Date(savedAt).getTime();
            if (Number.isFinite(ts) && ts > lastServerUpdatedAtRef.current) {
              lastServerUpdatedAtRef.current = ts;
            }
          });
        } else {
          const hydratedSpotify = await hydrateSpotifyFromBackend(householdId);
          if (active) {
            setSpotifyBackendStatus(hydratedSpotify.status);
            if (hydratedSpotify.accountUpdate) {
              baseState = {
                ...baseState,
                mediaConfig: {
                  ...baseState.mediaConfig,
                  spotify: {
                    ...(baseState.mediaConfig.spotify ?? {}),
                    ...hydratedSpotify.accountUpdate,
                  },
                },
              };
            } else if (hydratedSpotify.status && !hydratedSpotify.status.linked) {
              baseState = {
                ...baseState,
                mediaConfig: {
                  ...baseState.mediaConfig,
                  spotify: undefined,
                },
              };
            }
          }
          applyCloudState(baseState);
        }
      } catch (err) {
        if (active) {
          setStatusBanner(err instanceof Error ? err.message : 'Spotify login failed');
        }
        applyCloudState(baseState);
      }

      connectWebSocket();
    }

    window.addEventListener('online', handleOnline);
    void hydrate();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      clearWsTimers();
      try {
        ws?.close();
      } catch {
        // ignore close error
      }
    };
  }, [applyCloudState, householdId, pinStatus]);

  // 2. Persist semantic state locally & debounce push to Cloudflare DO
  useEffect(() => {
    if (pinStatus !== 'unlocked') return;
    const payload = buildCurrentPayload();
    savePersistedState(payload);

    if (suppressCloudPushRef.current) return;

    const handle = window.setTimeout(() => {
      void pushCloudHouseholdState(householdId, payload, (savedAt) => {
        const ts = new Date(savedAt).getTime();
        if (Number.isFinite(ts) && ts > lastServerUpdatedAtRef.current) {
          lastServerUpdatedAtRef.current = ts;
        }
      });
    }, 350);

    return () => window.clearTimeout(handle);
  }, [buildCurrentPayload, householdId, pinStatus]);

  // Fast checkpoint push during active countdowns (every 4s while running + on pagehide)
  useEffect(() => {
    if (pinStatus !== 'unlocked' || !timerRunning) return;
    const id = window.setInterval(() => {
      const base = latestCloudPayloadRef.current;
      if (base) {
        const snapshotPayload: HouseholdCloudState = {
          ...base,
          activeTraining: {
            ...base.activeTraining,
            ...timerLiveRef.current,
            updatedAt: new Date().toISOString(),
          },
        };
        savePersistedState(snapshotPayload);
        void pushTrainingCheckpoint(householdId, snapshotPayload.activeTraining);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [householdId, pinStatus, timerRunning]);

  useEffect(() => {
    if (pinStatus !== 'unlocked') return;
    const flush = () => {
      const base = latestCloudPayloadRef.current;
      if (base) {
        const snapshotPayload: HouseholdCloudState = {
          ...base,
          activeTraining: {
            ...base.activeTraining,
            ...timerLiveRef.current,
            updatedAt: new Date().toISOString(),
          },
        };
        savePersistedState(snapshotPayload);
        void pushTrainingCheckpoint(householdId, snapshotPayload.activeTraining, true);
      }
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [householdId, pinStatus]);

  // Live clock
  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const rollingSlots = useMemo(
    () => getRollingPlanSlots(FIVE_DAY_PROGRAM, activeProfile),
    [activeProfile],
  );

  const syncExerciseTimers = (newDemoSeconds: number, newRestSeconds: number) => {
    setTimerRunning(false);
    setTimerPhase('work');
    setDemoLeft(newDemoSeconds);
    setWorkElapsed(0);
    setRestDuration(newRestSeconds);
    setRestLeft(newRestSeconds);
  };

  const announceWorkoutStart = useCallback(
    (ex: ExerciseItem, setNum: number) => {
      speakCoach(
        `Set ${setNum}. ${ex.name}. ${ex.repsLabel}. Suggested ${ex.suggestedWeight}.`,
        voiceEnabled,
      );
    },
    [voiceEnabled],
  );

  const selectDay = (programIdx: number) => {
    const targetDay = FIVE_DAY_PROGRAM[programIdx] ?? FIVE_DAY_PROGRAM[0];
    const targetExercises =
      targetDay.isOptional && day6Queue.items.length > 0
        ? day6Queue.items.map((item) => item.exercise)
        : targetDay.exercises;
    const firstEx = targetExercises[0];
    const targetWarmKey = `${getTodayISO()}:day${targetDay.dayNumber}`;
    const alreadyWarmed = completedWarmupDays.includes(targetWarmKey);
    setSelectedProgramIndex(programIdx);
    setExerciseIdx(0);
    setCurrentSet(1);
    setActiveTurnPartner('A');
    setInWarmup(Boolean(targetDay.warmup) && !alreadyWarmed);
    setWarmupLeft(targetDay.warmup?.durationSeconds ?? 240);
    stopCoachSpeech();
    syncExerciseTimers(firstEx.demoSeconds, firstEx.restSeconds);
  };

  const jumpToWorkoutIndex = (targetIdx: number) => {
    const len = activeDayExercises.length;
    const bounded = ((targetIdx % len) + len) % len;
    const targetEx = activeDayExercises[bounded];
    setInWarmup(false);
    setExerciseIdx(bounded);
    setCurrentSet(1);
    setActiveTurnPartner('A');
    syncExerciseTimers(targetEx.demoSeconds, targetEx.restSeconds);
  };

  const stepExercise = (delta: number) => {
    if (inWarmup) {
      if (delta > 0) jumpToWorkoutIndex(0);
      return;
    }
    if (delta < 0 && exerciseIdx === 0 && activeDay.warmup) {
      setTimerRunning(false);
      setInWarmup(true);
      return;
    }
    jumpToWorkoutIndex(exerciseIdx + delta);
  };

  const getSessionTargetIds = useCallback(
    () =>
      sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id
        ? [partnerAProfile.id, partnerBProfile.id]
        : [activeProfile.id],
    [activeProfile.id, partnerAProfile.id, partnerBProfile.id, sessionMode],
  );

  const persistCompletedExercise = useCallback(
    (
      setsCompleted: number,
      markFullWorkoutDone: boolean,
      weightsByProfile?: Record<string, string>,
    ): boolean => {
      const todayISO = getTodayISO();
      const targetIds = getSessionTargetIds();
      const nowIso = new Date().toISOString();
      const elapsed = Math.max(1, workElapsed);

      const newLogs: ExerciseCompletionLog[] = targetIds.map((pid) => {
        const prof = profiles.find((p) => p.id === pid) ?? activeProfile;
        // Together mode performs the same unified exercise rotating turns during rest
        const cals = estimateExerciseCalories(activeExercise, prof.currentWeightKg, 'solo');
        return {
          id: `ex-${todayISO}-${pid}-${activeExercise.id}`,
          dateISO: todayISO,
          profileId: pid,
          dayNumber: activeDay.dayNumber,
          exerciseId: activeExercise.id,
          exerciseName: activeExercise.name,
          setsCompleted: markFullWorkoutDone ? activeExercise.setsCount : setsCompleted,
          setsTotal: activeExercise.setsCount,
          elapsedSeconds: elapsed,
          caloriesBurned: cals,
          weightUsed: weightsByProfile?.[pid],
          completedAt: nowIso,
        };
      });

      setExerciseLogs((prev) => {
        const next = [...prev];
        for (const item of newLogs) {
          const idx = next.findIndex(
            (x) =>
              x.dateISO === item.dateISO &&
              x.profileId === item.profileId &&
              x.exerciseId === item.exerciseId,
          );
          if (idx >= 0) {
            next[idx] = {
              ...item,
              setsCompleted: Math.max(next[idx].setsCompleted, item.setsCompleted),
              elapsedSeconds: next[idx].elapsedSeconds + item.elapsedSeconds,
            };
          } else {
            next.unshift(item);
          }
        }
        return next.slice(0, 200);
      });

      for (const item of newLogs) {
        void pushExerciseCompletionLog(householdId, item);
      }

      if (markFullWorkoutDone || setsCompleted >= activeExercise.setsCount) {
        const doneIdsForActive = new Set(
          exerciseLogs
            .filter(
              (l) =>
                l.dateISO === todayISO &&
                l.profileId === activeProfile.id &&
                l.setsCompleted >= l.setsTotal,
            )
            .map((l) => l.exerciseId),
        );
        doneIdsForActive.add(activeExercise.id);

        const allDoneToday = activeDayExercises.every((ex) => doneIdsForActive.has(ex.id));
        if (allDoneToday || exerciseIdx === activeDayExercises.length - 1) {
          const updated = completeWorkoutDayForProfiles(
            profiles,
            FIVE_DAY_PROGRAM,
            selectedProgramIndex,
            targetIds,
          );
          setProfiles(updated);
          const dayCals = estimateDayCalories(
            activeDay,
            activeProfile.currentWeightKg,
            activeProfile.id,
          );
          setCompletedDaySummary({
            dayIndex: selectedProgramIndex,
            dayNumber: activeDay.dayNumber,
            dayTitle: activeDay.shortTitle,
            doneCount: doneIdsForActive.size,
            totalCount: activeDayExercises.length,
            calories: dayCals,
          });
          return true;
        }
      }
      return false;
    },
    [
      activeDay,
      activeDayExercises,
      activeExercise,
      activeProfile,
      exerciseIdx,
      exerciseLogs,
      getSessionTargetIds,
      householdId,
      profiles,
      selectedProgramIndex,
      workElapsed,
    ],
  );

  const finishWarmupAndStartWorkout = useCallback(
    (markDone = true) => {
      const warmKey = `${getTodayISO()}:day${activeDay.dayNumber}`;
      if (markDone) {
        setCompletedWarmupDays((prev) => (prev.includes(warmKey) ? prev : [...prev, warmKey]));
      }
      const firstEx = activeDayExercises[0] ?? activeDay.exercises[0];
      setInWarmup(false);
      setExerciseIdx(0);
      setCurrentSet(1);
      setTimerPhase('work');
      setWorkElapsed(0);
      setRestDuration(firstEx.restSeconds);
      setRestLeft(firstEx.restSeconds);
      setTimerRunning(true);
      playTone('work', soundEnabled);
      announceWorkoutStart(firstEx, 1);
    },
    [activeDay.dayNumber, activeDay.exercises, activeDayExercises, announceWorkoutStart, soundEnabled],
  );

  // Unified Complete Set / Complete Workout action (or finish Warm-Up via remote/button).
  // Preserves raw `currentSet` = last completed set during `'rest'` for Muse voice compatibility,
  // while advancing the UI display & completion button immediately to the next set (`activeDisplaySet`).
  const handleCompleteSetOrWorkout = useCallback(() => {
    if (inWarmup) {
      finishWarmupAndStartWorkout(true);
      return;
    }
    const setBeingCompleted =
      timerPhase === 'rest'
        ? Math.min(currentSet + 1, activeExercise.setsCount)
        : currentSet;
    const finishedExercise = setBeingCompleted >= activeExercise.setsCount;
    if (sessionMode === 'together') {
      setActiveTurnPartner((prev) => (prev === 'A' ? 'B' : 'A'));
    }

    if (finishedExercise) {
      setCurrentSet(activeExercise.setsCount);
      setTimerPhase('work');
      setTimerRunning(false);
      setLogWeightsModalOpen(true);
      return;
    }

    persistCompletedExercise(setBeingCompleted, false);
    setCurrentSet(setBeingCompleted);
    setTimerPhase('rest');
    setRestLeft(restDuration);
    setTimerRunning(true);
    playTone('rest', soundEnabled);
    speakCoach(
      sessionMode === 'together'
        ? `Set ${setBeingCompleted} complete! Switch turns and rest ${restDuration} seconds for Set ${setBeingCompleted + 1}.`
        : `Set ${setBeingCompleted} complete! Rest ${restDuration} seconds for Set ${setBeingCompleted + 1}.`,
      voiceEnabled,
    );
  }, [
    activeExercise.setsCount,
    currentSet,
    finishWarmupAndStartWorkout,
    inWarmup,
    persistCompletedExercise,
    restDuration,
    sessionMode,
    soundEnabled,
    timerPhase,
    voiceEnabled,
  ]);

  const handleFinishWholeWorkoutNow = useCallback(() => {
    setTimerRunning(false);
    setLogWeightsModalOpen(true);
  }, []);

  const handleSaveExerciseWeights = useCallback(
    (weightsByProfileId: Record<string, string>) => {
      const finishedDay = persistCompletedExercise(
        activeExercise.setsCount,
        true,
        weightsByProfileId,
      );
      setLogWeightsModalOpen(false);
      playTone('complete', soundEnabled);

      if (finishedDay) {
        setFeedbackModalOpen(true);
        speakCoach(`Day ${activeDay.dayNumber} complete! Amazing discipline today.`, voiceEnabled);
        return;
      }

      const nextEx =
        exerciseIdx + 1 < activeDayExercises.length ? activeDayExercises[exerciseIdx + 1] : undefined;
      const weightSummary = Object.values(weightsByProfileId).filter(Boolean).join(' / ');
      const exCals = estimateExerciseCalories(activeExercise, activeProfile.currentWeightKg, 'solo');

      setWorkoutCelebration({
        exerciseName: activeExercise.name,
        weightLabel: weightSummary,
        caloriesBurned: exCals,
        workoutNumber: exerciseIdx + 1,
        totalWorkouts: activeDayExercises.length,
        nextExerciseName: nextEx?.name,
        advanceOnClose: Boolean(nextEx),
      });
      speakCoach(
        `${activeExercise.name} crushed! ${nextEx ? `Up next: ${nextEx.name}.` : ''}`,
        voiceEnabled,
      );
    },
    [
      activeDay.dayNumber,
      activeDayExercises,
      activeExercise,
      activeProfile.currentWeightKg,
      exerciseIdx,
      persistCompletedExercise,
      soundEnabled,
      voiceEnabled,
    ],
  );

  const handleCloseWorkoutCelebration = () => {
    const cel = workoutCelebration;
    setWorkoutCelebration(null);
    if (cel?.advanceOnClose && exerciseIdx + 1 < activeDayExercises.length) {
      jumpToWorkoutIndex(exerciseIdx + 1);
    }
  };

  const advanceAfterRest = useCallback(() => {
    const len = activeDayExercises.length;
    if (currentSet < activeExercise.setsCount) {
      const nextSet = currentSet + 1;
      setCurrentSet(nextSet);
      setTimerPhase('work');
      setWorkElapsed(0);
      setRestLeft(restDuration);
      setTimerRunning(true);
      playTone('work', soundEnabled);
      speakCoach(`Rest complete! Start Set ${nextSet} of ${activeExercise.name}.`, voiceEnabled);
    } else if (exerciseIdx + 1 < len) {
      const nextIdx = exerciseIdx + 1;
      const nextEx = activeDayExercises[nextIdx];
      setExerciseIdx(nextIdx);
      setCurrentSet(1);
      setTimerPhase('work');
      setDemoLeft(nextEx.demoSeconds);
      setWorkElapsed(0);
      setRestDuration(nextEx.restSeconds);
      setRestLeft(nextEx.restSeconds);
      setTimerRunning(true);
      playTone('work', soundEnabled);
      announceWorkoutStart(nextEx, 1);
    } else {
      setTimerRunning(false);
    }
  }, [
    activeDayExercises,
    activeExercise.name,
    activeExercise.setsCount,
    announceWorkoutStart,
    currentSet,
    exerciseIdx,
    restDuration,
    soundEnabled,
    voiceEnabled,
  ]);

  const handleStartOrNextSet = useCallback(() => {
    if (inWarmup) {
      setTimerRunning((r) => !r);
      return;
    }
    if (timerPhase === 'rest') {
      advanceAfterRest();
      return;
    }
    setTimerPhase('work');
    setTimerRunning(true);
    playTone('work', soundEnabled);
    announceWorkoutStart(activeExercise, currentSet);
  }, [activeExercise, advanceAfterRest, announceWorkoutStart, currentSet, inWarmup, soundEnabled, timerPhase]);

  const handlePauseOrResume = useCallback(() => {
    if (inWarmup) {
      setTimerRunning((r) => !r);
      return;
    }
    if (timerRunning) {
      setTimerRunning(false);
      stopCoachSpeech();
    } else if (timerPhase === 'rest') {
      setTimerRunning(true);
    } else {
      setTimerPhase('rest');
      setRestLeft(restDuration);
      setTimerRunning(true);
      playTone('rest', soundEnabled);
    }
  }, [inWarmup, restDuration, soundEnabled, timerPhase, timerRunning]);

  const handleStopAndReset = useCallback(() => {
    stopCoachSpeech();
    setTimerRunning(false);
    if (inWarmup) {
      setWarmupLeft(activeDay.warmup?.durationSeconds ?? 240);
      return;
    }
    setTimerPhase('work');
    setWorkElapsed(0);
    setRestLeft(restDuration);
  }, [activeDay.warmup?.durationSeconds, inWarmup, restDuration]);

  // Guard one-shot transitions cleanly outside React state updaters (prevents Strict Mode double-skip)
  const restAdvanceHandledRef = useRef(false);
  const warmupFinishHandledRef = useRef(false);

  // Active Countdown / Elapsed Interval (handles Warm-Up countdown, Set Elapsed, and Rest countdown)
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      if (inWarmup) {
        setWarmupLeft((prev) => {
          if (prev <= 1) return 0;
          if (prev <= 4) playTone('tick', soundEnabled);
          return prev - 1;
        });
      } else if (timerPhase === 'work') {
        setWorkElapsed((prev) => prev + 1);
      } else if (timerPhase === 'rest') {
        setRestLeft((prev) => {
          if (prev <= 1) return 0;
          if (prev <= 4) playTone('tick', soundEnabled);
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [inWarmup, soundEnabled, timerPhase, timerRunning]);

  useEffect(() => {
    if (timerRunning && inWarmup && warmupLeft <= 0 && !warmupFinishHandledRef.current) {
      warmupFinishHandledRef.current = true;
      playTone('complete', soundEnabled);
      finishWarmupAndStartWorkout(true);
    }
    if (!inWarmup || warmupLeft > 0) {
      warmupFinishHandledRef.current = false;
    }
  }, [finishWarmupAndStartWorkout, inWarmup, soundEnabled, timerRunning, warmupLeft]);

  useEffect(() => {
    if (
      timerRunning &&
      timerPhase === 'rest' &&
      !inWarmup &&
      restLeft <= 0 &&
      !restAdvanceHandledRef.current
    ) {
      restAdvanceHandledRef.current = true;
      playTone('complete', soundEnabled);
      advanceAfterRest();
    }
    if (timerPhase !== 'rest' || restLeft > 0) {
      restAdvanceHandledRef.current = false;
    }
  }, [advanceAfterRest, inWarmup, restLeft, soundEnabled, timerPhase, timerRunning]);

  const handleAdjustRest = (delta: number) => {
    const nextDur = Math.max(15, Math.min(240, restDuration + delta));
    setRestDuration(nextDur);
    setRestLeft((prev) => Math.max(15, Math.min(240, prev + delta)));
  };

  const handleAdjustWarmup = (delta: number) => {
    setWarmupLeft((prev) => Math.max(30, Math.min(600, prev + delta)));
  };

  // Start Today's Workout -> Starts Pre-Workout Warm-Up first unless already done today or user picked a later exercise
  const handleStartDayWorkout = () => {
    void fullscreen.enterFullscreen();
    wakeLock.retryWakeLock();
    const warmKey = `${getTodayISO()}:day${activeDay.dayNumber}`;
    const shouldStartWithWarmup =
      Boolean(activeDay.warmup) && inWarmup && !completedWarmupDays.includes(warmKey);
    setScreen('workout');
    setMusicMinimized(true);
    setTimerPhase('work');
    setWorkElapsed(0);
    if (shouldStartWithWarmup && activeDay.warmup) {
      setTimerRunning(false);
      playTone('demo', soundEnabled);
      speakCoach(
        `Day ${activeDay.dayNumber} Warm-Up ready. ${activeDay.warmup.title}. Press Start Warm-Up when ready.`,
        voiceEnabled,
      );
    } else {
      setInWarmup(false);
      setTimerRunning(true);
      playTone('work', soundEnabled);
      announceWorkoutStart(activeExercise, currentSet);
    }
  };

  const handleSaveDayFeedback = (feeling: WorkoutFeeling, note?: string) => {
    if (!completedDaySummary) {
      setFeedbackModalOpen(false);
      return;
    }
    const targetIds = getSessionTargetIds();
    const updated = completeWorkoutDayForProfiles(
      profiles,
      FIVE_DAY_PROGRAM,
      completedDaySummary.dayIndex,
      targetIds,
      new Date(),
      { feeling, note },
    );
    setProfiles(updated);
    setFeedbackModalOpen(false);
    setTimerRunning(false);
    setScreen('home');

    const nextIdx = activeDay.isOptional
      ? selectedProgramIndex
      : (selectedProgramIndex + 1) % FIVE_DAY_PROGRAM.filter((d) => !d.isOptional).length;
    selectDay(nextIdx);
  };

  const handleLogRest = (target: 'all' | string) => {
    const updated = logRestDayForProfiles(profiles, target);
    setProfiles(updated);
    setRestModalOpen(false);
    setStatusBanner('Rest day logged — your 5-day program sequence stayed intact!');
    speakCoach('Flexible rest day saved.', voiceEnabled);
  };

  const handleSessionStartChoice = (mode: 'together' | 'solo', profileId: string) => {
    setSessionMode(mode);
    setActiveProfileId(profileId);
    const chosen = profiles.find((p) => p.id === profileId) ?? profiles[0];
    selectDay(chosen.programCursor);
    setScreen('home');
  };

  // Register Samsung Tizen hardware remote keys once on mount
  useEffect(() => {
    registerTizenRemoteKeys();
  }, []);

  // Auto-focus primary CTA when changing views or opening dialogs so TV users never hunt for a cursor
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const root = shellRef.current;
      if (!root) return;
      const modal = root.querySelector<HTMLElement>('.modal-backdrop');
      focusPrimaryInContainer(modal ?? root);
    });
    return () => window.cancelAnimationFrame(id);
  }, [
    calendarModalOpen,
    feedbackModalOpen,
    logWeightsModalOpen,
    muscleModalOpen,
    pinStatus,
    profileModalOpen,
    restModalOpen,
    screen,
    weightModalOpen,
    workoutCelebration,
  ]);

  // Samsung TV Remote / D-Pad / Back / Color-Key Spatial Navigation
  useEffect(() => {
    const closeTopModalOrBack = () => {
      if (workoutCelebration) {
        setWorkoutCelebration(null);
        return true;
      }
      if (logWeightsModalOpen) {
        setLogWeightsModalOpen(false);
        return true;
      }
      if (feedbackModalOpen) {
        setFeedbackModalOpen(false);
        return true;
      }
      if (restModalOpen) {
        setRestModalOpen(false);
        return true;
      }
      if (profileModalOpen) {
        setProfileModalOpen(false);
        return true;
      }
      if (calendarModalOpen) {
        setCalendarModalOpen(false);
        return true;
      }
      if (muscleModalOpen) {
        setMuscleModalOpen(false);
        return true;
      }
      if (weightModalOpen) {
        setWeightModalOpen(false);
        return true;
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput = Boolean(
        target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName),
      );

      // Samsung TV Back (10009) or Escape
      if (e.keyCode === 10009 || e.key === 'Escape' || e.key === 'XF86Back') {
        if (pinStatus !== 'unlocked') return;
        e.preventDefault();
        if (closeTopModalOrBack()) return;
        if (screen === 'workout') {
          setTimerRunning(false);
          stopCoachSpeech();
          setScreen('home');
        } else if (screen === 'home') {
          setScreen('landing');
        }
        return;
      }

      if (isTextInput) return;

      const root = shellRef.current;
      if (!root) return;
      const modalBackdrop = root.querySelector<HTMLElement>('.modal-backdrop');
      const scopeContainer: ParentNode = modalBackdrop ?? root;

      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) ||
        [37, 38, 39, 40].includes(e.keyCode)
      ) {
        e.preventDefault();
        const dir: Direction =
          e.key === 'ArrowUp' || e.keyCode === 38
            ? 'up'
            : e.key === 'ArrowDown' || e.keyCode === 40
              ? 'down'
              : e.key === 'ArrowLeft' || e.keyCode === 37
                ? 'left'
                : 'right';
        const next = findNextSpatialFocusable(
          document.activeElement as HTMLElement | null,
          dir,
          scopeContainer,
        );
        next?.focus();
        return;
      }

      // Skip workout shortcuts while locked or any modal is open
      if (pinStatus !== 'unlocked' || modalBackdrop) return;

      if (screen === 'workout') {
        // ColorF1Green (404) or Play/Pause (10252 / 415): Start / Next Set
        if (e.keyCode === 404 || e.key === 'ColorF1Green' || e.key === 'MediaPlayPause' || e.keyCode === 10252 || e.keyCode === 415) {
          e.preventDefault();
          handleStartOrNextSet();
        } else if (e.keyCode === 406 || e.key === 'ColorF3Blue') {
          // ColorF3Blue (406): Complete Set / Finish Workout
          e.preventDefault();
          handleCompleteSetOrWorkout();
        } else if (e.keyCode === 405 || e.key === 'ColorF2Yellow' || e.keyCode === 19) {
          // ColorF2Yellow (405) or MediaPause (19): Pause / Rest
          e.preventDefault();
          handlePauseOrResume();
        } else if (e.keyCode === 403 || e.key === 'ColorF0Red' || e.keyCode === 413) {
          // ColorF0Red (403) or MediaStop (413): Stop / Reset
          e.preventDefault();
          handleStopAndReset();
        } else if (e.keyCode === 10233 || e.key === 'MediaTrackNext') {
          e.preventDefault();
          jumpToWorkoutIndex(exerciseIdx + 1);
        } else if (e.keyCode === 10232 || e.key === 'MediaTrackPrevious') {
          e.preventDefault();
          jumpToWorkoutIndex(exerciseIdx - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    calendarModalOpen,
    exerciseIdx,
    feedbackModalOpen,
    handleCompleteSetOrWorkout,
    handlePauseOrResume,
    handleStartOrNextSet,
    handleStopAndReset,
    logWeightsModalOpen,
    muscleModalOpen,
    pinStatus,
    profileModalOpen,
    restModalOpen,
    screen,
    weightModalOpen,
    workoutCelebration,
  ]);

  // Derived stats, streaks & mini calendar
  const streaks = useMemo(() => getStreaks(activeProfile), [activeProfile]);
  const miniCalDays = useMemo(() => getMiniCalendarDays(activeProfile, 12), [activeProfile]);
  const activeStats = getWeeklyStats(activeProfile);
  const p1Stats = getWeeklyStats(partnerAProfile);
  const p2Stats = getWeeklyStats(partnerBProfile);
  const weightCheckinStatus = isWeeklyWeightCheckinDue(partnerAProfile);

  const todayISO = getTodayISO();
  const completedTodayIds = useMemo(
    () =>
      new Set(
        exerciseLogs
          .filter(
            (l) =>
              l.dateISO === todayISO &&
              l.profileId === activeProfile.id &&
              l.setsCompleted >= l.setsTotal,
          )
          .map((l) => l.exerciseId),
      ),
    [activeProfile.id, exerciseLogs, todayISO],
  );
  const activeExerciseDoneToday = completedTodayIds.has(activeExercise.id);
  const activeDisplaySet =
    timerPhase === 'rest'
      ? Math.min(currentSet + 1, activeExercise.setsCount)
      : Math.min(currentSet, activeExercise.setsCount);
  const todayDoneCount = activeDayExercises.filter((ex) => completedTodayIds.has(ex.id)).length;
  const activeDayCalories = estimateDayCalories(
    activeDay,
    activeProfile.currentWeightKg,
    activeProfile.id,
  );
  const lastLoggedWeight = exerciseLogs.find(
    (l) => l.profileId === activeProfile.id && l.exerciseId === activeExercise.id && l.weightUsed,
  )?.weightUsed;

  const extractBaseWeight = (s: string) => s.split('(')[0].trim();
  const initialWeightsForModal = useMemo(() => {
    const getLastFor = (pid: string) =>
      exerciseLogs.find((l) => l.profileId === pid && l.exerciseId === activeExercise.id && l.weightUsed)
        ?.weightUsed;
    return {
      [partnerAProfile.id]:
        getLastFor(partnerAProfile.id) ?? extractBaseWeight(activeExercise.suggestedWeight),
      [partnerBProfile.id]:
        getLastFor(partnerBProfile.id) ?? extractBaseWeight(activeExercise.suggestedWeight),
    };
  }, [
    activeExercise.id,
    activeExercise.suggestedWeight,
    exerciseLogs,
    partnerAProfile.id,
    partnerBProfile.id,
  ]);

  const warmupDayKey = `${todayISO}:day${activeDay.dayNumber}`;
  const isWarmupDoneToday = completedWarmupDays.includes(warmupDayKey);
  const showingWarmup = Boolean(activeDay.warmup && inWarmup);

  useEffect(() => {
    if (screen === 'landing') {
      setSpotifyPlaying(false);
    }
  }, [screen]);

  const clockText = formatClock(nowDate);
  const dateText = formatDateLabel(nowDate);
  const equipTagText = formatEquipmentGroup(activeExercise.equipment);
  const anyModalOpen =
    restModalOpen ||
    profileModalOpen ||
    calendarModalOpen ||
    muscleModalOpen ||
    weightModalOpen ||
    feedbackModalOpen ||
    logWeightsModalOpen ||
    Boolean(workoutCelebration);

  if (pinStatus === 'checking') {
    return (
      <div ref={shellRef} className="tv-viewport pin-lock-viewport" aria-label="Checking TV Session">
        <div className="pin-lock-shell">
          <h1 className="pin-lock-title">Loading...</h1>
        </div>
      </div>
    );
  }

  if (pinStatus === 'locked') {
    return (
      <PinLockScreen
        householdId={householdId}
        offlineHint={pinOfflineHint}
        expiredNotice={pinExpiredNotice}
        containerRef={shellRef}
        onUnlocked={() => {
          const now = Date.now();
          lastActivityAtRef.current = now;
          lastLocalTouchAtRef.current = now;
          lastServerTouchAtRef.current = now;
          setPinExpiredNotice(false);
          setPinStatus('unlocked');
        }}
      />
    );
  }

  return (
    <div ref={shellRef} className={`tv-viewport ${anyModalOpen ? 'modal-active' : ''}`}>
      {/* PAGE 1: LANDING SCREEN (Always asks who is training on open) */}
      {screen === 'landing' && (
        <LandingScreen
          profiles={profiles}
          nextDay={activeDay}
          clockText={clockText}
          dateText={dateText}
          onSelectSession={handleSessionStartChoice}
          onOpenProfiles={() => setProfileModalOpen(true)}
          onLockPin={() => handleLockApp(false)}
        />
      )}

      {/* PAGE 2: CLEAN HOME HUB */}
      {screen === 'home' && (
        <div className="tv-screen" aria-label="MyGym TV Home Hub">
          <header className="top-bar">
            <div className="streak-group">
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => setScreen('landing')}
                title="Switch who is training"
              >
                Switch
              </button>
              <div className="streak-pill">
                <div className="streak-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2c.5 3.5-2 5.5-2 8.5 0 1.4 1 2.5 2.3 2.5 1.7 0 2.7-1.5 2.7-3.2 2.4 1.8 4 4.4 4 7.2A7 7 0 0 1 5 17c0-4.2 3.1-7.8 7-15z" />
                  </svg>
                </div>
                <div className="streak-meta">
                  <span className="streak-label">Daily</span>
                  <span className="streak-val">{streaks.dailyStreak}d</span>
                </div>
              </div>
              <div className="streak-pill">
                <div className="streak-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                    <path d="M4 22h16" />
                    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                  </svg>
                </div>
                <div className="streak-meta">
                  <span className="streak-label">Weekly</span>
                  <span className="streak-val">{streaks.weeklyStreak}w</span>
                </div>
              </div>
            </div>

            <div className="clock-pill" aria-live="off">
              <div className="clock-time">{clockText}</div>
              <div className="clock-date">{dateText}</div>
            </div>

            <div className="profile-group">
              {wakeLock.needsGesture && (
                <button
                  type="button"
                  className="wake-pill is-pending"
                  onClick={wakeLock.retryWakeLock}
                >
                  Tap: Keep Awake
                </button>
              )}
              {fullscreen.supported && (
                <button
                  type="button"
                  className="nav-step-btn"
                  onClick={() => {
                    void fullscreen.toggleFullscreen();
                  }}
                >
                  {fullscreen.isFullscreen ? 'Exit Full' : 'Full Screen'}
                </button>
              )}
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => setWeightModalOpen(true)}
              >
                {weightCheckinStatus.due && <span className="due-dot" />}
                Weigh-In
              </button>
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => setProfileModalOpen(true)}
              >
                Profiles
              </button>
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => handleLockApp(false)}
                title="Lock app with TV PIN"
              >
                Lock
              </button>
            </div>
          </header>

          <div className="home-main-grid">
            {/* Left Sidebar: Compact Calendar + Goals */}
            <aside className="side-col">
              <section className="panel" aria-label="Workout and Missed Day Calendar">
                <div className="panel-head">
                  <span className="panel-title">Calendar</span>
                  <button
                    type="button"
                    className="panel-link-btn"
                    onClick={() => setCalendarModalOpen(true)}
                  >
                    Full View
                  </button>
                </div>
                <div className="cal-grid">
                  {miniCalDays.map((tile) => (
                    <div
                      key={tile.dateISO}
                      className={`cal-tile ${tile.status}`}
                      title={`${tile.dateISO} · ${tile.status}`}
                    >
                      <span>{tile.dayNum}</span>
                    </div>
                  ))}
                </div>
                <div className="cal-legend">
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: 'var(--accent-sage)' }} />
                    Lift
                  </span>
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: 'var(--accent-blush)' }} />
                    Rest
                  </span>
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: 'var(--ink-muted)' }} />
                    Miss
                  </span>
                </div>
              </section>

              <section className="panel" aria-label="Goals">
                <div className="panel-head">
                  <span className="panel-title">
                    {sessionMode === 'together'
                      ? `${partnerAProfile.name} & ${partnerBProfile.name}`
                      : activeProfile.name}
                  </span>
                  <button
                    type="button"
                    className="panel-link-btn"
                    onClick={() => setMuscleModalOpen(true)}
                  >
                    Muscles
                  </button>
                </div>

                {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id ? (
                  <div className="home-goals-stack">
                    <div className="home-goal-row">
                      <span>{partnerAProfile.name}</span>
                      <strong>
                        {partnerAProfile.currentWeightKg} → {partnerAProfile.targetWeightKg} kg
                      </strong>
                    </div>
                    <div className="stat-bar">
                      <div
                        className="stat-bar-fill"
                        style={{
                          width: `${p1Stats.weightProgressPct}%`,
                          background: 'var(--btn-emerald)',
                        }}
                      />
                    </div>
                    <div className="home-goal-row">
                      <span>{partnerBProfile.name}</span>
                      <strong>
                        {p2Stats.workoutsLast7Days}/{partnerBProfile.weeklyTargetDays}d
                      </strong>
                    </div>
                    <div className="stat-bar">
                      <div
                        className="stat-bar-fill"
                        style={{
                          width: `${Math.max(12, (p2Stats.workoutsLast7Days / partnerBProfile.weeklyTargetDays) * 100)}%`,
                          background: 'var(--btn-blue)',
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="home-goals-stack">
                    <div className="home-goal-row">
                      <span>
                        {activeProfile.goalMode === 'lose_weight' ? 'Target' : 'Weekly'}
                      </span>
                      <strong>
                        {activeProfile.goalMode === 'lose_weight'
                          ? `${activeProfile.currentWeightKg} → ${activeProfile.targetWeightKg} kg`
                          : `${activeStats.workoutsLast7Days}/${activeProfile.weeklyTargetDays}d`}
                      </strong>
                    </div>
                    <div className="stat-bar">
                      <div
                        className="stat-bar-fill"
                        style={{
                          width: `${activeStats.weightProgressPct}%`,
                          background: 'var(--btn-emerald)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </section>
            </aside>

            {/* Right Hero: Today's Highlighted Session + Launch CTA */}
            <section className="home-hero-card" aria-label="Today's Workout Overview">
              <div className="home-hero-top">
                <div className="home-kicker-row">
                  <span className="day-kicker">
                    {activeDay.isOptional
                      ? 'Optional · Day 6'
                      : `Up Next · Day ${activeDay.dayNumber}`}
                  </span>
                </div>

                <h1 className="home-hero-title">
                  Day {activeDay.dayNumber}: {activeDay.shortTitle}
                </h1>

                <div className="workout-specs">
                  <span className="spec-pill highlight">
                    {activeDayExercises.length} Workouts
                  </span>
                  <span className="spec-pill">~{activeDay.estimatedMinutes} min</span>
                  <span className="spec-pill">~{activeDayCalories} kcal</span>
                  <span className="spec-pill">
                    {todayDoneCount}/{activeDayExercises.length} Done
                  </span>
                </div>
              </div>

              {statusBanner && <div className="home-banner-pill">{statusBanner}</div>}

              {/* Preview of Today's Warm-Up & Workouts */}
              <div className="home-workout-preview" aria-label="Workouts in today's session">
                {activeDay.warmup && (
                  <button
                    type="button"
                    className={`preview-chip ${inWarmup ? 'selected' : ''} ${
                      isWarmupDoneToday ? 'done' : ''
                    }`}
                    onClick={() => {
                      setInWarmup(true);
                      setExerciseIdx(0);
                    }}
                  >
                    <span className="preview-num">{isWarmupDoneToday ? '✓' : 'W'}</span>
                    <span className="preview-name">Warm-Up: {activeDay.warmup.title}</span>
                    <span className="preview-meta">{activeDay.warmup.durationMinutes} min</span>
                  </button>
                )}
                {activeDayExercises.map((ex, idx) => {
                  const done = completedTodayIds.has(ex.id);
                  const d6Meta = activeDay.isOptional ? day6Queue.items[idx] : undefined;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      className={`preview-chip ${!inWarmup && idx === exerciseIdx ? 'selected' : ''} ${
                        done ? 'done' : ''
                      }`}
                      onClick={() => {
                        setInWarmup(false);
                        setExerciseIdx(idx);
                      }}
                    >
                      <span className="preview-num">{done ? '✓' : idx + 1}</span>
                      <span className="preview-name">
                        {ex.name}
                        {d6Meta?.origin === 'missed'
                          ? ` (Missed Day ${d6Meta.sourceDayNumber})`
                          : ''}
                      </span>
                      <span className="preview-meta">
                        {ex.setsCount}×{ex.repsLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Giant Home Actions */}
              <div className="home-cta-row">
                <button
                  type="button"
                  className="action-btn btn-start home-start-btn"
                  data-tv-autofocus="true"
                  onClick={handleStartDayWorkout}
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                  <span>Start Day {activeDay.dayNumber} Workout</span>
                </button>

                <button
                  type="button"
                  className="action-btn btn-pause"
                  onClick={() => setRestModalOpen(true)}
                >
                  <span>Rest / Skip</span>
                </button>
              </div>
            </section>
          </div>

          {/* Flexible 6-Day Plan Selector Strip (ONLY on Home Hub) */}
          <div className="plan-strip" role="list" aria-label="Choose workout day">
            {rollingSlots.map((slot) => {
              const isSelected = slot.programIndex === selectedProgramIndex;
              return (
                <button
                  key={slot.day.id}
                  type="button"
                  className={`day-card ${isSelected ? 'active' : ''} ${
                    slot.isTodayLoggedRest ? 'skipped' : ''
                  }`}
                  onClick={() => selectDay(slot.programIndex)}
                >
                  <div className="day-row">
                    <span>
                      {slot.day.isOptional
                        ? 'Day 6 · Bonus'
                        : `Day ${slot.day.dayNumber} · ${slot.projectedDayName}`}
                    </span>
                    <span className="day-num-badge">
                      {slot.isTodayLoggedRest
                        ? 'Rest'
                        : slot.day.isOptional
                          ? 'Opt'
                          : slot.projectedDayNum}
                    </span>
                  </div>
                  <div className="day-focus">
                    {slot.isTodayLoggedRest
                      ? 'Rest Logged'
                      : slot.day.isOptional
                        ? day6Queue.missedCount > 0
                          ? `Missed (${day6Queue.missedCount}) + Bonus`
                          : 'Bonus HIIT & Sculpt'
                        : slot.day.shortTitle}
                  </div>
                  <div className="day-equip">
                    {slot.day.isOptional
                      ? `${day6Queue.missedCount} missed · ${day6Queue.optionalCount} bonus`
                      : `~${estimateDayCalories(slot.day, activeProfile.currentWeightKg, activeProfile.id)} kcal`}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PAGE 3: FOCUSED ACTIVE WORKOUT INTERFACE (Zero Clutter, 15-ft TV Readability) */}
      {screen === 'workout' && (
        <div className="tv-screen tv-workout-screen" aria-label="Active TV Workout Interface">
          {/* Top Bar */}
          <header className="top-bar">
            <div className="streak-group">
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => {
                  setTimerRunning(false);
                  stopCoachSpeech();
                  setScreen('home');
                }}
              >
                ← Home
              </button>
              <div className="streak-pill">
                <div className="streak-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2c.5 3.5-2 5.5-2 8.5 0 1.4 1 2.5 2.3 2.5 1.7 0 2.7-1.5 2.7-3.2 2.4 1.8 4 4.4 4 7.2A7 7 0 0 1 5 17c0-4.2 3.1-7.8 7-15z" />
                  </svg>
                </div>
                <div className="streak-meta">
                  <span className="streak-label">Daily</span>
                  <span className="streak-val">{streaks.dailyStreak}d</span>
                </div>
              </div>
              <div className="streak-pill">
                <div className="streak-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                    <path d="M4 22h16" />
                    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                  </svg>
                </div>
                <div className="streak-meta">
                  <span className="streak-label">Weekly</span>
                  <span className="streak-val">{streaks.weeklyStreak}w</span>
                </div>
              </div>
            </div>

            <div className="clock-pill" aria-live="off">
              <div className="clock-time">{clockText}</div>
              <div className="clock-date">{dateText}</div>
            </div>

            <div className="profile-group">
              {wakeLock.needsGesture && (
                <button
                  type="button"
                  className="wake-pill is-pending"
                  onClick={wakeLock.retryWakeLock}
                >
                  Tap: Keep Awake
                </button>
              )}
              {fullscreen.supported && (
                <button
                  type="button"
                  className="nav-step-btn"
                  onClick={() => {
                    void fullscreen.toggleFullscreen();
                  }}
                >
                  {fullscreen.isFullscreen ? 'Exit Full' : 'Full Screen'}
                </button>
              )}
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => setVoiceEnabled((v) => !v)}
              >
                {voiceEnabled ? 'Voice On' : 'Voice Off'}
              </button>
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => setSoundEnabled((s) => !s)}
              >
                {soundEnabled ? 'Chime On' : 'Muted'}
              </button>
            </div>
          </header>

          {/* Horizontal Workout Progress Breadcrumb Bar */}
          <nav className="progress-bar" aria-label="Today's Workout Progress">
            <button
              type="button"
              className="nav-step-btn"
              onClick={() => stepExercise(-1)}
              disabled={activeDay.warmup ? showingWarmup : exerciseIdx === 0}
            >
              ← Prev
            </button>

            <div className="breadcrumb-steps" role="tablist">
              {activeDay.warmup && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={showingWarmup}
                  className={`step-chip warmup-chip ${
                    showingWarmup ? 'active' : isWarmupDoneToday ? 'done' : ''
                  }`}
                  onClick={() => {
                    setTimerRunning(false);
                    setWarmupLeft((prev) =>
                      prev <= 0 ? activeDay.warmup!.durationSeconds : prev,
                    );
                    setInWarmup(true);
                  }}
                  title={activeDay.warmup.title}
                >
                  {isWarmupDoneToday && !showingWarmup ? (
                    <span className="step-check">✓</span>
                  ) : (
                    <span className="step-dot" />
                  )}
                  <span>Warm-Up</span>
                </button>
              )}

              {activeDayExercises.map((ex, idx) => {
                const isDone = completedTodayIds.has(ex.id);
                const isCurrent = !showingWarmup && idx === exerciseIdx;
                return (
                  <button
                    key={ex.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    className={`step-chip ${isCurrent ? 'active' : isDone ? 'done' : ''}`}
                    onClick={() => jumpToWorkoutIndex(idx)}
                    title={ex.name}
                  >
                    {isDone && !isCurrent ? (
                      <span className="step-check">✓</span>
                    ) : (
                      <span className="step-dot" />
                    )}
                    <span>
                      {idx + 1}. {ex.name.split('(')[0].trim()}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="nav-step-btn"
              onClick={() => stepExercise(1)}
              disabled={!showingWarmup && exerciseIdx >= activeDayExercises.length - 1}
            >
              Next →
            </button>
          </nav>

          {/* Main Focused Workout / Warm-Up Card */}
          <main className="workout-focus-stage">
            {showingWarmup && activeDay.warmup ? (
              <section className="workout-card" aria-label="Pre-Workout Warm-Up">
                <div className="workout-header">
                  <div className="workout-header-left">
                    <div className="day-kicker">
                      <span>
                        DAY {activeDay.dayNumber}: {activeDay.shortTitle.toUpperCase()} · PRE-WORKOUT WARM-UP
                      </span>
                      {isWarmupDoneToday && <span className="badge-done-today">Warmed Up ✓</span>}
                    </div>

                    <h1 className="workout-title">{activeDay.warmup.title}</h1>
                  </div>

                  <div className="turn-card" aria-live="polite">
                    <div className="turn-top">
                      <span className="turn-mode">Warm-Up</span>
                      <span className={`turn-timer ${timerRunning ? 'resting' : ''}`}>
                        {formatTimer(warmupLeft)}
                      </span>
                    </div>
                    <div className="turn-note-row">
                      <div className="rest-tweak-group">
                        <button
                          type="button"
                          className="tweak-btn"
                          onClick={() => handleAdjustWarmup(-30)}
                        >
                          -30s
                        </button>
                        <button
                          type="button"
                          className="tweak-btn"
                          onClick={() => handleAdjustWarmup(30)}
                        >
                          +30s
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <WarmupStage
                  warmup={activeDay.warmup}
                  warmupLeft={warmupLeft}
                  timerRunning={timerRunning}
                  isDoneToday={isWarmupDoneToday}
                />

                <div className="action-row three-btns">
                  <button
                    type="button"
                    className="action-btn btn-start"
                    data-tv-autofocus="true"
                    onClick={() => setTimerRunning((r) => !r)}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                      {timerRunning ? (
                        <>
                          <rect x="6" y="4" width="4" height="16" rx="1" />
                          <rect x="14" y="4" width="4" height="16" rx="1" />
                        </>
                      ) : (
                        <polygon points="6 4 20 12 6 20 6 4" />
                      )}
                    </svg>
                    <span>
                      {timerRunning
                        ? 'Pause Warm-Up'
                        : warmupLeft < activeDay.warmup.durationSeconds
                          ? 'Resume Warm-Up'
                          : 'Start Warm-Up'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="action-btn btn-complete"
                    onClick={() => finishWarmupAndStartWorkout(true)}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Start Workout 1 →</span>
                  </button>

                  <button
                    type="button"
                    className="action-btn btn-pause"
                    onClick={() => finishWarmupAndStartWorkout(false)}
                  >
                    <span>Skip Warm-Up →</span>
                  </button>
                </div>
              </section>
            ) : (
              <section className="workout-card">
                {/* Header: Highlighted Current Day + Big Workout Name + Turn/Rest Card */}
                <div className="workout-header">
                  <div className="workout-header-left">
                    <div className="day-kicker">
                      <span>
                        DAY {activeDay.dayNumber}: {activeDay.shortTitle.toUpperCase()} · WORKOUT{' '}
                        {exerciseIdx + 1} OF {activeDayExercises.length}
                      </span>
                      {activeDay6Entry && (
                        <span
                          className={
                            activeDay6Entry.origin === 'missed'
                              ? 'badge-catchup'
                              : 'badge-optional'
                          }
                        >
                          {activeDay6Entry.origin === 'missed'
                            ? `Catch-Up · Missed Day ${activeDay6Entry.sourceDayNumber}`
                            : 'Optional Bonus'}
                        </span>
                      )}
                      {activeExerciseDoneToday && (
                        <span className="badge-done-today">Done Today ✓</span>
                      )}
                    </div>

                    <h1 className="workout-title">{activeExercise.name}</h1>

                    <div className="workout-specs">
                      <span className="spec-pill highlight">
                        Set {activeDisplaySet} of {activeExercise.setsCount}
                      </span>
                      <span className="spec-pill">{activeExercise.repsLabel}</span>
                      <span className="spec-pill">
                        {lastLoggedWeight
                          ? `Last: ${lastLoggedWeight}`
                          : activeExercise.suggestedWeight}
                      </span>
                      <span className="spec-pill">{equipTagText}</span>
                    </div>
                  </div>

                  {/* Unified Together Turn Rotation & Rest Timer Card */}
                  <div className="turn-card" aria-live="polite">
                    <div className="turn-top">
                      <span className="turn-mode">
                        {timerPhase === 'rest'
                          ? 'Rest Countdown'
                          : timerRunning
                            ? 'Set Elapsed'
                            : sessionMode === 'together'
                              ? 'Together Mode'
                              : `${activeProfile.name} · Solo`}
                      </span>
                      <span
                        className={`turn-timer ${
                          timerPhase === 'rest' && timerRunning ? 'resting' : ''
                        }`}
                      >
                        {timerPhase === 'rest' ? formatTimer(restLeft) : formatTimer(workElapsed)}
                      </span>
                    </div>

                    {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id ? (
                      <>
                        <div className="turn-who">
                          <button
                            type="button"
                            className={`turn-badge ${activeTurnPartner === 'A' ? 'active-me' : ''}`}
                            onClick={() => setActiveTurnPartner('A')}
                          >
                            {partnerAProfile.name} ·{' '}
                            {activeTurnPartner === 'A' ? 'Active' : 'Next'}
                          </button>
                          <button
                            type="button"
                            className={`turn-badge ${activeTurnPartner === 'B' ? 'active-wife' : ''}`}
                            onClick={() => setActiveTurnPartner('B')}
                          >
                            {partnerBProfile.name} ·{' '}
                            {activeTurnPartner === 'B' ? 'Active' : 'Next'}
                          </button>
                        </div>
                        <div className="turn-note-row">
                          <span className="turn-note">Rest {formatTimer(restDuration)}</span>
                          <div className="rest-tweak-group">
                            <button
                              type="button"
                              className="tweak-btn"
                              onClick={() => handleAdjustRest(-15)}
                            >
                              -15s
                            </button>
                            <button
                              type="button"
                              className="tweak-btn"
                              onClick={() => handleAdjustRest(15)}
                            >
                              +15s
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="turn-note-row">
                        <span className="turn-note">Rest target: {formatTimer(restDuration)}</span>
                        <div className="rest-tweak-group">
                          <button
                            type="button"
                            className="tweak-btn"
                            onClick={() => handleAdjustRest(-15)}
                          >
                            -15s
                          </button>
                          <button
                            type="button"
                            className="tweak-btn"
                            onClick={() => handleAdjustRest(15)}
                          >
                            +15s
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Video + Muscle Map */}
                <ExerciseVideoGuide
                  exerciseName={activeExercise.name}
                  cue={activeExercise.cues[0]}
                  targetMuscles={activeExercise.targetMuscles}
                  videoId={activeExercise.youtubeFormVideoId}
                  setsCount={activeExercise.setsCount}
                  currentSet={activeDisplaySet}
                  exerciseDone={activeExerciseDoneToday}
                  spotifyPlaying={spotifyPlaying}
                  pausedByModal={anyModalOpen}
                />

                {/* Giant Color-Coded Action Buttons (15-ft TV Readability) */}
                <div
                  className={`action-row ${
                    activeDisplaySet < activeExercise.setsCount ? 'five-btns' : 'four-btns'
                  }`}
                >
                  <button
                    type="button"
                    className="action-btn btn-start"
                    data-tv-autofocus="true"
                    onClick={handleStartOrNextSet}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="6 4 20 12 6 20 6 4" />
                    </svg>
                    <span>
                      {timerPhase === 'rest'
                        ? `Start Set ${activeDisplaySet}`
                        : timerRunning
                          ? `Set ${activeDisplaySet} Active`
                          : workElapsed > 0
                            ? `Resume Set ${activeDisplaySet}`
                            : `Start Set ${activeDisplaySet}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="action-btn btn-complete"
                    onClick={handleCompleteSetOrWorkout}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>
                      {activeDisplaySet >= activeExercise.setsCount
                        ? 'Finish Workout & Log'
                        : `Complete Set ${activeDisplaySet}`}
                    </span>
                  </button>

                  {activeDisplaySet < activeExercise.setsCount && (
                    <button
                      type="button"
                      className="action-btn btn-finish-now"
                      onClick={handleFinishWholeWorkoutNow}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                        <polyline points="22 4 12 14.01 9 11.01" />
                      </svg>
                      <span>End Workout ✓</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="action-btn btn-pause"
                    onClick={handlePauseOrResume}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="4" width="4" height="16" rx="1" />
                      <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                    <span>{timerRunning ? 'Pause' : 'Rest Timer'}</span>
                  </button>

                  <button
                    type="button"
                    className="action-btn btn-stop"
                    onClick={handleStopAndReset}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="5" y="5" width="14" height="14" rx="2" />
                    </svg>
                    <span>Stop</span>
                  </button>
                </div>
              </section>
            )}
          </main>
        </div>
      )}

      {/* Floating Bottom-Right Minimizable Music Corner (visible on Home & Workout) */}
      {screen !== 'landing' && (
        <MediaHub
          householdId={householdId}
          activeApp={activeMediaApp}
          onSelectApp={setActiveMediaApp}
          mediaConfig={mediaConfig}
          onUpdateMediaConfig={(updater) => setMediaConfig((prev) => updater(prev))}
          spotifyBackendStatus={spotifyBackendStatus}
          onSpotifyBackendStatusChange={setSpotifyBackendStatus}
          onSpotifyPlayingChange={setSpotifyPlaying}
          minimized={musicMinimized}
          onSetMinimized={setMusicMinimized}
        />
      )}

      {/* Celebrations & Modals */}
      <CelebrationOverlay
        open={Boolean(workoutCelebration)}
        exerciseName={workoutCelebration?.exerciseName ?? ''}
        weightLabel={workoutCelebration?.weightLabel ?? ''}
        caloriesBurned={workoutCelebration?.caloriesBurned ?? 0}
        workoutNumber={workoutCelebration?.workoutNumber ?? 1}
        totalWorkouts={workoutCelebration?.totalWorkouts ?? activeDayExercises.length}
        nextExerciseName={workoutCelebration?.nextExerciseName}
        onContinue={handleCloseWorkoutCelebration}
      />

      <RestSkipModal
        open={restModalOpen}
        profiles={profiles}
        onLogRest={handleLogRest}
        onClose={() => setRestModalOpen(false)}
      />

      <ProfileSettingsModal
        open={profileModalOpen}
        profiles={profiles}
        activeProfileId={activeProfile.id}
        householdId={householdId}
        onChangeHouseholdId={(nextId) => {
          saveHouseholdId(nextId);
          setHouseholdId(nextId);
        }}
        onSaveProfile={(updated) =>
          setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
        }
        onAddProfile={(created) => setProfiles((prev) => [...prev, created])}
        onClose={() => setProfileModalOpen(false)}
      />

      <CalendarModal
        open={calendarModalOpen}
        profiles={profiles}
        program={FIVE_DAY_PROGRAM}
        onToggleDay={(profileId, dateISO, nextStatus, dayNumber, dayTitle) =>
          setProfiles((prev) =>
            setCalendarDayStatus(prev, profileId, dateISO, nextStatus, dayNumber, dayTitle),
          )
        }
        onClose={() => setCalendarModalOpen(false)}
      />

      <MuscleCoverageModal open={muscleModalOpen} onClose={() => setMuscleModalOpen(false)} />

      <WeightCheckinModal
        open={weightModalOpen}
        profiles={profiles}
        defaultProfileId={partnerAProfile.id}
        onLogWeight={(profileId, weightKg, note) => {
          setProfiles((prev) => logWeightCheckinForProfile(prev, profileId, weightKg, note));
          const who = profiles.find((p) => p.id === profileId)?.name ?? 'User';
          setStatusBanner(`${who} weekly weigh-in saved: ${weightKg.toFixed(1)} kg`);
          speakCoach(`Logged ${weightKg.toFixed(1)} kilograms for ${who}.`, voiceEnabled);
        }}
        onClose={() => setWeightModalOpen(false)}
      />

      <LogWorkoutWeightsModal
        open={logWeightsModalOpen}
        exercise={activeExercise}
        sessionMode={sessionMode}
        profiles={profiles}
        activeProfile={activeProfile}
        initialWeights={initialWeightsForModal}
        onSaveWeights={handleSaveExerciseWeights}
        onClose={() => setLogWeightsModalOpen(false)}
      />

      <WorkoutFeedbackModal
        open={feedbackModalOpen}
        dayNumber={completedDaySummary?.dayNumber ?? activeDay.dayNumber}
        dayTitle={completedDaySummary?.dayTitle ?? activeDay.shortTitle}
        exercisesDoneCount={completedDaySummary?.doneCount ?? todayDoneCount}
        exercisesTotalCount={completedDaySummary?.totalCount ?? activeDayExercises.length}
        caloriesEstimate={completedDaySummary?.calories ?? activeDayCalories}
        dailyStreak={streaks.dailyStreak}
        weeklyStreak={streaks.weeklyStreak}
        onSaveFeedback={handleSaveDayFeedback}
        onOpenCatchupDay6={() => {
          setFeedbackModalOpen(false);
          selectDay(FIVE_DAY_PROGRAM.length - 1);
          setScreen('workout');
        }}
        onClose={() => {
          setFeedbackModalOpen(false);
          setScreen('home');
        }}
      />
    </div>
  );
}

export default App;
