import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarModal } from './components/CalendarModal';
import { ExerciseVideoGuide } from './components/ExerciseVideoGuide';
import { LogWorkoutWeightsModal } from './components/LogWorkoutWeightsModal';
import { MediaHub } from './components/MediaHub';
import { DISPLAY_MUSCLE_LABELS } from './components/MuscleHighlightMap';
import { MuscleCoverageModal } from './components/MuscleCoverageModal';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RestSkipModal } from './components/RestSkipModal';
import { SessionStartModal } from './components/SessionStartModal';
import { WeightCheckinModal } from './components/WeightCheckinModal';
import { WorkoutFeedbackModal } from './components/WorkoutFeedbackModal';
import { EQUIPMENT_LABELS, FIVE_DAY_PROGRAM } from './data/program';
import {
  fetchCloudHouseholdState,
  pushCloudHouseholdState,
  pushExerciseCompletionLog,
  pushTrainingCheckpoint,
  type ActiveTrainingCheckpoint,
  type HouseholdCloudState,
  type MediaConfigState,
} from './lib/cloudSync';
import { findNextSpatialFocusable, type Direction } from './lib/remoteNav';
import { playTone, speakCoach, stopCoachSpeech } from './lib/sound';
import { completeSpotifyCallbackIfPresent } from './lib/spotifyAuth';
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
  getEquipmentOverlap,
  getRollingPlanSlots,
  getTodayISO,
  getWeeklyStats,
  isWeeklyWeightCheckinDue,
  logRestDayForProfiles,
  logWeightCheckinForProfile,
  setCalendarDayStatus,
} from './lib/workoutEngine';
import type {
  ExerciseCompletionLog,
  GuideMode,
  MediaAppKey,
  SessionMode,
  TimerPhase,
  UserProfile,
  WorkoutFeeling,
} from './types/gym';

function formatClock(now: Date): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatTimer(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function formatEquipmentGroup(equipment: Array<keyof typeof EQUIPMENT_LABELS>): string {
  const hasBench = equipment.includes('bench');
  const hasBarbell = equipment.includes('barbell');
  if (hasBench && hasBarbell) {
    const rest = equipment
      .filter((e) => e !== 'bench' && e !== 'barbell')
      .map((e) => EQUIPMENT_LABELS[e]);
    return ['Barbell + Bench Stand', ...rest].join(' · ');
  }
  return equipment.map((eq) => EQUIPMENT_LABELS[eq] ?? eq).join(' · ');
}

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);
  const [householdId, setHouseholdId] = useState<string>(() => getHouseholdId());

  const [profiles, setProfiles] = useState<UserProfile[]>(initial.profiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(initial.activeProfileId);
  const [sessionMode, setSessionMode] = useState<SessionMode>(initial.sessionMode);
  const [activeMediaApp, setActiveMediaApp] = useState<MediaAppKey>(initial.activeMediaApp);
  const [mediaConfig, setMediaConfig] = useState<MediaConfigState>(initial.mediaConfig);
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseCompletionLog[]>(
    initial.exerciseLogs ?? [],
  );
  const [soundEnabled, setSoundEnabled] = useState(initial.soundEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(initial.voiceEnabled);
  const [oledShiftEnabled, setOledShiftEnabled] = useState(initial.oledShiftEnabled);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const partnerAProfile = profiles[0];
  const partnerBProfile = profiles[1] ?? profiles[0];

  // Active Training Session State (persisted in real-time to Cloudflare DO + localStorage)
  const [sessionChosen, setSessionChosen] = useState<boolean>(
    initial.activeTraining.sessionChosen,
  );
  const [selectedProgramIndex, setSelectedProgramIndex] = useState<number>(
    initial.activeTraining.selectedProgramIndex,
  );
  const [exerciseIdx, setExerciseIdx] = useState<number>(initial.activeTraining.exerciseIdx);
  const [currentSet, setCurrentSet] = useState<number>(initial.activeTraining.currentSet);
  const [guideMode, setGuideMode] = useState<GuideMode>(
    (initial.activeTraining.guideMode as string) === 'demo'
      ? 'video'
      : initial.activeTraining.guideMode,
  );
  const [selectedPartner, setSelectedPartner] = useState<'A' | 'B'>('A');
  const [stageFullscreen, setStageFullscreen] = useState<boolean>(
    initial.activeTraining.stageFullscreen,
  );

  // Modals (do NOT re-open SessionStartModal when resuming a chosen session after refresh!)
  const [sessionModalOpen, setSessionModalOpen] = useState(!initial.activeTraining.sessionChosen);
  const [restModalOpen, setRestModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [muscleModalOpen, setMuscleModalOpen] = useState(false);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [logWeightsModalOpen, setLogWeightsModalOpen] = useState(false);
  const [pendingRestAfterWeightLog, setPendingRestAfterWeightLog] = useState(false);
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

  useEffect(() => {
    setSelectedPartner('A');
  }, [activeExercise.id]);

  const [demoLeft, setDemoLeft] = useState(initial.activeTraining.demoLeft);
  const [workElapsed, setWorkElapsed] = useState(initial.activeTraining.workElapsed ?? 0);
  const [restDuration, setRestDuration] = useState(initial.activeTraining.restDuration);
  const [restLeft, setRestLeft] = useState(initial.activeTraining.restLeft);
  const [timerPhase, setTimerPhase] = useState<TimerPhase>(initial.activeTraining.timerPhase);
  const [timerRunning, setTimerRunning] = useState(false);

  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [statusBanner, setStatusBanner] = useState<string | null>(
    initial.activeTraining.sessionChosen
      ? `Resumed Day ${activeDay.dayNumber} · Workout ${exerciseIdx + 1} · Set ${initial.activeTraining.currentSet}`
      : null,
  );
  const [cloudStatus, setCloudStatus] = useState<'synced' | 'syncing' | 'offline'>('syncing');
  const cloudHydratedRef = useRef(false);
  const suppressCloudPushRef = useRef(false);
  const shellRef = useRef<HTMLDivElement | null>(null);

  const buildCheckpoint = useCallback(
    (): ActiveTrainingCheckpoint => ({
      sessionChosen,
      selectedProgramIndex,
      exerciseIdx,
      currentSet,
      guideMode,
      timerPhase,
      demoLeft,
      workElapsed,
      restLeft,
      restDuration,
      timerRunning,
      stageFullscreen,
      updatedAt: new Date().toISOString(),
    }),
    [
      currentSet,
      demoLeft,
      exerciseIdx,
      guideMode,
      restDuration,
      restLeft,
      selectedProgramIndex,
      sessionChosen,
      stageFullscreen,
      timerPhase,
      timerRunning,
      workElapsed,
    ],
  );

  const buildFullState = useCallback(
    (): HouseholdCloudState => ({
      profiles,
      activeProfileId,
      sessionMode,
      activeMediaApp,
      soundEnabled,
      voiceEnabled,
      oledShiftEnabled,
      activeTraining: buildCheckpoint(),
      mediaConfig,
      exerciseLogs,
      updatedAt: new Date().toISOString(),
    }),
    [
      activeMediaApp,
      activeProfileId,
      buildCheckpoint,
      exerciseLogs,
      mediaConfig,
      oledShiftEnabled,
      profiles,
      sessionMode,
      soundEnabled,
      voiceEnabled,
    ],
  );

  const applyRemoteState = useCallback((cloud: HouseholdCloudState) => {
    suppressCloudPushRef.current = true;
    setProfiles(cloud.profiles);
    setActiveProfileId(cloud.activeProfileId);
    setSessionMode(cloud.sessionMode);
    setActiveMediaApp(cloud.activeMediaApp);
    setSoundEnabled(cloud.soundEnabled);
    setVoiceEnabled(cloud.voiceEnabled);
    setOledShiftEnabled(cloud.oledShiftEnabled);
    setMediaConfig(cloud.mediaConfig ?? { customMusicEmbeds: {}, savedLibrary: [] });
    if (Array.isArray(cloud.exerciseLogs)) {
      setExerciseLogs(cloud.exerciseLogs);
    }

    const cp = cloud.activeTraining;
    if (cp) {
      setSessionChosen(cp.sessionChosen);
      setSessionModalOpen(!cp.sessionChosen);
      setSelectedProgramIndex(cp.selectedProgramIndex);
      setExerciseIdx(cp.exerciseIdx);
      setCurrentSet(cp.currentSet);
      setGuideMode(
        (cp.guideMode as string) === 'demo' ? 'video' : cp.guideMode,
      );
      setTimerPhase(cp.timerPhase);
      setDemoLeft(cp.demoLeft);
      setWorkElapsed(cp.workElapsed ?? 0);
      setRestLeft(cp.restLeft);
      setRestDuration(cp.restDuration);
      setStageFullscreen(cp.stageFullscreen);
    }
    savePersistedState(cloud);
    window.setTimeout(() => {
      suppressCloudPushRef.current = false;
    }, 50);
  }, []);

  // 1. Initial Cloudflare Durable Object hydration + Spotify PKCE callback completion + WebSocket sync
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;

    const initCloud = async () => {
      const cloud = await fetchCloudHouseholdState(householdId);
      if (!active) return;

      if (cloud) {
        applyRemoteState(cloud);
        setCloudStatus('synced');
      } else {
        // Seed DO on first visit with current local state
        const ok = await pushCloudHouseholdState(householdId, buildFullState());
        if (active) setCloudStatus(ok ? 'synced' : 'offline');
      }
      cloudHydratedRef.current = true;

      // Check Spotify OAuth PKCE callback if returning from accounts.spotify.com
      try {
        const spAccount = await completeSpotifyCallbackIfPresent();
        if (spAccount && active) {
          setMediaConfig((prev) => ({
            ...prev,
            spotify: spAccount,
          }));
          setActiveMediaApp('spotify');
          setStatusBanner(`Spotify connected: ${spAccount.displayName}`);
        }
      } catch (err) {
        if (active) {
          setStatusBanner(err instanceof Error ? err.message : 'Spotify login failed');
        }
      }

      // Connect real-time WebSocket to Cloudflare Durable Object
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(
          `${proto}//${window.location.host}/api/ws?household=${encodeURIComponent(householdId)}`,
        );
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as {
              type?: string;
              data?: HouseholdCloudState;
            };
            if (msg.type === 'state' && msg.data && active) {
              // Only sync if newer than our local write
              setCloudStatus('synced');
            }
          } catch {
            // ignore
          }
        };
      } catch {
        // fallback gracefully to HTTP sync
      }
    };

    void initCloud();
    return () => {
      active = false;
      ws?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);

  // 2. Always persist immediately to localStorage AND sync structural/calendar/profile updates to Cloudflare DO
  useEffect(() => {
    const full = buildFullState();
    savePersistedState(full);
    if (!cloudHydratedRef.current || suppressCloudPushRef.current) return;

    setCloudStatus('syncing');
    const timer = window.setTimeout(() => {
      void pushCloudHouseholdState(householdId, full).then((ok) => {
        setCloudStatus(ok ? 'synced' : 'offline');
      });
    }, 180);
    return () => window.clearTimeout(timer);
    // Intentionally excludes per-second timer ticks (handled by lightweight checkpoint below)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    profiles,
    activeProfileId,
    sessionMode,
    activeMediaApp,
    mediaConfig,
    exerciseLogs,
    soundEnabled,
    voiceEnabled,
    oledShiftEnabled,
    sessionChosen,
    selectedProgramIndex,
    exerciseIdx,
    currentSet,
    guideMode,
    timerPhase,
    stageFullscreen,
    householdId,
  ]);

  // 3. Flush active timer checkpoint in real time every 2s while running + on pagehide/beforeunload
  useEffect(() => {
    const cp = buildCheckpoint();
    savePersistedState(buildFullState());

    const handleUnload = () => {
      pushTrainingCheckpoint(householdId, cp, true);
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    let intervalId: number | undefined;
    if (timerRunning) {
      intervalId = window.setInterval(() => {
        pushTrainingCheckpoint(householdId, buildCheckpoint(), false);
      }, 2000);
    }

    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [buildCheckpoint, buildFullState, householdId, timerRunning]);

  useEffect(() => {
    if (!statusBanner) return;
    const t = window.setTimeout(() => setStatusBanner(null), 4500);
    return () => window.clearTimeout(t);
  }, [statusBanner]);

  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  const announceExerciseDemo = useCallback(
    (ex = activeExercise) => {
      if (sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id) {
        speakCoach(
          `Watch form demo for ${ex.name}. ${partnerAProfile.name}: ${ex.partnerA.exerciseName}, ${ex.partnerA.reps}, suggested ${ex.partnerA.suggestedWeight}. ${partnerBProfile.name}: ${ex.partnerB.exerciseName}, ${ex.partnerB.reps}, suggested ${ex.partnerB.suggestedWeight}.`,
          voiceEnabled,
        );
      } else {
        speakCoach(
          `Watch form demo for ${ex.name}. ${ex.setsCount} sets of ${ex.repsLabel}, suggested ${ex.suggestedWeight}.`,
          voiceEnabled,
        );
      }
    },
    [
      activeExercise,
      partnerAProfile.id,
      partnerAProfile.name,
      partnerBProfile.id,
      partnerBProfile.name,
      sessionMode,
      voiceEnabled,
    ],
  );

  const syncExerciseTimers = useCallback((demoSec: number, restSec: number) => {
    setTimerRunning(false);
    setTimerPhase('demo');
    setDemoLeft(demoSec);
    setWorkElapsed(0);
    setRestDuration(restSec);
    setRestLeft(restSec);
  }, []);

  const advanceAfterRest = useCallback(() => {
    if (currentSet < activeExercise.setsCount) {
      const nextSet = currentSet + 1;
      setCurrentSet(nextSet);
      setWorkElapsed(0);
      setRestLeft(restDuration);
      setTimerPhase('work');
      setTimerRunning(false);
      playTone('work', soundEnabled);
      speakCoach(
        `Rest complete. Ready for Set ${nextSet} of ${activeExercise.setsCount}. Click Start Set when ready.`,
        voiceEnabled,
      );
    } else {
      const len = activeDayExercises.length;
      const nextIdx = (exerciseIdx + 1) % len;
      const nextEx = activeDayExercises[nextIdx];
      setExerciseIdx(nextIdx);
      setCurrentSet(1);
      setDemoLeft(nextEx.demoSeconds);
      setWorkElapsed(0);
      setRestDuration(nextEx.restSeconds);
      setRestLeft(nextEx.restSeconds);
      setTimerPhase('demo');
      setTimerRunning(false);
      playTone('complete', soundEnabled);
      speakCoach(`All sets done! Next workout: ${nextEx.name}.`, voiceEnabled);
    }
  }, [
    activeDayExercises,
    activeExercise.setsCount,
    currentSet,
    exerciseIdx,
    restDuration,
    soundEnabled,
    voiceEnabled,
  ]);

  // Countdown tick for Demo (10s) and adjustable Relax/Rest countdown; Work counts up at user's own pace
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      if (timerPhase === 'demo') {
        setDemoLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          playTone('work', soundEnabled);
          speakCoach(
            `Start your ${activeExercise.repsLabel}! Click Done Set when finished.`,
            voiceEnabled,
          );
          setWorkElapsed(0);
          setTimerPhase('work');
          return 0;
        });
      } else if (timerPhase === 'work') {
        setWorkElapsed((prev) => prev + 1);
      } else {
        setRestLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          advanceAfterRest();
          return restDuration;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    activeExercise.repsLabel,
    advanceAfterRest,
    restDuration,
    soundEnabled,
    timerPhase,
    timerRunning,
    voiceEnabled,
  ]);

  const selectDay = (programIdx: number) => {
    const targetDay = FIVE_DAY_PROGRAM[programIdx] ?? FIVE_DAY_PROGRAM[0];
    const targetExercises =
      targetDay.isOptional && day6Queue.items.length > 0
        ? day6Queue.items.map((i) => i.exercise)
        : targetDay.exercises;
    const firstEx = targetExercises[0];
    setSelectedProgramIndex(programIdx);
    setExerciseIdx(0);
    setCurrentSet(1);
    setStageFullscreen(false);
    stopCoachSpeech();
    syncExerciseTimers(firstEx.demoSeconds, firstEx.restSeconds);
  };

  const stepExercise = (delta: number) => {
    const len = activeDayExercises.length;
    const nextIdx = (exerciseIdx + delta + len) % len;
    const nextEx = activeDayExercises[nextIdx];
    setExerciseIdx(nextIdx);
    setCurrentSet(1);

    if (timerRunning) {
      setTimerPhase('demo');
      setDemoLeft(nextEx.demoSeconds);
      setWorkElapsed(0);
      setRestDuration(nextEx.restSeconds);
      setRestLeft(nextEx.restSeconds);
      if (guideMode === 'photo') setGuideMode('video');
      setStageFullscreen(true);
      playTone('demo', soundEnabled);
      announceExerciseDemo(nextEx);
    } else {
      syncExerciseTimers(nextEx.demoSeconds, nextEx.restSeconds);
    }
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
    ) => {
      const todayISO = getTodayISO();
      const targetIds = getSessionTargetIds();
      const nowIso = new Date().toISOString();
      const elapsed = Math.max(1, workElapsed);

      const newLogs: ExerciseCompletionLog[] = targetIds.map((pid) => {
        const prof = profiles.find((p) => p.id === pid) ?? activeProfile;
        const role: 'solo' | 'A' | 'B' =
          sessionMode === 'together' ? (pid === partnerBProfile.id ? 'B' : 'A') : 'solo';
        const cals = estimateExerciseCalories(activeExercise, prof.currentWeightKg, role);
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

      // Check if finishing this exercise completes all exercises in today's workout day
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
          setFeedbackModalOpen(true);
        }
      }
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
      partnerBProfile.id,
      profiles,
      selectedProgramIndex,
      sessionMode,
      workElapsed,
    ],
  );

  const handleDoneSet = useCallback(() => {
    setSessionChosen(true);
    const finishedExercise = currentSet >= activeExercise.setsCount;

    if (finishedExercise) {
      // Prompt user to pick/confirm weights used on the final set before marking workout Done
      setTimerRunning(false);
      setStageFullscreen(false);
      setPendingRestAfterWeightLog(true);
      setLogWeightsModalOpen(true);
      return;
    }

    persistCompletedExercise(currentSet, false);
    setTimerPhase('rest');
    setRestLeft(restDuration);
    setTimerRunning(true);
    setStageFullscreen(false);
    playTone('rest', soundEnabled);
    speakCoach(`Set ${currentSet} saved! Rest for ${restDuration} seconds.`, voiceEnabled);
  }, [
    activeExercise.setsCount,
    currentSet,
    persistCompletedExercise,
    restDuration,
    soundEnabled,
    voiceEnabled,
  ]);

  const handleDoneWorkoutNow = useCallback(() => {
    setSessionChosen(true);
    setTimerRunning(false);
    setStageFullscreen(false);
    setPendingRestAfterWeightLog(false);
    setLogWeightsModalOpen(true);
  }, []);

  const handleSaveExerciseWeights = useCallback(
    (weightsByProfileId: Record<string, string>) => {
      persistCompletedExercise(activeExercise.setsCount, true, weightsByProfileId);
      setLogWeightsModalOpen(false);
      setStatusBanner(`${activeExercise.name} marked Done (${Object.values(weightsByProfileId).join(' / ')})`);

      if (pendingRestAfterWeightLog) {
        setTimerPhase('rest');
        setRestLeft(restDuration);
        setTimerRunning(true);
        playTone('rest', soundEnabled);
        speakCoach(
          `${activeExercise.name} marked done! Rest for ${restDuration} seconds.`,
          voiceEnabled,
        );
      } else {
        playTone('complete', soundEnabled);
        speakCoach(`${activeExercise.name} marked done!`, voiceEnabled);
        const len = activeDayExercises.length;
        if (exerciseIdx + 1 < len) {
          const nextEx = activeDayExercises[exerciseIdx + 1];
          setExerciseIdx(exerciseIdx + 1);
          setCurrentSet(1);
          syncExerciseTimers(nextEx.demoSeconds, nextEx.restSeconds);
        }
      }
      setPendingRestAfterWeightLog(false);
    },
    [
      activeDayExercises,
      activeExercise.name,
      activeExercise.setsCount,
      exerciseIdx,
      pendingRestAfterWeightLog,
      persistCompletedExercise,
      restDuration,
      soundEnabled,
      syncExerciseTimers,
      voiceEnabled,
    ],
  );

  const handlePrimaryAction = useCallback(() => {
    setSessionChosen(true);

    if (timerRunning && timerPhase === 'demo') {
      // Skip remaining demo straight into lifting
      setDemoLeft(0);
      setWorkElapsed(0);
      setTimerPhase('work');
      playTone('work', soundEnabled);
      speakCoach(
        `Start your ${activeExercise.repsLabel}. Click Done Set when finished.`,
        voiceEnabled,
      );
      return;
    }

    if (timerRunning && timerPhase === 'work') {
      handleDoneSet();
      return;
    }

    if (timerPhase === 'rest') {
      // Skip rest -> advance to next set and open fullscreen ready
      advanceAfterRest();
      return;
    }

    // Idle / Ready -> Start Set (show demo first if Set 1 & demoLeft > 0, else go straight to lifting)
    if (guideMode === 'photo') {
      setGuideMode('video');
    }
    setStageFullscreen(true);
    setTimerRunning(true);
    if (timerPhase === 'demo' && demoLeft > 0 && currentSet === 1) {
      playTone('demo', soundEnabled);
      announceExerciseDemo(activeExercise);
    } else {
      setTimerPhase('work');
      setWorkElapsed(0);
      playTone('work', soundEnabled);
      speakCoach(
        `Set ${currentSet}. ${activeExercise.repsLabel}. Click Done Set when finished.`,
        voiceEnabled,
      );
    }
  }, [
    activeExercise,
    advanceAfterRest,
    announceExerciseDemo,
    currentSet,
    demoLeft,
    guideMode,
    handleDoneSet,
    soundEnabled,
    timerPhase,
    timerRunning,
    voiceEnabled,
  ]);

  const handleResetTimers = () => {
    stopCoachSpeech();
    setStageFullscreen(false);
    syncExerciseTimers(activeExercise.demoSeconds, activeExercise.restSeconds);
  };

  const handleAdjustRest = (delta: number) => {
    const next = Math.max(15, Math.min(300, restDuration + delta));
    setRestDuration(next);
    if (!timerRunning || timerPhase !== 'rest') {
      setRestLeft(next);
    } else {
      setRestLeft((prev) => Math.max(5, prev + delta));
    }
  };

  const handleSessionStartChoice = (mode: SessionMode, profileId?: string) => {
    setSessionMode(mode);
    setSessionChosen(true);
    if (profileId) {
      setActiveProfileId(profileId);
      const chosen = profiles.find((p) => p.id === profileId);
      if (chosen) {
        selectDay(chosen.programCursor);
      }
    }
    setSessionModalOpen(false);
  };

  const handleLogRest = (target: 'all' | string) => {
    setProfiles((prev) => logRestDayForProfiles(prev, target));
    setRestModalOpen(false);
    const label =
      target === 'all'
        ? 'Household rest day saved to Cloudflare'
        : `${profiles.find((p) => p.id === target)?.name ?? 'User'} rest day saved`;
    setStatusBanner(label);
  };

  const handleCompleteDay = () => {
    const targetIds = getSessionTargetIds();

    const updated = completeWorkoutDayForProfiles(
      profiles,
      FIVE_DAY_PROGRAM,
      selectedProgramIndex,
      targetIds,
    );
    setProfiles(updated);
    playTone('complete', soundEnabled);
    speakCoach(`Day ${activeDay.dayNumber} completed and saved. Great session!`, voiceEnabled);

    const dayCals = estimateDayCalories(
      activeDay,
      activeProfile.currentWeightKg,
      activeProfile.id,
    );
    setCompletedDaySummary({
      dayIndex: selectedProgramIndex,
      dayNumber: activeDay.dayNumber,
      dayTitle: activeDay.shortTitle,
      doneCount: activeDay.exercises.length,
      totalCount: activeDay.exercises.length,
      calories: dayCals,
    });
    setFeedbackModalOpen(true);

    const coreCount = FIVE_DAY_PROGRAM.filter((d) => !d.isOptional).length;
    const nextIdx = activeDay.isOptional
      ? activeProfile.programCursor
      : (selectedProgramIndex + 1) % coreCount;
    selectDay(nextIdx);
    setStatusBanner(`Day ${activeDay.dayNumber} (${activeDay.shortTitle}) marked Done`);
  };

  const handleSaveWorkoutFeedback = (feeling: WorkoutFeeling, note?: string) => {
    if (completedDaySummary) {
      const targetIds = getSessionTargetIds();
      setProfiles((prev) =>
        completeWorkoutDayForProfiles(
          prev,
          FIVE_DAY_PROGRAM,
          completedDaySummary.dayIndex,
          targetIds,
          new Date(),
          { feeling, note },
        ),
      );
      setStatusBanner(`Day ${completedDaySummary.dayNumber} feedback saved (${feeling.replace('_', ' ')})`);
    }
    setFeedbackModalOpen(false);
  };

  const rollingSlots = useMemo(
    () => getRollingPlanSlots(FIVE_DAY_PROGRAM, activeProfile),
    [activeProfile],
  );

  const partnerOverlap = getEquipmentOverlap(
    activeExercise.partnerA.equipment,
    activeExercise.partnerB.equipment,
  );

  // Samsung TV Remote / Keyboard 2D Spatial Navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT') return;
        if (calendarModalOpen) {
          setCalendarModalOpen(false);
          return;
        }
        if (muscleModalOpen) {
          setMuscleModalOpen(false);
          return;
        }
        if (weightModalOpen) {
          setWeightModalOpen(false);
          return;
        }
        if (feedbackModalOpen) {
          setFeedbackModalOpen(false);
          return;
        }
        if (logWeightsModalOpen) {
          setLogWeightsModalOpen(false);
          return;
        }
        if (restModalOpen) {
          setRestModalOpen(false);
          return;
        }
        if (profileModalOpen) {
          setProfileModalOpen(false);
          return;
        }
        if (sessionModalOpen) {
          setSessionModalOpen(false);
          return;
        }
        if (stageFullscreen) {
          setStageFullscreen(false);
          return;
        }
      }

      if (
        e.key === ' ' ||
        e.key === 'MediaPlayPause' ||
        e.key === 'MediaPlay' ||
        e.key === 'MediaPause'
      ) {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'BUTTON') {
          e.preventDefault();
          handlePrimaryAction();
          return;
        }
      }

      const dirMap: Record<string, Direction | undefined> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };
      const dir = dirMap[e.key];
      if (!dir) return;

      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'INPUT' && (dir === 'left' || dir === 'right')) return;

      e.preventDefault();
      const modalRoot = document.querySelector<HTMLElement>('.modal-backdrop');
      const scope: ParentNode = modalRoot ?? shellRef.current ?? document;
      const next = findNextSpatialFocusable(
        document.activeElement as HTMLElement | null,
        dir,
        scope,
      );
      if (next) next.focus();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    calendarModalOpen,
    feedbackModalOpen,
    handlePrimaryAction,
    logWeightsModalOpen,
    muscleModalOpen,
    profileModalOpen,
    restModalOpen,
    sessionModalOpen,
    stageFullscreen,
    weightModalOpen,
  ]);

  const activeStats = getWeeklyStats(activeProfile);
  const p1Stats = getWeeklyStats(partnerAProfile);
  const p2Stats = getWeeklyStats(partnerBProfile);

  const equipTagText = formatEquipmentGroup(activeExercise.equipment);
  const activeDayCalories = estimateDayCalories(
    activeDay,
    activeProfile.currentWeightKg,
    activeProfile.id,
  );
  const activeExerciseCalories = estimateExerciseCalories(
    activeExercise,
    activeProfile.currentWeightKg,
    sessionMode === 'together'
      ? activeProfile.id === partnerBProfile.id
        ? 'B'
        : 'A'
      : 'solo',
  );
  const partnerACalories = estimateExerciseCalories(
    activeExercise,
    partnerAProfile.currentWeightKg,
    'A',
  );
  const partnerBCalories = estimateExerciseCalories(
    activeExercise,
    partnerBProfile.currentWeightKg,
    'B',
  );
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
  const todayDoneCount = activeDayExercises.filter((ex) => completedTodayIds.has(ex.id)).length;

  const getLastWeightUsed = (profileId: string): string | undefined =>
    exerciseLogs.find(
      (l) => l.profileId === profileId && l.exerciseId === activeExercise.id && l.weightUsed,
    )?.weightUsed;

  const partnerALastWeight = getLastWeightUsed(partnerAProfile.id);
  const partnerBLastWeight = getLastWeightUsed(partnerBProfile.id);

  const initialWeightsForModal = useMemo(() => {
    const extractBase = (s: string) => s.split('(')[0].trim();
    return {
      [partnerAProfile.id]:
        partnerALastWeight ??
        extractBase(
          sessionMode === 'together'
            ? activeExercise.partnerA.suggestedWeight
            : activeExercise.suggestedWeight,
        ),
      [partnerBProfile.id]:
        partnerBLastWeight ?? extractBase(activeExercise.partnerB.suggestedWeight),
    };
  }, [
    activeExercise.partnerA.suggestedWeight,
    activeExercise.partnerB.suggestedWeight,
    activeExercise.suggestedWeight,
    partnerALastWeight,
    partnerAProfile.id,
    partnerBLastWeight,
    partnerBProfile.id,
    sessionMode,
  ]);

  const anyModalOpen =
    sessionModalOpen ||
    restModalOpen ||
    profileModalOpen ||
    calendarModalOpen ||
    muscleModalOpen ||
    weightModalOpen ||
    feedbackModalOpen ||
    logWeightsModalOpen;

  return (
    <div
      ref={shellRef}
      className={`tv-shell ${oledShiftEnabled ? 'oled-shift' : ''} ${
        anyModalOpen ? 'modal-active' : ''
      } ${stageFullscreen ? 'stage-fullscreen' : ''}`}
    >
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark">MyGym TV</div>

          <div className="profile-group" role="group" aria-label="User Profiles">
            {profiles.map((p) => (
              <button
                key={p.id}
                className={`profile-chip ${activeProfile.id === p.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveProfileId(p.id);
                  if (sessionMode === 'solo') {
                    selectDay(p.programCursor);
                  }
                }}
              >
                <img src={p.avatarUrl} alt={p.name} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>

          <div className="mode-toggle" role="group" aria-label="Session Mode">
            <button
              className={`mode-btn ${sessionMode === 'together' ? 'active' : ''}`}
              onClick={() => setSessionMode('together')}
            >
              Together
            </button>
            <button
              className={`mode-btn ${sessionMode === 'solo' ? 'active' : ''}`}
              onClick={() => setSessionMode('solo')}
            >
              Solo
            </button>
          </div>
        </div>

        <div className="topbar-center">
          <div className="today-pill">
            <strong>
              {rollingSlots.find((s) => s.programIndex === selectedProgramIndex)
                ?.projectedDateLabel ?? `Day ${activeDay.dayNumber}`}
            </strong>
            <span>·</span>
            <span>{activeDay.shortTitle}</span>
          </div>

          <button className="rest-action-btn" onClick={() => setCalendarModalOpen(true)}>
            <span>Calendar</span>
          </button>

          <button className="rest-action-btn" onClick={() => setMuscleModalOpen(true)}>
            <span>14/14 Muscles</span>
          </button>

          <button className="rest-action-btn" onClick={() => setWeightModalOpen(true)}>
            {weightCheckinStatus.due && <span className="due-dot" title="Weekly weigh-in due" />}
            <span>Weigh-In</span>
          </button>

          <button className="rest-action-btn" onClick={() => setRestModalOpen(true)}>
            <span>Log Rest / Skip</span>
          </button>

          <button className="rest-action-btn" onClick={handleCompleteDay}>
            <span>Complete Day</span>
          </button>
        </div>

        <div className="topbar-right">
          <span className={`cloud-sync-pill ${cloudStatus === 'syncing' ? 'syncing' : ''}`}>
            {cloudStatus === 'synced'
              ? 'Cloud Synced'
              : cloudStatus === 'syncing'
                ? 'Saving...'
                : 'Local Cache'}
          </span>
          <button className="mini-pill-btn" onClick={() => setProfileModalOpen(true)}>
            Edit Profiles
          </button>
          <button
            className="mini-pill-btn"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label="Toggle voice coach"
          >
            {voiceEnabled ? 'Voice On' : 'Voice Off'}
          </button>
          <button
            className="mini-pill-btn"
            onClick={() => setSoundEnabled((s) => !s)}
            aria-label="Toggle timer chimes"
          >
            {soundEnabled ? 'Chime On' : 'Muted'}
          </button>
          <button
            className="mini-pill-btn"
            onClick={() => setOledShiftEnabled((s) => !s)}
            title="OLED Pixel-Shift Guard"
          >
            {oledShiftEnabled ? 'OLED Safe' : 'Shift Off'}
          </button>
          <div className="clock">{clockText}</div>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="workspace">
        {/* Left Column: Active Exercise Stage + Rolling Plan */}
        <section className="primary-col">
          <div className={`stage-card ${stageFullscreen ? 'is-fullscreen' : ''}`}>
            <div className="stage-bg-layer">
              <img
                className={`stage-photo ${guideMode !== 'photo' ? 'dimmed' : ''}`}
                src={activeExercise.photoUrl}
                alt={activeExercise.photoAlt}
              />
              <div className="stage-scrim" />
            </div>

            {/* Stage Top */}
            <div className="stage-top">
              <div className="exercise-heading">
                <div className="exercise-kicker">
                  <span>
                    Workout {exerciseIdx + 1} of {activeDayExercises.length} · Set {currentSet} of{' '}
                    {activeExercise.setsCount} · {activeExercise.repsLabel}
                  </span>
                  {activeDay6Entry && (
                    <span
                      className={
                        activeDay6Entry.origin === 'missed' ? 'catchup-tag' : 'optional-tag'
                      }
                    >
                      {activeDay6Entry.origin === 'missed'
                        ? `Catch-Up · Missed Day ${activeDay6Entry.sourceDayNumber}`
                        : 'Optional Bonus'}
                    </span>
                  )}
                  <span className="equipment-tag">{equipTagText}</span>
                  <span className="calorie-tag">~{activeExerciseCalories} kcal</span>
                  {activeExercise.targetMuscles.map((m, idx) => (
                    <span
                      key={m}
                      className={`equipment-tag ${idx === 0 ? 'primary-muscle-tag' : ''}`}
                    >
                      {DISPLAY_MUSCLE_LABELS[m]}
                    </span>
                  ))}
                  {activeExerciseDoneToday && (
                    <span className="conflict-badge">Done Today ✓</span>
                  )}
                  {timerRunning && timerPhase === 'demo' && (
                    <span className="demo-phase-badge">
                      Form Demo · {demoLeft}s before Work
                    </span>
                  )}
                  {statusBanner && <span className="conflict-badge">{statusBanner}</span>}
                </div>
                <h1 className="exercise-title">{activeExercise.name}</h1>
                <p className="exercise-cue-line">{activeExercise.cues[0]}</p>
              </div>

              <div className="stage-top-right">
                <div className="guide-switcher" role="group" aria-label="Visual Movement Guide Mode">
                  <button
                    className={`guide-btn ${guideMode === 'photo' ? 'active' : ''}`}
                    onClick={() => setGuideMode('photo')}
                  >
                    Photo
                  </button>
                  <button
                    className={`guide-btn ${guideMode === 'video' ? 'active' : ''}`}
                    onClick={() => setGuideMode('video')}
                  >
                    Video + Muscles
                  </button>
                </div>

                <div className="exercise-nav-pills">
                  {timerRunning && timerPhase === 'demo' && (
                    <button className="mini-pill-btn active-pill" onClick={handlePrimaryAction}>
                      Skip Demo → Lift Now
                    </button>
                  )}
                  <button className="mini-pill-btn" onClick={handleDoneWorkoutNow}>
                    {activeExerciseDoneToday ? 'Done ✓ · Next' : 'Done Workout ✓'}
                  </button>
                  <button
                    className={`mini-pill-btn ${stageFullscreen ? 'active-pill' : ''}`}
                    onClick={() => setStageFullscreen((fs) => !fs)}
                  >
                    {stageFullscreen ? 'Exit Fullscreen' : 'TV Fullscreen'}
                  </button>
                  <button className="mini-pill-btn" onClick={() => setSessionModalOpen(true)}>
                    Session Mode
                  </button>
                </div>
              </div>
            </div>

            {/* Stage Middle Media Area */}
            <div className="stage-center-media">
              <ExerciseVideoGuide
                active={guideMode === 'video'}
                exerciseName={activeExercise.name}
                targetMuscles={activeExercise.targetMuscles}
                defaultVideoId={activeExercise.youtubeFormVideoId}
                sessionMode={sessionMode}
                selectedPartner={selectedPartner}
                onSelectPartner={setSelectedPartner}
                partnerAName={partnerAProfile.name}
                partnerAExercise={activeExercise.partnerA.exerciseName}
                partnerAVideoId={activeExercise.partnerA.youtubeVideoId}
                partnerBName={partnerBProfile.name}
                partnerBExercise={activeExercise.partnerB.exerciseName}
                partnerBVideoId={activeExercise.partnerB.youtubeVideoId}
              />
            </div>

            {/* Stage Bottom HUD */}
            <div className="stage-bottom">
              {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id && (
                <div className="partner-split-grid">
                  <button
                    type="button"
                    className={`partner-card partner-a ${
                      selectedPartner === 'A' ? 'active-video' : ''
                    }`}
                    onClick={() => {
                      setSelectedPartner('A');
                      setGuideMode('video');
                    }}
                  >
                    <div className="partner-card-left">
                      <img src={partnerAProfile.avatarUrl} alt={partnerAProfile.name} />
                      <div className="partner-card-meta">
                        <div className="partner-who-row">
                          <span className="partner-name">{partnerAProfile.name} Does</span>
                          <span className="partner-sub">
                            {activeExercise.partnerA.sets} · {activeExercise.partnerA.reps}
                          </span>
                        </div>
                        <span className="partner-move-title">
                          {activeExercise.partnerA.exerciseName}
                        </span>
                        <span className="partner-sub">
                          {partnerALastWeight
                            ? `Last: ${partnerALastWeight}`
                            : `Suggested: ${activeExercise.partnerA.suggestedWeight}`}{' '}
                          · ~{partnerACalories} kcal
                        </span>
                      </div>
                    </div>
                    <div className="partner-card-badges">
                      <span
                        className={`partner-watch-pill ${
                          guideMode === 'video' && selectedPartner === 'A' ? 'is-live' : ''
                        }`}
                      >
                        {guideMode === 'video' && selectedPartner === 'A'
                          ? 'Showing Video'
                          : 'Watch Video'}
                      </span>
                      <span className="partner-equip-pill">
                        {formatEquipmentGroup(activeExercise.partnerA.equipment)}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={`partner-card partner-b ${
                      selectedPartner === 'B' ? 'active-video' : ''
                    }`}
                    onClick={() => {
                      setSelectedPartner('B');
                      setGuideMode('video');
                    }}
                  >
                    <div className="partner-card-left">
                      <img src={partnerBProfile.avatarUrl} alt={partnerBProfile.name} />
                      <div className="partner-card-meta">
                        <div className="partner-who-row">
                          <span className="partner-name">{partnerBProfile.name} Does</span>
                          <span className="partner-sub">
                            {activeExercise.partnerB.sets} · {activeExercise.partnerB.reps}
                          </span>
                        </div>
                        <span className="partner-move-title">
                          {activeExercise.partnerB.exerciseName}
                        </span>
                        <span className="partner-sub">
                          {partnerBLastWeight
                            ? `Last: ${partnerBLastWeight}`
                            : `Suggested: ${activeExercise.partnerB.suggestedWeight}`}{' '}
                          · ~{partnerBCalories} kcal
                        </span>
                      </div>
                    </div>
                    <div className="partner-card-badges">
                      <span
                        className={`partner-watch-pill ${
                          guideMode === 'video' && selectedPartner === 'B' ? 'is-live' : ''
                        }`}
                      >
                        {guideMode === 'video' && selectedPartner === 'B'
                          ? 'Showing Video'
                          : 'Watch Video'}
                      </span>
                      <span className="partner-equip-pill">
                        {partnerOverlap.length === 0
                          ? formatEquipmentGroup(activeExercise.partnerB.equipment)
                          : `Conflict: ${partnerOverlap.join(', ')}`}
                      </span>
                    </div>
                  </button>
                </div>
              )}

              {/* Rep-Paced Set Box + Adjustable Relax/Rest Countdown + Done Set / Prev / Next Controls */}
              <div className="timer-hud">
                <div
                  className={`timer-box ${
                    timerRunning && timerPhase === 'demo'
                      ? 'is-running-demo'
                      : timerRunning && timerPhase === 'work'
                        ? 'is-running-work'
                        : ''
                  }`}
                >
                  <div className="timer-header">
                    <span>
                      {timerPhase === 'demo' && timerRunning
                        ? 'Form Demo Countdown'
                        : `Set ${currentSet} of ${activeExercise.setsCount}`}
                    </span>
                    <span>
                      {timerPhase === 'demo' && timerRunning ? (
                        'Watch Form'
                      ) : timerRunning && timerPhase === 'work' ? (
                        <span className="elapsed-badge">Elapsed {formatTimer(workElapsed)}</span>
                      ) : (
                        'Own Pace'
                      )}
                    </span>
                  </div>
                  <div className="timer-main-row">
                    <div className="timer-value">
                      {timerPhase === 'demo' && timerRunning
                        ? formatTimer(demoLeft)
                        : activeExercise.repsLabel}
                    </div>
                    <span className="rep-sub-meta">
                      {activeExercise.suggestedWeight}
                    </span>
                  </div>
                  <div className="timer-track">
                    <div
                      className="timer-fill work"
                      style={{
                        width:
                          timerPhase === 'demo' && timerRunning
                            ? `${(demoLeft / activeExercise.demoSeconds) * 100}%`
                            : `${(currentSet / activeExercise.setsCount) * 100}%`,
                      }}
                    />
                  </div>
                </div>

                <div
                  className={`timer-box ${
                    timerRunning && timerPhase === 'rest' ? 'is-running-rest' : ''
                  }`}
                >
                  <div className="timer-header">
                    <span>Relax / Rest</span>
                    <span>{timerRunning && timerPhase === 'rest' ? 'Resting' : 'Adjustable'}</span>
                  </div>
                  <div className="timer-main-row">
                    <div className="timer-value">{formatTimer(restLeft)}</div>
                    <div className="timer-adjust-group">
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustRest(-15)}
                        aria-label="Decrease rest timer 15 seconds"
                      >
                        -15s
                      </button>
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustRest(15)}
                        aria-label="Increase rest timer 15 seconds"
                      >
                        +15s
                      </button>
                    </div>
                  </div>
                  <div className="timer-track">
                    <div
                      className="timer-fill rest"
                      style={{ width: `${(restLeft / restDuration) * 100}%` }}
                    />
                  </div>
                </div>

                <div className="stage-controls">
                  <button
                    className="btn-circle"
                    onClick={() => stepExercise(-1)}
                    aria-label="Previous workout"
                    title="Previous workout"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="19" y1="12" x2="5" y2="12" />
                      <polyline points="12 19 5 12 12 5" />
                    </svg>
                  </button>

                  <button className="btn-primary-start" onClick={handlePrimaryAction}>
                    {timerRunning && timerPhase === 'work' ? (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>Done Set</span>
                      </>
                    ) : timerRunning && timerPhase === 'demo' ? (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                          <polygon points="6,4 20,12 6,20" />
                        </svg>
                        <span>Start Lift</span>
                      </>
                    ) : timerPhase === 'rest' ? (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="13 17 18 12 13 7" />
                          <polyline points="6 17 11 12 6 7" />
                        </svg>
                        <span>Skip Rest</span>
                      </>
                    ) : (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                          <polygon points="6,4 20,12 6,20" />
                        </svg>
                        <span>Start Set</span>
                      </>
                    )}
                  </button>

                  <button
                    className="btn-circle"
                    onClick={handleResetTimers}
                    aria-label="Reset set and rest timer"
                    title="Reset set and rest timer"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="1 4 1 10 7 10" />
                      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                    </svg>
                  </button>

                  <button
                    className="btn-circle"
                    onClick={() => stepExercise(1)}
                    aria-label="Next workout"
                    title="Next workout"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 5-Day Core + Optional Day 6 Rolling Workout Plan */}
          <div className="plan-strip" role="list" aria-label="Rolling workout plan">
            {rollingSlots.map((slot) => {
              const isSelected = slot.programIndex === selectedProgramIndex;
              return (
                <button
                  key={slot.day.id}
                  className={`day-card ${isSelected ? 'active' : ''} ${
                    slot.isTodayLoggedRest ? 'skipped' : ''
                  } ${slot.day.isOptional ? 'optional' : ''}`}
                  onClick={() => selectDay(slot.programIndex)}
                >
                  <div className="day-row">
                    <span>
                      {slot.day.isOptional
                        ? 'Day 6 · Bonus'
                        : `Day ${slot.day.dayNumber} · ${slot.projectedDayName}`}
                    </span>
                    <span>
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
                          ? 'Missed + Bonus'
                          : 'Bonus HIIT & Sculpt'
                        : slot.day.shortTitle}
                  </div>
                  <div className="day-equip">
                    {slot.isTodayLoggedRest
                      ? 'Sequence preserved'
                      : slot.day.isOptional
                        ? `${day6Queue.missedCount} missed · ${day6Queue.optionalCount} bonus`
                        : `~${estimateDayCalories(slot.day, activeProfile.currentWeightKg, activeProfile.id)} kcal · ${slot.day.equipSummary}`}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right Split-Screen Column */}
        <aside className="side-col">
          {/* Profile Goal Progress Panel */}
          <div className="goal-panel">
            <div className="panel-header">
              <span className="panel-title">
                {sessionMode === 'together'
                  ? `Together · ${partnerAProfile.name} & ${partnerBProfile.name}`
                  : `${activeProfile.name} · ${activeProfile.goalTitle}`}
              </span>
              <span className="panel-meta">
                {todayDoneCount}/{activeDayExercises.length} done · ~{activeDayCalories} kcal
              </span>
            </div>

            {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id ? (
              <div className="stat-grid">
                <div className="stat-card">
                  <span className="stat-label">
                    {partnerAProfile.name} ·{' '}
                    {partnerAProfile.goalMode === 'lose_weight'
                      ? 'Weight Target'
                      : partnerAProfile.goalTitle}
                  </span>
                  <span className="stat-val">
                    {partnerAProfile.goalMode === 'lose_weight'
                      ? `${partnerAProfile.currentWeightKg} → ${partnerAProfile.targetWeightKg} kg`
                      : `${p1Stats.workoutsLast7Days} / ${partnerAProfile.weeklyTargetDays} days`}
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${p1Stats.weightProgressPct}%`,
                        background: 'var(--accent-gold)',
                      }}
                    />
                  </div>
                </div>

                <div className="stat-card">
                  <span className="stat-label">
                    {partnerBProfile.name} · {partnerBProfile.goalTitle}
                  </span>
                  <span className="stat-val">
                    {partnerBProfile.goalMode === 'lose_weight'
                      ? `${partnerBProfile.currentWeightKg} → ${partnerBProfile.targetWeightKg} kg`
                      : `${p2Stats.workoutsLast7Days} / ${partnerBProfile.weeklyTargetDays} days`}
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${Math.max(12, (p2Stats.workoutsLast7Days / partnerBProfile.weeklyTargetDays) * 100)}%`,
                        background: 'var(--accent-green)',
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="stat-grid">
                <div className="stat-card">
                  <span className="stat-label">
                    {activeProfile.goalMode === 'lose_weight'
                      ? 'Weight Target'
                      : 'Weekly Consistency'}
                  </span>
                  <span className="stat-val">
                    {activeProfile.goalMode === 'lose_weight'
                      ? `${activeProfile.currentWeightKg} → ${activeProfile.targetWeightKg} kg`
                      : `${activeStats.workoutsLast7Days} / ${activeProfile.weeklyTargetDays} days`}
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${activeStats.weightProgressPct}%`,
                        background: 'var(--accent-gold)',
                      }}
                    />
                  </div>
                </div>

                <div className="stat-card">
                  <span className="stat-label">
                    {activeProfile.goalMode === 'lose_weight'
                      ? 'Muscle Mass'
                      : 'Weekly Active Min'}
                  </span>
                  <span className="stat-val">
                    {activeProfile.goalMode === 'lose_weight'
                      ? `${activeProfile.muscleMassKg} → ${activeProfile.targetMuscleMassKg} kg`
                      : `${activeStats.minutesLast7Days} / ${activeProfile.weeklyTargetMinutes}m`}
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width:
                          activeProfile.goalMode === 'lose_weight'
                            ? `${Math.min(100, Math.round((activeProfile.muscleMassKg / activeProfile.targetMuscleMassKg) * 100))}%`
                            : `${Math.min(100, Math.max(10, Math.round((activeStats.minutesLast7Days / activeProfile.weeklyTargetMinutes) * 100)))}%`,
                        background: 'var(--accent-green)',
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Split-Screen Music & Entertainment Hub */}
          <MediaHub
            activeApp={activeMediaApp}
            onSelectApp={setActiveMediaApp}
            mediaConfig={mediaConfig}
            onUpdateMediaConfig={(updater) => setMediaConfig((prev) => updater(prev))}
          />
        </aside>
      </main>

      {/* Modals */}
      <SessionStartModal
        open={sessionModalOpen}
        profiles={profiles}
        onChoose={handleSessionStartChoice}
        onClose={() => {
          setSessionChosen(true);
          setSessionModalOpen(false);
        }}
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
          setStatusBanner(`${who} weigh-in saved: ${weightKg} kg`);
        }}
        onClose={() => setWeightModalOpen(false)}
      />

      <WorkoutFeedbackModal
        open={feedbackModalOpen}
        dayNumber={completedDaySummary?.dayNumber ?? activeDay.dayNumber}
        dayTitle={completedDaySummary?.dayTitle ?? activeDay.shortTitle}
        exercisesDoneCount={completedDaySummary?.doneCount ?? todayDoneCount}
        exercisesTotalCount={completedDaySummary?.totalCount ?? activeDay.exercises.length}
        caloriesEstimate={completedDaySummary?.calories ?? activeDayCalories}
        onSaveFeedback={handleSaveWorkoutFeedback}
        onClose={() => setFeedbackModalOpen(false)}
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
    </div>
  );
}

export default App;
