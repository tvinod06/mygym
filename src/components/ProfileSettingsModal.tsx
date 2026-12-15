import { useEffect, useState, type FormEvent } from 'react';
import type { GoalMode, UserProfile } from '../types/gym';

interface ProfileSettingsModalProps {
  open: boolean;
  profiles: UserProfile[];
  activeProfileId: string;
  householdId: string;
  onChangeHouseholdId: (newId: string) => void;
  onSaveProfile: (updated: UserProfile) => void;
  onAddProfile: (newProfile: UserProfile) => void;
  onClose: () => void;
}

export function ProfileSettingsModal({
  open,
  profiles,
  activeProfileId,
  householdId,
  onChangeHouseholdId,
  onSaveProfile,
  onAddProfile,
  onClose,
}: ProfileSettingsModalProps) {
  const [selectedId, setSelectedId] = useState(activeProfileId);
  const current = profiles.find((p) => p.id === selectedId) ?? profiles[0];

  const [name, setName] = useState(current.name);
  const [goalMode, setGoalMode] = useState<GoalMode>(current.goalMode);
  const [goalTitle, setGoalTitle] = useState(current.goalTitle);
  const [currentWeightKg, setCurrentWeightKg] = useState(String(current.currentWeightKg));
  const [targetWeightKg, setTargetWeightKg] = useState(String(current.targetWeightKg));
  const [weeklyTargetDays, setWeeklyTargetDays] = useState(String(current.weeklyTargetDays));
  const [weeklyTargetMinutes, setWeeklyTargetMinutes] = useState(
    String(current.weeklyTargetMinutes),
  );
  const [householdDraft, setHouseholdDraft] = useState(householdId);

  const syncFields = (profile: UserProfile) => {
    setSelectedId(profile.id);
    setName(profile.name);
    setGoalMode(profile.goalMode);
    setGoalTitle(profile.goalTitle);
    setCurrentWeightKg(String(profile.currentWeightKg));
    setTargetWeightKg(String(profile.targetWeightKg));
    setWeeklyTargetDays(String(profile.weeklyTargetDays));
    setWeeklyTargetMinutes(String(profile.weeklyTargetMinutes));
  };

  useEffect(() => {
    if (open) {
      setHouseholdDraft(householdId);
      const target = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
      if (target) syncFields(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeProfileId, householdId]);

  if (!open) return null;

  const handleGoalModeChange = (mode: GoalMode) => {
    setGoalMode(mode);
    if (mode === 'build_fit') {
      setTargetWeightKg(currentWeightKg);
      if (goalTitle.toLowerCase().includes('loss')) {
        setGoalTitle('Get Fit & Strong');
      }
    } else if (goalTitle === 'Get Fit & Strong') {
      setGoalTitle('Fat Loss & Muscle');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (householdDraft.trim() && householdDraft.trim() !== householdId) {
      onChangeHouseholdId(householdDraft.trim());
    }
    const curW = Number(currentWeightKg) || current.currentWeightKg;
    const tgtW = goalMode === 'build_fit' ? curW : Number(targetWeightKg) || current.targetWeightKg;
    onSaveProfile({
      ...current,
      name: name.trim() || current.name,
      goalMode,
      goalTitle: goalTitle.trim() || current.goalTitle,
      currentWeightKg: curW,
      targetWeightKg: tgtW,
      weeklyTargetDays: Math.min(7, Math.max(1, Number(weeklyTargetDays) || 5)),
      weeklyTargetMinutes: Math.max(60, Number(weeklyTargetMinutes) || 250),
    });
    onClose();
  };

  const handleAdd = () => {
    const idx = profiles.length + 1;
    const created: UserProfile = {
      id: `user-${Date.now()}`,
      name: `Member ${idx}`,
      avatarUrl: idx % 2 === 0 ? '/images/juice-7.jpg' : '/images/juice-6.jpg',
      goalMode: 'build_fit',
      goalTitle: 'Get Fit & Strong',
      startWeightKg: 68,
      currentWeightKg: 68,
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
          Update Profile &amp; Fitness Goal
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
          <div className="modal-field">
            <label>Primary Fitness Preference</label>
            <div className="mode-toggle" role="group" aria-label="Primary Goal Mode">
              <button
                type="button"
                className={`mode-btn ${goalMode === 'lose_weight' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => handleGoalModeChange('lose_weight')}
              >
                Lose Weight + Muscle
              </button>
              <button
                type="button"
                className={`mode-btn ${goalMode === 'build_fit' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => handleGoalModeChange('build_fit')}
              >
                Get Fit (No Weight Loss)
              </button>
            </div>
          </div>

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
              <label htmlFor="profGoalInput">Goal Label</label>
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

            {goalMode === 'lose_weight' ? (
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
            ) : (
              <div className="modal-field">
                <label htmlFor="profTargetMin">Weekly Active Goal (min)</label>
                <input
                  id="profTargetMin"
                  type="number"
                  step="10"
                  value={weeklyTargetMinutes}
                  onChange={(e) => setWeeklyTargetMinutes(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="modal-field-grid">
            <div className="modal-field">
              <label htmlFor="profWeeklyDays">Target Workout Days / Week</label>
              <input
                id="profWeeklyDays"
                type="number"
                min="1"
                max="7"
                value={weeklyTargetDays}
                onChange={(e) => setWeeklyTargetDays(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label htmlFor="householdSyncInput">Cloudflare Sync Room ID</label>
              <input
                id="householdSyncInput"
                value={householdDraft}
                onChange={(e) => setHouseholdDraft(e.target.value)}
                placeholder="default-home"
              />
            </div>
          </div>

          <div className="modal-actions-end">
            <button type="button" className="modal-close" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="modal-save">
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
