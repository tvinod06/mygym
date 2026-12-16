import { useEffect, useState, type FormEvent } from 'react';
import { isWeeklyWeightCheckinDue } from '../lib/workoutEngine';
import type { UserProfile } from '../types/gym';

interface WeightCheckinModalProps {
  open: boolean;
  profiles: UserProfile[];
  defaultProfileId: string;
  onLogWeight: (profileId: string, weightKg: number, note?: string) => void;
  onClose: () => void;
}

export function WeightCheckinModal({
  open,
  profiles,
  defaultProfileId,
  onLogWeight,
  onClose,
}: WeightCheckinModalProps) {
  const weightProfiles = profiles.filter((p) => p.goalMode === 'lose_weight');
  const initialProfile =
    weightProfiles.find((p) => p.id === defaultProfileId) ??
    weightProfiles[0] ??
    profiles[0];

  const [selectedId, setSelectedId] = useState(initialProfile.id);
  const current = profiles.find((p) => p.id === selectedId) ?? initialProfile;

  const [weightInput, setWeightInput] = useState(String(current.currentWeightKg));
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    if (open) {
      const target =
        weightProfiles.find((p) => p.id === defaultProfileId) ??
        weightProfiles[0] ??
        profiles[0];
      if (target) {
        setSelectedId(target.id);
        setWeightInput(String(target.currentWeightKg));
        setNoteInput('');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const status = isWeeklyWeightCheckinDue(current);
  const rawLogs = current.weightLog ?? [];
  const chartPoints =
    rawLogs.length > 0
      ? rawLogs
      : [{ id: 'start', dateISO: 'Start', weightKg: current.startWeightKg }];

  const numericWeight = Number(weightInput) || current.currentWeightKg;
  const lostKg = Number((current.startWeightKg - current.currentWeightKg).toFixed(1));
  const remainingKg = Number((current.currentWeightKg - current.targetWeightKg).toFixed(1));

  // Compute SVG trend line coordinates
  const allVals = [
    ...chartPoints.map((p) => p.weightKg),
    current.startWeightKg,
    current.targetWeightKg,
  ];
  const minVal = Math.min(...allVals) - 1;
  const maxVal = Math.max(...allVals) + 1;
  const span = Math.max(1, maxVal - minVal);

  const svgW = 420;
  const svgH = 120;
  const padX = 16;
  const padY = 14;

  const toX = (idx: number, total: number) =>
    total <= 1 ? svgW / 2 : padX + (idx / (total - 1)) * (svgW - padX * 2);
  const toY = (kg: number) =>
    padY + ((maxVal - kg) / span) * (svgH - padY * 2);

  const targetY = toY(current.targetWeightKg);
  const polylinePts = chartPoints
    .map((pt, i) => `${toX(i, chartPoints.length).toFixed(1)},${toY(pt.weightKg).toFixed(1)}`)
    .join(' ');

  const stepWeight = (delta: number) => {
    const next = Math.max(35, Math.min(250, Number((numericWeight + delta).toFixed(1))));
    setWeightInput(String(next));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (numericWeight < 35 || numericWeight > 250) return;
    onLogWeight(current.id, numericWeight, noteInput);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weightModalTitle"
    >
      <div className="modal-card" style={{ width: 540 }}>
        <div className="panel-header">
          <div>
            <h2 className="modal-title" id="weightModalTitle">
              Weekly Weight Check-In
            </h2>
            <p className="modal-desc">
              {status.due
                ? status.daysSinceLast === null
                  ? 'Log your baseline weigh-in to start weekly tracking.'
                  : `Weekly check-in due (${status.daysSinceLast} days since last weigh-in).`
                : `Checked in ${status.daysSinceLast === 0 ? 'today' : `${status.daysSinceLast}d ago`} · Saved to Cloudflare`}
            </p>
          </div>
          <span className="conflict-badge">
            {current.currentWeightKg} → {current.targetWeightKg} kg
          </span>
        </div>

        {profiles.length > 1 && (
          <div className="profile-group">
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`profile-chip ${p.id === current.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedId(p.id);
                  setWeightInput(String(p.currentWeightKg));
                }}
              >
                <img src={p.avatarUrl} alt={p.name} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Quick Stats */}
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">Total Change</span>
            <span className="stat-val">
              {lostKg >= 0 ? `-${lostKg} kg` : `+${Math.abs(lostKg)} kg`}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">To Target ({current.targetWeightKg} kg)</span>
            <span className="stat-val">
              {remainingKg > 0 ? `${remainingKg} kg left` : 'Goal Reached'}
            </span>
          </div>
        </div>

        {/* SVG Weekly Progress Chart */}
        <div className="weight-chart-box">
          <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" height="120" aria-label="Weight progress chart">
            <line
              x1={padX}
              y1={targetY}
              x2={svgW - padX}
              y2={targetY}
              stroke="#059669"
              strokeWidth="1.8"
              strokeDasharray="5 5"
            />
            <text x={svgW - padX} y={targetY - 5} fill="#059669" fontSize="11" fontWeight="700" textAnchor="end">
              Target {current.targetWeightKg} kg
            </text>
            {chartPoints.length > 1 && (
              <polyline
                fill="none"
                stroke="#2563eb"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePts}
              />
            )}
            {chartPoints.map((pt, i) => (
              <circle
                key={pt.id}
                cx={toX(i, chartPoints.length)}
                cy={toY(pt.weightKg)}
                r="5"
                fill="#2563eb"
              />
            ))}
          </svg>
        </div>

        <form onSubmit={handleSubmit} className="modal-options">
          <div className="weight-stepper-row">
            <button type="button" className="mini-pill-btn" onClick={() => stepWeight(-0.5)}>
              -0.5
            </button>
            <button type="button" className="mini-pill-btn" onClick={() => stepWeight(-0.1)}>
              -0.1
            </button>
            <input
              className="weight-big-input"
              type="number"
              step="0.1"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              aria-label="Current weight in kilograms"
            />
            <button type="button" className="mini-pill-btn" onClick={() => stepWeight(0.1)}>
              +0.1
            </button>
            <button type="button" className="mini-pill-btn" onClick={() => stepWeight(0.5)}>
              +0.5
            </button>
          </div>

          <div className="modal-field">
            <label htmlFor="weightNoteInput">Weekly Note (optional)</label>
            <input
              id="weightNoteInput"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="e.g., Morning weigh-in, Week 2"
            />
          </div>

          {rawLogs.length > 0 && (
            <div className="weight-history-list">
              {[...rawLogs]
                .slice(-5)
                .reverse()
                .map((entry, idx, arr) => {
                  const prev = arr[idx + 1];
                  const delta = prev ? Number((entry.weightKg - prev.weightKg).toFixed(1)) : null;
                  return (
                    <div key={entry.id} className="weight-history-row">
                      <span>
                        {entry.dateISO}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </span>
                      <span>
                        <strong>{entry.weightKg} kg</strong>
                        {delta !== null && (
                          <span style={{ color: delta <= 0 ? 'var(--accent-green)' : 'var(--accent-rose)', marginLeft: 8 }}>
                            {delta > 0 ? `+${delta}` : delta} kg
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}

          <div className="modal-actions-end">
            <button type="button" className="modal-close" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="modal-save">
              Save Weigh-In
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
