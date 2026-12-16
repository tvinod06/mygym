import { useState, type FormEvent } from 'react';
import type { WorkoutFeeling } from '../types/gym';

interface WorkoutFeedbackModalProps {
  open: boolean;
  dayNumber: number;
  dayTitle: string;
  exercisesDoneCount: number;
  exercisesTotalCount: number;
  caloriesEstimate: number;
  dailyStreak: number;
  weeklyStreak: number;
  onSaveFeedback: (feeling: WorkoutFeeling, note?: string) => void;
  onOpenCatchupDay6?: () => void;
  onClose: () => void;
}

export function WorkoutFeedbackModal({
  open,
  dayNumber,
  dayTitle,
  exercisesDoneCount,
  exercisesTotalCount,
  caloriesEstimate,
  dailyStreak,
  weeklyStreak,
  onSaveFeedback,
  onOpenCatchupDay6,
  onClose,
}: WorkoutFeedbackModalProps) {
  const [feeling, setFeeling] = useState<WorkoutFeeling>('just_right');
  const [note, setNote] = useState('');

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveFeedback(feeling, note);
    setNote('');
  };

  return (
    <div
      className="modal-backdrop celebration-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workoutFeedbackTitle"
    >
      <div className="modal-card celebration-day-card">
        <div className="confetti-burst" aria-hidden="true">
          <span className="conf-dot c1" />
          <span className="conf-dot c2" />
          <span className="conf-dot c3" />
          <span className="conf-dot c4" />
          <span className="conf-dot c5" />
          <span className="conf-dot c6" />
        </div>

        <div className="day-trophy-hero">
          <div className="celebration-trophy gold" aria-hidden="true">
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
              <path d="M4 22h16" />
              <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
              <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
            </svg>
          </div>
          <span className="celebration-kicker">Full Day Complete · Outstanding Work!</span>
          <h2 className="celebration-title" id="workoutFeedbackTitle">
            Day {dayNumber} Finished: {dayTitle}
          </h2>
          <p className="celebration-sub">
            Way to show up today! All completed sets and weights are saved to your household cloud history.
          </p>
        </div>

        <div className="celebration-metrics three-col">
          <div className="celebration-stat">
            <span className="celebration-stat-label">Workouts Done</span>
            <strong className="celebration-stat-val">
              {exercisesDoneCount} / {exercisesTotalCount}
            </strong>
          </div>
          <div className="celebration-stat">
            <span className="celebration-stat-label">Est. Burn</span>
            <strong className="celebration-stat-val">~{caloriesEstimate} kcal</strong>
          </div>
          <div className="celebration-stat">
            <span className="celebration-stat-label">Active Streak</span>
            <strong className="celebration-stat-val">
              {dailyStreak}d · {weeklyStreak}w
            </strong>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="modal-options">
          <span className="panel-title">How did today&apos;s session feel?</span>
          <div className="feeling-row" role="group" aria-label="Session Effort Feedback">
            <button
              type="button"
              className={`feeling-btn ${feeling === 'easy' ? 'active' : ''}`}
              onClick={() => setFeeling('easy')}
            >
              Easy (Add Weight Next Time)
            </button>
            <button
              type="button"
              className={`feeling-btn ${feeling === 'just_right' ? 'active' : ''}`}
              onClick={() => setFeeling('just_right')}
            >
              Just Right
            </button>
            <button
              type="button"
              className={`feeling-btn ${feeling === 'tough' ? 'active' : ''}`}
              onClick={() => setFeeling('tough')}
            >
              Tough (Keep Same Load)
            </button>
          </div>

          <div className="modal-field">
            <label htmlFor="feedbackNoteInput">Session Note (optional)</label>
            <input
              id="feedbackNoteInput"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Great energy today, bumped squats +5 lb"
            />
          </div>

          <div className="day-complete-actions">
            <button type="submit" className="action-btn btn-start" style={{ flex: 1 }}>
              Save &amp; Back to Home
            </button>
            {onOpenCatchupDay6 && dayNumber !== 6 && (
              <button
                type="button"
                className="action-btn btn-complete"
                onClick={onOpenCatchupDay6}
              >
                Bonus / Catch-Up Day 6 →
              </button>
            )}
            <button type="button" className="nav-step-btn" onClick={onClose}>
              Dismiss
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
