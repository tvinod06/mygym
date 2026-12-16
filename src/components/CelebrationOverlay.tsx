interface CelebrationOverlayProps {
  open: boolean;
  exerciseName: string;
  weightLabel: string;
  caloriesBurned: number;
  workoutNumber: number;
  totalWorkouts: number;
  nextExerciseName?: string;
  onContinue: () => void;
}

const APPRECIATION_LINES = [
  'Strong form and clean reps — your consistency is paying off!',
  'Another workout checked off! Keep that momentum flowing.',
  'Great effort and steady pace — hydrated and ready for the next move!',
  'Power through! Every set builds strength and stamina.',
];

export function CelebrationOverlay({
  open,
  exerciseName,
  weightLabel,
  caloriesBurned,
  workoutNumber,
  totalWorkouts,
  nextExerciseName,
  onContinue,
}: CelebrationOverlayProps) {
  if (!open) return null;

  const line = APPRECIATION_LINES[workoutNumber % APPRECIATION_LINES.length];

  return (
    <div
      className="modal-backdrop celebration-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workoutCelebrateTitle"
    >
      <div className="celebration-card">
        <div className="confetti-burst" aria-hidden="true">
          <span className="conf-dot c1" />
          <span className="conf-dot c2" />
          <span className="conf-dot c3" />
          <span className="conf-dot c4" />
          <span className="conf-dot c5" />
          <span className="conf-dot c6" />
        </div>

        <div className="celebration-trophy" aria-hidden="true">
          <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>

        <span className="celebration-kicker">
          Workout {workoutNumber} of {totalWorkouts} Complete
        </span>
        <h2 className="celebration-title" id="workoutCelebrateTitle">
          {exerciseName} Crushed!
        </h2>
        <p className="celebration-sub">{line}</p>

        <div className="celebration-metrics">
          <div className="celebration-stat">
            <span className="celebration-stat-label">Logged Weight</span>
            <strong className="celebration-stat-val">{weightLabel || 'Completed'}</strong>
          </div>
          <div className="celebration-stat">
            <span className="celebration-stat-label">Calories Burned</span>
            <strong className="celebration-stat-val">~{caloriesBurned} kcal</strong>
          </div>
        </div>

        <button type="button" className="action-btn btn-start celebration-cta" onClick={onContinue}>
          {nextExerciseName ? `Next: ${nextExerciseName} →` : 'Continue →'}
        </button>
      </div>
    </div>
  );
}
