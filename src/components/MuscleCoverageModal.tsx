import { FIVE_DAY_PROGRAM, HOME_EQUIPMENT_SPECS } from '../data/program';
import { auditFullBodyMuscleCoverage } from '../lib/workoutEngine';

interface MuscleCoverageModalProps {
  open: boolean;
  onClose: () => void;
}

export function MuscleCoverageModal({ open, onClose }: MuscleCoverageModalProps) {
  if (!open) return null;

  const coreAudit = auditFullBodyMuscleCoverage(FIVE_DAY_PROGRAM, { includeOptional: false });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="muscleAuditTitle"
    >
      <div className="modal-card calendar-modal-card">
        <div className="panel-header">
          <div>
            <h2 className="modal-title" id="muscleAuditTitle">
              Full-Body Muscle Coverage ({coreAudit.coveredCount}/{coreAudit.totalMuscles} Trained in Days 1–5)
            </h2>
            <p className="modal-desc">
              Every major muscle group is covered across Days 1–5. Day 6 is an optional bonus/HIIT or spillover day.
            </p>
          </div>
          <span className="conflict-badge">
            {coreAudit.missing.length === 0 ? '100% Full-Body Coverage' : `Missing: ${coreAudit.missing.join(', ')}`}
          </span>
        </div>

        <div className="equip-specs-banner">
          <div>
            <strong>Bench:</strong> {HOME_EQUIPMENT_SPECS.bench}
          </div>
          <div>
            <strong>Weights:</strong> {HOME_EQUIPMENT_SPECS.weights}
          </div>
          <div>
            <strong>Cardio:</strong> {HOME_EQUIPMENT_SPECS.cardio}
          </div>
        </div>

        <div className="muscle-audit-grid">
          {coreAudit.breakdown.map((item) => (
            <div key={item.muscle} className={`muscle-audit-card ${item.covered ? 'covered' : 'missing'}`}>
              <div className="panel-header">
                <span className="partner-name" style={{ color: 'var(--accent-green)' }}>
                  {item.muscle}
                </span>
                <span className="panel-meta">
                  {item.days.map((d) => `D${d.dayNumber}`).join(' · ')}
                </span>
              </div>
              <span className="partner-sub">
                {item.days.map((d) => d.exercises.join(', ')).join(' · ')}
              </span>
            </div>
          ))}
        </div>

        <div className="modal-actions-end">
          <button className="modal-save" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
