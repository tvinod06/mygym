import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EQUIPMENT_LABELS, FIVE_DAY_PROGRAM } from './data/program';
import { ExerciseVideoGuide } from './components/ExerciseVideoGuide';
import { MediaHub } from './components/MediaHub';
import { MovementCanvas } from './components/MovementCanvas';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RestSkipModal } from './components/RestSkipModal';
import { SessionStartModal } from './components/SessionStartModal';
import { findNextSpatialFocusable, type Direction } from './lib/remoteNav';
import { playTone } from './lib/sound';
import { loadPersistedState, savePersistedState } from './lib/storage';
import {
  completeWorkoutDayForProfiles,
  getEquipmentOverlap,
  getRollingPlanSlots,
  getWeeklyStats,
  logRestDayForProfiles,
} from './lib/workoutEngine';
import type { GuideMode, MediaAppKey, SessionMode, UserProfile } from './types/gym';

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

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [profiles, setProfiles] = useState<UserProfile[]>(initial.profiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(initial.activeProfileId);
  const [sessionMode, setSessionMode] = useState<SessionMode>(initial.sessionMode);
  const [activeMediaApp, setActiveMediaApp] = useState<MediaAppKey>(initial.activeMediaApp);
  const [customEmbeds, setCustomEmbeds] = useState(initial.customEmbeds);
  const [soundEnabled, setSoundEnabled] = useState(initial.soundEnabled);
  const [oledShiftEnabled, setOledShiftEnabled] = useState(initial.oledShiftEnabled);

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const partnerAProfile = profiles[0];
  const partnerBProfile = profiles[1] ?? profiles[0];

  const [selectedProgramIndex, setSelectedProgramIndex] = useState<number>(
    activeProfile.programCursor,
  );
  const [exerciseIdx, setExerciseIdx] = useState(0);
  const [currentSet, setCurrentSet] = useState(1);
  const [guideMode, setGuideMode] = useState<GuideMode>('photo');

  // Modals
  const [sessionModalOpen, setSessionModalOpen] = useState(true);
  const [restModalOpen, setRestModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  // Dual Timers
  const activeDay = FIVE_DAY_PROGRAM[selectedProgramIndex] ?? FIVE_DAY_PROGRAM[0];
  const activeExercise =
    activeDay.exercises[exerciseIdx % activeDay.exercises.length] ?? activeDay.exercises[0];

  const [workDuration, setWorkDuration] = useState(activeExercise.workSeconds);
  const [restDuration, setRestDuration] = useState(activeExercise.restSeconds);
  const [workLeft, setWorkLeft] = useState(activeExercise.workSeconds);
  const [restLeft, setRestLeft] = useState(activeExercise.restSeconds);
  const [timerPhase, setTimerPhase] = useState<'work' | 'rest'>('work');
  const [timerRunning, setTimerRunning] = useState(false);

  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);

  // Persist user preferences and logs
  useEffect(() => {
    savePersistedState({
      profiles,
      activeProfileId,
      sessionMode,
      activeMediaApp,
      customEmbeds,
      soundEnabled,
      oledShiftEnabled,
    });
  }, [
    profiles,
    activeProfileId,
    sessionMode,
    activeMediaApp,
    customEmbeds,
    soundEnabled,
    oledShiftEnabled,
  ]);

  // Live TV clock
  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Reset timers when switching exercises
  const syncExerciseTimers = useCallback(
    (workSec: number, restSec: number) => {
      setTimerRunning(false);
      setTimerPhase('work');
      setWorkDuration(workSec);
      setRestDuration(restSec);
      setWorkLeft(workSec);
      setRestLeft(restSec);
    },
    [],
  );

  // Countdown tick
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      if (timerPhase === 'work') {
        setWorkLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          playTone('rest', soundEnabled);
          setTimerPhase('rest');
          return 0;
        });
      } else {
        setRestLeft((prev) => {
          if (prev <= 4 && prev > 1) {
            playTone('tick', soundEnabled);
          }
          if (prev > 1) return prev - 1;
          playTone('work', soundEnabled);
          // Advance set automatically or cycle back to work
          setCurrentSet((s) => (s < activeExercise.setsCount ? s + 1 : 1));
          setWorkLeft(workDuration);
          setTimerPhase('work');
          return restDuration;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerPhase, workDuration, restDuration, activeExercise.setsCount, soundEnabled]);

  const selectDay = (programIdx: number) => {
    const targetDay = FIVE_DAY_PROGRAM[programIdx] ?? FIVE_DAY_PROGRAM[0];
    setSelectedProgramIndex(programIdx);
    setExerciseIdx(0);
    setCurrentSet(1);
    syncExerciseTimers(targetDay.exercises[0].workSeconds, targetDay.exercises[0].restSeconds);
  };

  const stepExercise = (delta: number) => {
    const len = activeDay.exercises.length;
    const nextIdx = (exerciseIdx + delta + len) % len;
    const nextEx = activeDay.exercises[nextIdx];
    setExerciseIdx(nextIdx);
    setCurrentSet(1);
    syncExerciseTimers(nextEx.workSeconds, nextEx.restSeconds);
  };

  const handleToggleTimer = useCallback(() => {
    setTimerRunning((running) => {
      const next = !running;
      if (next) {
        playTone(timerPhase === 'work' ? 'work' : 'rest', soundEnabled);
      }
      return next;
    });
  }, [soundEnabled, timerPhase]);

  const handleResetTimers = () => {
    syncExerciseTimers(workDuration, restDuration);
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

    const nextIdx = (selectedProgramIndex + 1) % FIVE_DAY_PROGRAM.length;
    selectDay(nextIdx);
    setStatusBanner(`Day ${activeDay.dayNumber} (${activeDay.shortTitle}) completed`);
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  // Rolling 5-day slots anchored to active profile
  const rollingSlots = useMemo(
    () => getRollingPlanSlots(FIVE_DAY_PROGRAM, activeProfile),
    [activeProfile],
  );

  // Verify no partner equipment overlap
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
      }

      if (e.key === ' ' || e.key === 'MediaPlayPause' || e.key === 'MediaPlay' || e.key === 'MediaPause') {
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
  }, [handleToggleTimer, profileModalOpen, restModalOpen, sessionModalOpen]);

  const activeStats = getWeeklyStats(activeProfile);
  const p1Stats = getWeeklyStats(partnerAProfile);
  const p2Stats = getWeeklyStats(partnerBProfile);

  const equipTagText = activeExercise.equipment
    .map((eq) => EQUIPMENT_LABELS[eq] ?? eq)
    .join(' · ');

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
              {rollingSlots.find((s) => s.programIndex === selectedProgramIndex)?.projectedDateLabel ??
                `Day ${activeDay.dayNumber}`}
            </strong>
            <span>·</span>
            <span>{activeDay.shortTitle}</span>
          </div>

          <button className="rest-action-btn" onClick={() => setRestModalOpen(true)}>
            <span>Log Rest / Skip</span>
          </button>

          <button className="rest-action-btn" onClick={handleCompleteDay}>
            <span>Complete Day</span>
          </button>
        </div>

        <div className="topbar-right">
          <button className="mini-pill-btn" onClick={() => setProfileModalOpen(true)}>
            Goals
          </button>
          <button
            className="mini-pill-btn"
            onClick={() => setSoundEnabled((s) => !s)}
            aria-label="Toggle timer audio cue"
          >
            {soundEnabled ? 'Sound On' : 'Muted'}
          </button>
          <button
            className="mini-pill-btn"
            onClick={() => setOledShiftEnabled((s) => !s)}
            title="OLED Pixel-Shift Guard"
          >
            {oledShiftEnabled ? 'OLED Safe' : 'Shift Off'}
          </button>
          <div className="remote-hint">
            <span className="kbd-dot">← ↑ ↓ →</span>
            <span>OK</span>
          </div>
          <div className="clock">{clockText}</div>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="workspace">
        {/* Left Column: Active Exercise Stage + 5-Day Rolling Plan */}
        <section className="primary-col">
          <div className="stage-card">
            <div className="stage-media-layer">
              <img
                className="stage-photo"
                src={activeExercise.photoUrl}
                alt={activeExercise.photoAlt}
              />
              <MovementCanvas
                pattern={activeExercise.pattern}
                active={guideMode === 'demo'}
                label={activeExercise.name}
              />
              <ExerciseVideoGuide
                active={guideMode === 'video'}
                exerciseName={activeExercise.name}
                pattern={activeExercise.pattern}
                youtubeVideoId={activeExercise.youtubeFormVideoId}
              />
              <div className="stage-scrim" />
            </div>

            {/* Stage Top */}
            <div className="stage-top">
              <div className="exercise-heading">
                <div className="exercise-kicker">
                  <span>
                    Exercise {exerciseIdx + 1}/{activeDay.exercises.length} · Set {currentSet} of{' '}
                    {activeExercise.setsCount} · {activeExercise.repsLabel}
                  </span>
                  <span className="equipment-tag">{equipTagText}</span>
                  <span className="equipment-tag">{activeExercise.muscleGroup}</span>
                  {statusBanner && (
                    <span className="conflict-badge">{statusBanner}</span>
                  )}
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
                    Video
                  </button>
                </div>

                <div className="exercise-nav-pills">
                  <button className="mini-pill-btn" onClick={() => stepExercise(-1)}>
                    Prev Move
                  </button>
                  <button className="mini-pill-btn" onClick={() => setSessionModalOpen(true)}>
                    Session Mode
                  </button>
                </div>
              </div>
            </div>

            {/* Stage Bottom HUD */}
            <div className="stage-bottom">
              {sessionMode === 'together' && partnerBProfile.id !== partnerAProfile.id && (
                <div className="partner-strip">
                  <div className="partner-slots">
                    <div className="partner-slot">
                      <img src={partnerAProfile.avatarUrl} alt={partnerAProfile.name} />
                      <div className="partner-meta">
                        <span className="partner-name">{partnerAProfile.name}</span>
                        <span className="partner-move">
                          {activeExercise.partnerA.exerciseName} · {activeExercise.partnerA.reps}
                        </span>
                        <span className="partner-equip">
                          {activeExercise.partnerA.equipment
                            .map((eq) => EQUIPMENT_LABELS[eq] ?? eq)
                            .join(' + ')}
                        </span>
                      </div>
                    </div>

                    <div className="partner-slot">
                      <img src={partnerBProfile.avatarUrl} alt={partnerBProfile.name} />
                      <div className="partner-meta">
                        <span className="partner-name">{partnerBProfile.name}</span>
                        <span className="partner-move">
                          {activeExercise.partnerB.exerciseName} · {activeExercise.partnerB.reps}
                        </span>
                        <span className="partner-equip">
                          {activeExercise.partnerB.equipment
                            .map((eq) => EQUIPMENT_LABELS[eq] ?? eq)
                            .join(' + ')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span className="conflict-badge">
                    {partnerOverlap.length === 0
                      ? `${activeExercise.muscleGroup} · No equipment conflict`
                      : `Overlap: ${partnerOverlap.join(', ')}`}
                  </span>
                </div>
              )}

              {/* Dual Timers & Start Controls */}
              <div className="timer-hud">
                <div
                  className={`timer-box ${
                    timerRunning && timerPhase === 'work' ? 'is-running-work' : ''
                  }`}
                >
                  <div className="timer-header">
                    <span>Active Work</span>
                    <span>
                      {timerRunning && timerPhase === 'work'
                        ? 'Active'
                        : workLeft === 0
                          ? 'Done'
                          : 'Ready'}
                    </span>
                  </div>
                  <div className="timer-main-row">
                    <div className="timer-value">{formatTimer(workLeft)}</div>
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
                      style={{ width: `${(workLeft / workDuration) * 100}%` }}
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
                    aria-label="Next exercise"
                    title="Next exercise"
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

          {/* 5-Day Rolling Workout Plan */}
          <div className="plan-strip" role="list" aria-label="5-day rolling workout plan">
            {rollingSlots.map((slot) => {
              const isSelected = slot.programIndex === selectedProgramIndex;
              return (
                <button
                  key={slot.day.id}
                  className={`day-card ${isSelected ? 'active' : ''} ${
                    slot.isTodayLoggedRest ? 'skipped' : ''
                  }`}
                  onClick={() => selectDay(slot.programIndex)}
                >
                  <div className="day-row">
                    <span>
                      Day {slot.day.dayNumber} · {slot.projectedDayName}
                    </span>
                    <span>{slot.isTodayLoggedRest ? 'Rest' : slot.projectedDayNum}</span>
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
                  <span className="stat-label">{partnerAProfile.name} · Weight Goal</span>
                  <span className="stat-val">
                    {partnerAProfile.currentWeightKg} → {partnerAProfile.targetWeightKg} kg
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
                  <span className="stat-label">{partnerBProfile.name} · Weekly Pace</span>
                  <span className="stat-val">
                    {p2Stats.workoutsLast7Days} / {partnerBProfile.weeklyTargetDays} days
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${Math.max(15, (p2Stats.workoutsLast7Days / partnerBProfile.weeklyTargetDays) * 100)}%`,
                        background: 'var(--accent-green)',
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="stat-grid">
                <div className="stat-card">
                  <span className="stat-label">Weight Target</span>
                  <span className="stat-val">
                    {activeProfile.currentWeightKg} → {activeProfile.targetWeightKg} kg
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
                  <span className="stat-label">Muscle Mass</span>
                  <span className="stat-val">
                    {activeProfile.muscleMassKg} → {activeProfile.targetMuscleMassKg} kg
                  </span>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${Math.min(100, Math.round((activeProfile.muscleMassKg / activeProfile.targetMuscleMassKg) * 100))}%`,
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
            customEmbeds={customEmbeds}
            onSaveCustomEmbed={(app, url, label) =>
              setCustomEmbeds((prev) => ({ ...prev, [app]: { url, label } }))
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
    </div>
  );
}

export default App;
