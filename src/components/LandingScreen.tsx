import type { UserProfile, WorkoutDay } from '../types/gym';
import { getStreaks } from '../lib/workoutEngine';

interface LandingScreenProps {
  profiles: UserProfile[];
  nextDay: WorkoutDay;
  clockText: string;
  dateText: string;
  onSelectSession: (mode: 'together' | 'solo', profileId: string) => void;
  onOpenProfiles: () => void;
  onLockPin?: () => void;
}

export function LandingScreen({
  profiles,
  nextDay,
  clockText,
  dateText,
  onSelectSession,
  onOpenProfiles,
  onLockPin,
}: LandingScreenProps) {
  const me = profiles[0];
  const wife = profiles[1] ?? profiles[0];
  const meStreaks = getStreaks(me);
  const wifeStreaks = getStreaks(wife);
  const bestDailyStreak = Math.max(meStreaks.dailyStreak, wifeStreaks.dailyStreak);
  const bestWeeklyStreak = Math.max(meStreaks.weeklyStreak, wifeStreaks.weeklyStreak);

  return (
    <div className="tv-screen tv-landing-screen" aria-label="MyGym TV Landing">
      <header className="top-bar">
        <div className="streak-group">
          <div className="brand-badge">MyGym TV</div>
          <div className="streak-pill">
            <div className="streak-icon" aria-hidden="true">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2c.5 3.5-2 5.5-2 8.5 0 1.4 1 2.5 2.3 2.5 1.7 0 2.7-1.5 2.7-3.2 2.4 1.8 4 4.4 4 7.2A7 7 0 0 1 5 17c0-4.2 3.1-7.8 7-15z" />
              </svg>
            </div>
            <div className="streak-meta">
              <span className="streak-label">Daily Streak</span>
              <span className="streak-val">{bestDailyStreak} Days</span>
            </div>
          </div>
          <div className="streak-pill">
            <div className="streak-icon" aria-hidden="true">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                <path d="M4 22h16" />
                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
              </svg>
            </div>
            <div className="streak-meta">
              <span className="streak-label">Weekly Streak</span>
              <span className="streak-val">{bestWeeklyStreak} Wks</span>
            </div>
          </div>
        </div>

        <div className="clock-pill" aria-live="off">
          <div className="clock-time">{clockText}</div>
          <div className="clock-date">{dateText}</div>
        </div>

        <div className="profile-group">
          <button type="button" className="nav-step-btn" onClick={onOpenProfiles}>
            Edit Profiles
          </button>
          {onLockPin && (
            <button type="button" className="nav-step-btn" onClick={onLockPin}>
              Lock TV
            </button>
          )}
        </div>
      </header>

      <main className="landing-main">
        <div className="landing-badge-row">
          <span className="day-kicker">
            Up Next: Day {nextDay.dayNumber} · {nextDay.shortTitle}
          </span>
          <span className="spec-pill">{nextDay.exercises.length} Workouts · ~{nextDay.estimatedMinutes} min</span>
        </div>

        <h1 className="landing-title">Who is training right now?</h1>
        <p className="landing-subtitle">
          Pick who is working out today to open your home gym hub and start today&apos;s session.
        </p>

        <div className="landing-choice-grid" role="group" aria-label="Choose who is training">
          <button
            type="button"
            className="landing-card card-together"
            data-tv-autofocus="true"
            onClick={() => onSelectSession('together', me.id)}
          >
            <div className="landing-avatar-pair">
              <img src={me.avatarUrl} alt={me.name} />
              <img src={wife.avatarUrl} alt={wife.name} />
            </div>
            <span className="landing-card-kicker">Shared Session</span>
            <strong className="landing-card-title">
              Together ({me.name} &amp; {wife.name})
            </strong>
            <span className="landing-card-desc">
              Train the same workout side by side and rotate turns during the rest timer.
            </span>
            <span className="landing-card-cta cta-emerald">Select Together →</span>
          </button>

          <button
            type="button"
            className="landing-card card-me"
            onClick={() => onSelectSession('solo', me.id)}
          >
            <div className="landing-avatar-single">
              <img src={me.avatarUrl} alt={me.name} />
            </div>
            <span className="landing-card-kicker">{me.goalTitle}</span>
            <strong className="landing-card-title">{me.name} Only</strong>
            <span className="landing-card-desc">
              {me.goalMode === 'lose_weight'
                ? `${me.currentWeightKg} kg → ${me.targetWeightKg} kg target · Rolling Day ${me.programCursor + 1}`
                : `${me.goalTitle} · Rolling Day ${me.programCursor + 1}`}
            </span>
            <span className="landing-card-cta cta-blue">Select {me.name} →</span>
          </button>

          <button
            type="button"
            className="landing-card card-wife"
            onClick={() => onSelectSession('solo', wife.id)}
          >
            <div className="landing-avatar-single">
              <img src={wife.avatarUrl} alt={wife.name} />
            </div>
            <span className="landing-card-kicker">{wife.goalTitle}</span>
            <strong className="landing-card-title">{wife.name} Only</strong>
            <span className="landing-card-desc">
              {wife.goalTitle} · {wife.weeklyTargetDays} days/week pace · Day {wife.programCursor + 1}
            </span>
            <span className="landing-card-cta cta-amber">Select {wife.name} →</span>
          </button>
        </div>
      </main>
    </div>
  );
}
