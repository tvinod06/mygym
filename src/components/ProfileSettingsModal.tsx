import { useState, type FormEvent } from 'react';
import type { UserProfile } from '../types/gym';

interface ProfileSettingsModalProps {
  open: boolean;
  profiles: UserProfile[];
  activeProfileId: string;
  onSaveProfile: (updated: UserProfile) => void;
  onAddProfile: (newProfile: UserProfile) => void;
  onClose: () => void;
}

export function ProfileSettingsModal({
  open,
  profiles,
  activeProfileId,
  onSaveProfile,
  onAddProfile,
  onClose,
}: ProfileSettingsModalProps) {
  const [selectedId, setSelectedId] = useState(activeProfileId);
  const current = profiles.find((p) => p.id === selectedId) ?? profiles[0];

  const [name, setName] = useState(current.name);
  const [goalTitle, setGoalTitle] = useState(current.goalTitle);
  const [currentWeightKg, setCurrentWeightKg] = useState(String(current.currentWeightKg));
  const [targetWeightKg, setTargetWeightKg] = useState(String(current.targetWeightKg));
  const [muscleMassKg, setMuscleMassKg] = useState(String(current.muscleMassKg));
  const [targetMuscleMassKg, setTargetMuscleMassKg] = useState(String(current.targetMuscleMassKg));

  if (!open) return null;

  const syncFields = (profile: UserProfile) => {
    setSelectedId(profile.id);
    setName(profile.name);
    setGoalTitle(profile.goalTitle);
    setCurrentWeightKg(String(profile.currentWeightKg));
    setTargetWeightKg(String(profile.targetWeightKg));
    setMuscleMassKg(String(profile.muscleMassKg));
    setTargetMuscleMassKg(String(profile.targetMuscleMassKg));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      ...current,
      name: name.trim() || current.name,
      goalTitle: goalTitle.trim() || current.goalTitle,
      currentWeightKg: Number(currentWeightKg) || current.currentWeightKg,
      targetWeightKg: Number(targetWeightKg) || current.targetWeightKg,
      muscleMassKg: Number(muscleMassKg) || current.muscleMassKg,
      targetMuscleMassKg: Number(targetMuscleMassKg) || current.targetMuscleMassKg,
    });
    onClose();
  };

  const handleAdd = () => {
    const idx = profiles.length + 1;
    const created: UserProfile = {
      id: `user-${Date.now()}`,
      name: `Member ${idx}`,
      avatarUrl: idx % 2 === 0 ? '/images/juice-7.jpg' : '/images/juice-6.jpg',
      goalTitle: 'Strength & Conditioning',
      startWeightKg: 72,
      currentWeightKg: 72,
      targetWeightKg: 68,
      muscleMassKg: 48,
      targetMuscleMassKg: 50,
      weeklyTargetDays: 5,
      weeklyTargetMinutes: 250,
      programCursor: 0,
      restOffsetDays: 0,
      history: [],
    };
    onAddProfile(created);
    syncFields(created);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profileModalTitle"
    >
      <div className="modal-card">
        <h2 className="modal-title" id="profileModalTitle">
          Profiles &amp; Weight Goals
        </h2>

        <div className="profile-group" style={{ flexWrap: 'wrap' }}>
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`profile-chip ${p.id === current.id ? 'active' : ''}`}
              onClick={() => syncFields(p)}
            >
              <img src={p.avatarUrl} alt={p.name} />
              <span>{p.name}</span>
            </button>
          ))}
          <button type="button" className="mini-pill-btn" onClick={handleAdd}>
            + Add Profile
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-options">
          <div className="modal-field-grid">
            <div className="modal-field">
              <label htmlFor="profNameInput">Profile Name</label>
              <input
                id="profNameInput"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label htmlFor="profGoalInput">Fitness Goal</label>
              <input
                id="profGoalInput"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-field-grid">
            <div className="modal-field">
              <label htmlFor="profCurWeight">Current Weight (kg)</label>
              <input
                id="profCurWeight"
                type="number"
                step="0.1"
                value={currentWeightKg}
                onChange={(e) => setCurrentWeightKg(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label htmlFor="profTargetWeight">Target Weight (kg)</label>
              <input
                id="profTargetWeight"
                type="number"
                step="0.1"
                value={targetWeightKg}
                onChange={(e) => setTargetWeightKg(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-field-grid">
            <div className="modal-field">
              <label htmlFor="profMuscle">Current Muscle (kg)</label>
              <input
                id="profMuscle"
                type="number"
                step="0.1"
                value={muscleMassKg}
                onChange={(e) => setMuscleMassKg(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label htmlFor="profTargetMuscle">Target Muscle (kg)</label>
              <input
                id="profTargetMuscle"
                type="number"
                step="0.1"
                value={targetMuscleMassKg}
                onChange={(e) => setTargetMuscleMassKg(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-actions-end">
            <button type="button" className="modal-close" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="modal-save">
              Save Goal
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
