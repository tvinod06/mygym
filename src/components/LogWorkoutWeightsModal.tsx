import { useEffect, useState, type FormEvent } from 'react';
import type { Equipment, ExerciseItem, SessionMode, UserProfile } from '../types/gym';

interface LogWorkoutWeightsModalProps {
  open: boolean;
  exercise: ExerciseItem;
  sessionMode: SessionMode;
  profiles: UserProfile[];
  activeProfile: UserProfile;
  initialWeights: Record<string, string>;
  onSaveWeights: (weightsByProfileId: Record<string, string>) => void;
  onClose: () => void;
}

function getPresetsForEquipment(equipment: Equipment[]): string[] {
  if (equipment.includes('treadmill')) {
    return ['5% Incline', '7% Incline', '8% Incline', '10% Incline', '4% Jog'];
  }
  if (equipment.includes('dumbbells') && !equipment.includes('barbell')) {
    return ['5 lb/hand', '10 lb/hand', '15 lb/hand', '20 lb/hand', '25 lb/hand', '30 lb/hand'];
  }
  if (equipment.includes('bench') && !equipment.includes('barbell')) {
    return ['Bodyweight', '10 lb', '20 lb', '30 lb', '40 lb'];
  }
  return ['25 lb', '35 lb', '45 lb', '55 lb', '65 lb', '75 lb', '85 lb', '95 lb', '105 lb'];
}

function bumpWeightString(current: string, delta: number): string {
  const match = current.match(/^(\d+(?:\.\d+)?)(.*)$/);
  if (!match) return delta > 0 ? '25 lb' : '15 lb';
  const num = Math.max(0, Number(match[1]) + delta);
  const suffix = match[2] || ' lb';
  return `${num}${suffix}`;
}

export function LogWorkoutWeightsModal({
  open,
  exercise,
  sessionMode,
  profiles,
  activeProfile,
  initialWeights,
  onSaveWeights,
  onClose,
}: LogWorkoutWeightsModalProps) {
  const targetProfiles =
    sessionMode === 'together' && profiles.length >= 2
      ? [profiles[0], profiles[1]]
      : [activeProfile];

  const [values, setValues] = useState<Record<string, string>>(initialWeights);

  useEffect(() => {
    if (open) {
      setValues(initialWeights);
    }
  }, [open, initialWeights]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveWeights(values);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logWeightsTitle"
    >
      <div className="modal-card" style={{ width: 620 }}>
        <div className="panel-header">
          <div>
            <h2 className="modal-title" id="logWeightsTitle">
              Log Weights Used · {exercise.name}
            </h2>
            <p className="modal-desc">
              Pick the weight you lifted to mark this workout Done and save it to Cloudflare tracking.
            </p>
          </div>
          <span className="conflict-badge">{exercise.setsCount} Sets</span>
        </div>

        <form onSubmit={handleSubmit} className="modal-options">
          {targetProfiles.map((prof, idx) => {
            const partnerInfo =
              sessionMode === 'together'
                ? idx === 0
                  ? exercise.partnerA
                  : exercise.partnerB
                : null;
            const moveName = partnerInfo ? partnerInfo.exerciseName : exercise.name;
            const equip = partnerInfo ? partnerInfo.equipment : exercise.equipment;
            const suggested = partnerInfo ? partnerInfo.suggestedWeight : exercise.suggestedWeight;
            const presets = getPresetsForEquipment(equip);
            const val = values[prof.id] ?? suggested;

            return (
              <div key={prof.id} className="weight-log-card">
                <div className="panel-header">
                  <div className="cal-person-header">
                    <img className="cal-avatar" src={prof.avatarUrl} alt={prof.name} />
                    <div className="cal-person-meta">
                      <span className="cal-person-name">
                        {prof.name} · {moveName}
                      </span>
                      <span className="cal-person-goal">Suggested: {suggested}</span>
                    </div>
                  </div>
                </div>

                <div className="weight-preset-row">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`mini-pill-btn ${val === preset ? 'active-pill' : ''}`}
                      onClick={() => setValues((prev) => ({ ...prev, [prof.id]: preset }))}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="media-url-form">
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() =>
                      setValues((prev) => ({
                        ...prev,
                        [prof.id]: bumpWeightString(val, -5),
                      }))
                    }
                  >
                    -5 lb
                  </button>
                  <input
                    className="media-url-input"
                    value={val}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [prof.id]: e.target.value }))
                    }
                    aria-label={`${prof.name} weight used`}
                  />
                  <button
                    type="button"
                    className="mini-pill-btn"
                    onClick={() =>
                      setValues((prev) => ({
                        ...prev,
                        [prof.id]: bumpWeightString(val, 5),
                      }))
                    }
                  >
                    +5 lb
                  </button>
                </div>
              </div>
            );
          })}

          <div className="modal-actions-end">
            <button type="button" className="modal-close" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="modal-save">
              Save Weight &amp; Mark Done
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
