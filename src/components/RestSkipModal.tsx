import { getWeeklyStats } from '../lib/workoutEngine';
import type { UserProfile } from '../types/gym';

interface RestSkipModalProps {
  open: boolean;
  profiles: UserProfile[];
  onLogRest: (target: 'all' | string) => void;
  onClose: () => void;
}

export function RestSkipModal({
  open,
  profiles,
  onLogRest,
  onClose,
}: RestSkipModalProps) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restModalTitle"
    >
      <div className="modal-card">
        <h2 className="modal-title" id="restModalTitle">
          Log a Rest or Skipped Day
        </h2>
        <p className="modal-desc">
          Take 1–2 flexible days whenever needed. Your 5-day rolling sequence stays intact and shifts forward automatically without breaking progress.
        </p>

        <div className="modal-options">
          {profiles.map((p) => {
            const stats = getWeeklyStats(p);
            return (
              <button
                key={p.id}
                className="modal-opt-btn"
                onClick={() => onLogRest(p.id)}
              >
                <span>{p.name} only</span>
                <span className="modal-opt-sub">
                  Shift {p.name}&apos;s plan (+1d) · {stats.restsLast7Days}/2 skips used
                </span>
              </button>
            );
          })}

          <button className="modal-opt-btn" onClick={() => onLogRest('all')}>
            <span>Both (Household Rest Day)</span>
            <span className="modal-opt-sub">Roll entire plan +1 day</span>
          </button>
        </div>

        <button className="modal-close" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
