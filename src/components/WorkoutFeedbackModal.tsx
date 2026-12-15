import { useState, type FormEvent } from 'react';
import type { WorkoutFeeling } from '../types/gym';

interface WorkoutFeedbackModalProps {
  open: boolean;
  dayNumber: number;
  dayTitle: string;
  exercisesDoneCount: number;
  exercisesTotalCount: number;
  caloriesEstimate: number;
  onSaveFeedback: (feeling: WorkoutFeeling, note?: string) => void;
  onClose: () => void;
}

export function WorkoutFeedbackModal({
  open,
  dayNumber,
  dayTitle,
  exercisesDoneCount,
  exercisesTotalCount,
  caloriesEstimate,
  onSaveFeedback,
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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workoutFeedbackTitle"
    >
      <div className="modal-card">
        <div className="panel-header">
          <div>
            <h2 className="modal-title" id="workoutFeedbackTitle">
              Day {dayNumber} Completed · {dayTitle}
            </h2>
            <p className="modal-desc">
              Marked done in Cloudflare tracking ({exercisesDoneCount}/{exercisesTotalCount} workouts · ~{caloriesEstimate} kcal). How did today&apos;s session feel?
            </p>
          </div>
          <span className="conflict-badge">Done ✓</span>
        </div>

        <form onSubmit={handleSubmit} className="modal-options">
          <div className="mode-toggle" role="group" aria-label="Session Effort Feedback">
            <button
              type="button"
              className={`mode-btn ${feeling === 'easy' ? 'active' : ''}`}
              style={{ flex: 1, padding: '10px 12px' }}
              onClick={() => setFeeling('easy')}
            >
              Easy (Can Add Weight)
            </button>
            <button
              type="button"
              className={`mode-btn ${feeling === 'just_right' ? 'active' : ''}`}
              style={{ flex: 1, padding: '10px 12px' }}
              onClick={() => setFeeling('just_right')}
            >
              Just Right
            </button>
            <button
              type="button"
              className={`mode-btn ${feeling === 'tough' ? 'active' : ''}`}
              style={{ flex: 1, padding: '10px 12px' }}
              onClick={() => setFeeling('tough')}
            >
              Tough (Keep Same)
            </button>
          </div>

          <div className="modal-field">
            <label htmlFor="feedbackNoteInput">Workout Note (optional)</label>
            <input
              id="feedbackNoteInput"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Increased bench press to 65 lb cleanly"
            />
          </div>

          <div className="modal-actions-end">
            <button type="button" className="modal-close" onClick={onClose}>
              Skip Note
            </button>
            <button type="submit" className="modal-save">
              Save Feedback
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
