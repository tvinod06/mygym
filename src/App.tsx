import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarModal } from './components/CalendarModal';
import { ExerciseVideoGuide } from './components/ExerciseVideoGuide';
import { MediaHub } from './components/MediaHub';
import { MovementCanvas } from './components/MovementCanvas';
import { MuscleCoverageModal } from './components/MuscleCoverageModal';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RestSkipModal } from './components/RestSkipModal';
import { SessionStartModal } from './components/SessionStartModal';
import { EQUIPMENT_LABELS, FIVE_DAY_PROGRAM } from './data/program';
import { findNextSpatialFocusable, type Direction } from './lib/remoteNav';
import { playTone, speakCoach, stopCoachSpeech } from './lib/sound';
import { loadPersistedState, savePersistedState } from './lib/storage';
import {
  completeWorkoutDayForProfiles,
  getEquipmentOverlap,
  getRollingPlanSlots,
  getWeeklyStats,
  logRestDayForProfiles,
  setCalendarDayStatus,
} from './lib/workoutEngine';
import type { GuideMode, MediaAppKey, SessionMode, TimerPhase, UserProfile } from './types/gym';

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
    const rest = equipment.filter((e) => e !== 'bench' && e !== 'barbell').map((e) => EQUIPMENT_LABELS[e]);
    return ['Barbell + Bench Stand', ...rest].join(' · ');
  }
  return equipment.map((eq) => EQUIPMENT_LABELS[eq] ?? eq).join(' · ');
}

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [profiles, setProfiles] = useState<UserProfile[]>(initial.profiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(initial.activeProfileId);
  const [sessionMode, setSessionMode] = useState<SessionMode>(initial.sessionMode);
  const [activeMediaApp, setActiveMediaApp] = useState<MediaAppKey>(initial.activeMediaApp);
  const [customMusicEmbeds, setCustomMusicEmbeds] = useState(initial.customMusicEmbeds);
  const [soundEnabled, setSoundEnabled] = useState(initial.soundEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(initial.voiceEnabled);
  const [oledShiftEnabled, setOledShiftEnabled] = useState(initial.oledShiftEnabled);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const partnerAProfile = profiles[0];
  const partnerBProfile = profiles[1] ?? profiles[0];

  const [selectedProgramIndex, setSelectedProgramIndex] = useState<number>(
    activeProfile.programCursor,
  );
  const [exerciseIdx, setExerciseIdx] = useState(0);
  const [currentSet, setCurrentSet] = useState(1);
  const [guideMode, setGuideMode] = useState<GuideMode>('photo');
  const [stageFullscreen, setStageFullscreen] = useState(false);

  // Modals
  const [sessionModalOpen, setSessionModalOpen] = useState(true);
  const [restModalOpen, setRestModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [muscleModalOpen, setMuscleModalOpen] = useState(false);

  // Timers (Demo Preview -> Active Work -> Relax/Rest)
  const activeDay = FIVE_DAY_PROGRAM[selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
  const activeExercise =
    activeDay.exercises[exerciseIdx % activeDay.exercises.length] ?? activeDay.exercises[0];

  const [demoLeft, setDemoLeft] = useState(activeExercise.demoSeconds);
  const [workDuration, setWorkDuration] = useState(activeExercise.workSeconds);
  const [restDuration, setRestDuration] = useState(activeExercise.restSeconds);
  const [workLeft, setWorkLeft] = useState(activeExercise.workSeconds);
  const [restLeft, setRestLeft] = useState(activeExercise.restSeconds);
  const [timerPhase, setTimerPhase] = useState<TimerPhase>('demo');
  const [timerRunning, setTimerRunning] = useState(false);

  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    savePersistedState({
      profiles,
      activeProfileId,
      sessionMode,
      activeMediaApp,
      customMusicEmbeds,
      soundEnabled,
      voiceEnabled,
      oledShiftEnabled,
    });
  }, [
    profiles,
    activeProfileId,
    sessionMode,
    activeMediaApp,
    customMusicEmbeds,
    soundEnabled,
    voiceEnabled,
    oledShiftEnabled,
  ]);

  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  const announceExerciseDemo = useCallback(
    (ex = activeExercise) => {
      if (sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id) {
        speakCoach(
          `Watch form demo for ${ex.name}. ${partnerAProfile.name}: ${ex.partnerA.exerciseName}. ${partnerBProfile.name}: ${ex.partnerB.exerciseName}. Starting active work in ${ex.demoSeconds} seconds.`,
          voiceEnabled,
        );
      } else {
        speakCoach(
          `Watch form demo for ${ex.name}. Starting active work in ${ex.demoSeconds} seconds.`,
          voiceEnabled,
        );
      }
    },
    [activeExercise, partnerAProfile.id, partnerAProfile.name, partnerBProfile.id, partnerBProfile.name, sessionMode, voiceEnabled],
  );

  const syncExerciseTimers = useCallback(
    (demoSec: number, workSec: number, restSec: number) => {
      setTimerRunning(false);
      setTimerPhase('demo');
      setDemoLeft(demoSec);
      setWorkDuration(workSec);
      setRestDuration(restSec);
      setWorkLeft(workSec);
      setRestLeft(restSec);
    },
    [],
  );

  // Countdown tick across Demo -> Active Work -> Relax / Rest
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      if (timerPhase === 'demo') {
        setDemoLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          // Transition automatically from Demo -> Active Work (keep Fullscreen active)
          playTone('work', soundEnabled);
          speakCoach(`Begin active work! ${workDuration} seconds.`, voiceEnabled);
          setTimerPhase('work');
          return 0;
        });
      } else if (timerPhase === 'work') {
        setWorkLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          // Transition automatically from Work -> Rest (auto-exit fullscreen so YouTube & plan appear!)
          playTone('rest', soundEnabled);
          speakCoach(`Rest time! Relax for ${restDuration} seconds.`, voiceEnabled);
          setTimerPhase('rest');
          setStageFullscreen(false);
          return 0;
        });
      } else {
        setRestLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          // Transition Rest -> Next Set Work (auto-enter fullscreen again for active work)
          playTone('work', soundEnabled);
          speakCoach('Next set! Start active work.', voiceEnabled);
          setCurrentSet((s) => (s < activeExercise.setsCount ? s + 1 : 1));
          setWorkLeft(workDuration);
          setTimerPhase('work');
          setStageFullscreen(true);
          return restDuration;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    timerRunning,
    timerPhase,
    workDuration,
    restDuration,
    activeExercise.setsCount,
    soundEnabled,
    voiceEnabled,
  ]);

  const selectDay = (programIdx: number) => {
    const targetDay = FIVE_DAY_PROGRAM[programIdx] ?? FIVE_DAY_PROGRAM[0];
    const firstEx = targetDay.exercises[0];
    setSelectedProgramIndex(programIdx);
    setExerciseIdx(0);
    setCurrentSet(1);
    setStageFullscreen(false);
    stopCoachSpeech();
    syncExerciseTimers(firstEx.demoSeconds, firstEx.workSeconds, firstEx.restSeconds);
  };

  // Manual Prev / Next workout controls (works anytime, even mid-workout or in fullscreen!)
  const stepExercise = (delta: number) => {
    const len = activeDay.exercises.length;
    const nextIdx = (exerciseIdx + delta + len) % len;
    const nextEx = activeDay.exercises[nextIdx];
    setExerciseIdx(nextIdx);
    setCurrentSet(1);

    if (timerRunning) {
      // Keep running smoothly into the new exercise's Demo phase
      setTimerPhase('demo');
      setDemoLeft(nextEx.demoSeconds);
      setWorkDuration(nextEx.workSeconds);
      setRestDuration(nextEx.restSeconds);
      setWorkLeft(nextEx.workSeconds);
      setRestLeft(nextEx.restSeconds);
      if (guideMode === 'photo') setGuideMode('video');
      setStageFullscreen(true);
      playTone('demo', soundEnabled);
      announceExerciseDemo(nextEx);
    } else {
      syncExerciseTimers(nextEx.demoSeconds, nextEx.workSeconds, nextEx.restSeconds);
    }
  };

  const handleToggleTimer = useCallback(() => {
    setTimerRunning((running) => {
      const next = !running;
      if (next) {
        // Automatically switch from Photo to Human Video + Animation & enter TV Fullscreen on Start
        if (guideMode === 'photo') {
          setGuideMode('video');
        }
        if (timerPhase === 'demo' || timerPhase === 'work') {
          setStageFullscreen(true);
        }
        if (timerPhase === 'demo') {
          playTone('demo', soundEnabled);
          announceExerciseDemo(activeExercise);
        } else {
          playTone(timerPhase, soundEnabled);
          speakCoach(
            timerPhase === 'work' ? 'Resuming active work.' : 'Resuming rest timer.',
            voiceEnabled,
          );
        }
      } else {
        stopCoachSpeech();
      }
      return next;
    });
  }, [activeExercise, announceExerciseDemo, guideMode, soundEnabled, timerPhase, voiceEnabled]);

  const handleSkipDemoToWork = () => {
    setDemoLeft(0);
    setTimerPhase('work');
    setTimerRunning(true);
    setStageFullscreen(true);
    if (guideMode === 'photo') setGuideMode('video');
    playTone('work', soundEnabled);
    speakCoach(`Begin active work! ${workDuration} seconds.`, voiceEnabled);
  };

  const handleResetTimers = () => {
    stopCoachSpeech();
    setStageFullscreen(false);
    syncExerciseTimers(
      activeExercise.demoSeconds,
      activeExercise.workSeconds,
      activeExercise.restSeconds,
    );
  };

  const handleAdjustTimer = (which: 'work' | 'rest', delta: number) => {
    if (which === 'work') {
      const next = Math.max(15, Math.min(300, workDuration + delta));
      setWorkDuration(next);
      if (!timerRunning || timerPhase !== 'work') setWorkLeft(next);
    } else {
      const next = Math.max(15, Math.min(300, restDuration + delta));
      setRestDuration(next);
      if (!timerRunning || timerPhase !== 'rest') setRestLeft(next);
    }
  };

  const handleSessionStartChoice = (mode: SessionMode, profileId?: string) => {
    setSessionMode(mode);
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
        ? 'Household rest day logged — sequence preserved'
        : `${profiles.find((p) => p.id === target)?.name ?? 'User'} rest day logged — sequence preserved`;
    setStatusBanner(label);
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  const handleCompleteDay = () => {
    const targetIds =
      sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id
        ? [partnerAProfile.id, partnerBProfile.id]
        : [activeProfile.id];

    const updated = completeWorkoutDayForProfiles(
      profiles,
      FIVE_DAY_PROGRAM,
      selectedProgramIndex,
      targetIds,
    );
    setProfiles(updated);
    playTone('complete', soundEnabled);
    speakCoach(`Day ${activeDay.dayNumber} completed. Great session!`, voiceEnabled);

    const nextIdx = (selectedProgramIndex + 1) % FIVE_DAY_PROGRAM.length;
    selectDay(nextIdx);
    setStatusBanner(`Day ${activeDay.dayNumber} (${activeDay.shortTitle}) completed`);
    window.setTimeout(() => setStatusBanner(null), 4000);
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
          handleToggleTimer();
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
    handleToggleTimer,
    muscleModalOpen,
    profileModalOpen,
    restModalOpen,
    sessionModalOpen,
    stageFullscreen,
  ]);

  const activeStats = getWeeklyStats(activeProfile);
  const p1Stats = getWeeklyStats(partnerAProfile);
  const p2Stats = getWeeklyStats(partnerBProfile);

  const equipTagText = formatEquipmentGroup(activeExercise.equipment);

  return (
    <div ref={shellRef} className={`tv-shell ${oledShiftEnabled ? 'oled-shift' : ''}`}>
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

          <button className="rest-action-btn" onClick={() => setRestModalOpen(true)}>
            <span>Log Rest / Skip</span>
          </button>

          <button className="rest-action-btn" onClick={handleCompleteDay}>
            <span>Complete Day</span>
          </button>
        </div>

        <div className="topbar-right">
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
        {/* Left Column: Active Exercise Stage + 5-Day Rolling Plan */}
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
                    Workout {exerciseIdx + 1} of {activeDay.exercises.length} · Set {currentSet} of{' '}
                    {activeExercise.setsCount} · {activeExercise.repsLabel}
                  </span>
                  <span className="equipment-tag">{equipTagText}</span>
                  <span className="equipment-tag">{activeExercise.muscleGroup}</span>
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
                    className={`guide-btn ${guideMode === 'demo' ? 'active' : ''}`}
                    onClick={() => setGuideMode('demo')}
                  >
                    Loop Demo
                  </button>
                  <button
                    className={`guide-btn ${guideMode === 'video' ? 'active' : ''}`}
                    onClick={() => setGuideMode('video')}
                  >
                    Video + Anim
                  </button>
                </div>

                <div className="exercise-nav-pills">
                  {timerRunning && timerPhase === 'demo' && (
                    <button className="mini-pill-btn active-pill" onClick={handleSkipDemoToWork}>
                      Skip Demo → Start Work
                    </button>
                  )}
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

            {/* Stage Middle Media Area (Never overlaps Top or Bottom HUD) */}
            <div className="stage-center-media">
              <MovementCanvas
                pattern={activeExercise.pattern}
                active={guideMode === 'demo'}
                label={activeExercise.name}
              />
              <ExerciseVideoGuide
                active={guideMode === 'video'}
                exerciseName={activeExercise.name}
                pattern={activeExercise.pattern}
                defaultVideoId={activeExercise.youtubeFormVideoId}
                sessionMode={sessionMode}
                partnerAName={partnerAProfile.name}
                partnerAExercise={activeExercise.partnerA.exerciseName}
                partnerAPattern={activeExercise.partnerA.pattern}
                partnerAVideoId={activeExercise.partnerA.youtubeVideoId}
                partnerBName={partnerBProfile.name}
                partnerBExercise={activeExercise.partnerB.exerciseName}
                partnerBPattern={activeExercise.partnerB.pattern}
                partnerBVideoId={activeExercise.partnerB.youtubeVideoId}
              />
            </div>

            {/* Stage Bottom HUD */}
            <div className="stage-bottom">
              {/* Clear Separated Partner Cards */}
              {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id && (
                <div className="partner-split-grid">
                  <div className="partner-card partner-a">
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
                          {activeExercise.partnerA.loadHint} · {activeExercise.partnerA.plateHint}
                        </span>
                      </div>
                    </div>
                    <span className="partner-equip-pill">
                      {formatEquipmentGroup(activeExercise.partnerA.equipment)}
                    </span>
                  </div>

                  <div className="partner-card partner-b">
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
                          {activeExercise.partnerB.loadHint} · {activeExercise.partnerB.plateHint}
                        </span>
                      </div>
                    </div>
                    <span className="partner-equip-pill">
                      {partnerOverlap.length === 0
                        ? formatEquipmentGroup(activeExercise.partnerB.equipment)
                        : `Conflict: ${partnerOverlap.join(', ')}`}
                    </span>
                  </div>
                </div>
              )}

              {/* Dual Timers & Manual Prev / Start / Reset / Next Controls */}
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
                        : 'Active Work'}
                    </span>
                    <span>
                      {timerPhase === 'demo' && timerRunning
                        ? 'Watch Form'
                        : timerRunning && timerPhase === 'work'
                          ? 'Active'
                          : workLeft === 0
                            ? 'Done'
                            : 'Ready'}
                    </span>
                  </div>
                  <div className="timer-main-row">
                    <div className="timer-value">
                      {timerPhase === 'demo' && timerRunning
                        ? formatTimer(demoLeft)
                        : formatTimer(workLeft)}
                    </div>
                    <div className="timer-adjust-group">
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustTimer('work', -15)}
                        aria-label="Decrease work timer 15 seconds"
                      >
                        -15s
                      </button>
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustTimer('work', 15)}
                        aria-label="Increase work timer 15 seconds"
                      >
                        +15s
                      </button>
                    </div>
                  </div>
                  <div className="timer-track">
                    <div
                      className="timer-fill work"
                      style={{
                        width:
                          timerPhase === 'demo' && timerRunning
                            ? `${(demoLeft / activeExercise.demoSeconds) * 100}%`
                            : `${(workLeft / workDuration) * 100}%`,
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
                    <span>{timerRunning && timerPhase === 'rest' ? 'Resting' : 'Standby'}</span>
                  </div>
                  <div className="timer-main-row">
                    <div className="timer-value">{formatTimer(restLeft)}</div>
                    <div className="timer-adjust-group">
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustTimer('rest', -15)}
                        aria-label="Decrease rest timer 15 seconds"
                      >
                        -15s
                      </button>
                      <button
                        className="timer-adjust-btn"
                        onClick={() => handleAdjustTimer('rest', 15)}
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

                  <button className="btn-primary-start" onClick={handleToggleTimer}>
                    {timerRunning ? (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" />
                        <rect x="14" y="4" width="4" height="16" />
                      </svg>
                    ) : (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="6,4 20,12 6,20" />
                      </svg>
                    )}
                    <span>{timerRunning ? 'Pause' : 'Start'}</span>
                  </button>

                  <button
                    className="btn-circle"
                    onClick={handleResetTimers}
                    aria-label="Reset timers"
                    title="Reset timers"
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
                    {slot.isTodayLoggedRest ? 'Rest Logged' : slot.day.shortTitle}
                  </div>
                  <div className="day-equip">
                    {slot.isTodayLoggedRest ? 'Sequence preserved' : slot.day.equipSummary}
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
              <span className="panel-meta">{activeDay.estimatedMinutes} min today</span>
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

          {/* Split-Screen Media & Entertainment Hub */}
          <MediaHub
            activeApp={activeMediaApp}
            onSelectApp={setActiveMediaApp}
            customMusicEmbeds={customMusicEmbeds}
            onSaveCustomMusic={(app, url, label) =>
              setCustomMusicEmbeds((prev) => ({ ...prev, [app]: { url, label } }))
            }
          />
        </aside>
      </main>

      {/* Modals */}
      <SessionStartModal
        open={sessionModalOpen}
        profiles={profiles}
        onChoose={handleSessionStartChoice}
        onClose={() => setSessionModalOpen(false)}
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

      <MuscleCoverageModal
        open={muscleModalOpen}
        onClose={() => setMuscleModalOpen(false)}
      />
    </div>
  );
}

export default App;
