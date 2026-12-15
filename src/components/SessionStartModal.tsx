import type { SessionMode, UserProfile } from '../types/gym';

interface SessionStartModalProps {
  open: boolean;
  profiles: UserProfile[];
  onChoose: (mode: SessionMode, profileId?: string) => void;
  onClose: () => void;
}

export function SessionStartModal({
  open,
  profiles,
  onChoose,
  onClose,
}: SessionStartModalProps) {
  if (!open) return null;

  const p1 = profiles[0];
  const p2 = profiles[1];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sessionStartTitle"
    >
      <div className="modal-card">
        <h2 className="modal-title" id="sessionStartTitle">
          Start Today&apos;s Gym Session
        </h2>
        <p className="modal-desc">
          Are you training together or solo today? Partner mode pairs the same muscle groups with zero equipment overlap across your treadmill, bench, dumbbells, and barbell.
        </p>

        <div className="modal-options">
          {p1 && p2 && (
            <button
              className="modal-opt-btn"
              autoFocus
              onClick={() => onChoose('together')}
            >
              <span>Together · {p1.name} &amp; {p2.name}</span>
              <span className="modal-opt-sub">Same muscle · No conflict</span>
            </button>
          )}

          {profiles.map((profile) => (
            <button
              key={profile.id}
              className="modal-opt-btn"
              onClick={() => onChoose('solo', profile.id)}
            >
              <span>Solo · {profile.name}</span>
              <span className="modal-opt-sub">
                {profile.goalMode === 'lose_weight'
                  ? `${profile.currentWeightKg} → ${profile.targetWeightKg} kg · ${profile.goalTitle}`
                  : `${profile.goalTitle} · ${profile.weeklyTargetDays} days/wk`}
              </span>
            </button>
          ))}
        </div>

        <button className="modal-close" onClick={onClose}>
          Continue
        </button>
      </div>
    </div>
  );
}
