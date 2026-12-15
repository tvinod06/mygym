import { useMemo, useState } from 'react';
import { getRollingPlanSlots, getTodayISO } from '../lib/workoutEngine';
import type { UserProfile, WorkoutDay } from '../types/gym';

interface CalendarModalProps {
  open: boolean;
  profiles: UserProfile[];
  program: WorkoutDay[];
  onToggleDay: (
    profileId: string,
    dateISO: string,
    nextStatus: 'completed' | 'rest' | 'clear',
    dayNumber: number,
    dayTitle: string,
  ) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarModal({
  open,
  profiles,
  program,
  onToggleDay,
  onClose,
}: CalendarModalProps) {
  const [monthOffset, setMonthOffset] = useState(0);

  const viewDate = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + monthOffset);
    return d;
  }, [monthOffset]);

  if (!open) return null;

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = viewDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  const todayISO = getTodayISO();

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendarModalTitle"
    >
      <div className="modal-card calendar-modal-card">
        <div className="panel-header">
          <div>
            <h2 className="modal-title" id="calendarModalTitle">
              Workout &amp; Rest Calendar
            </h2>
            <p className="modal-desc">
              Separate schedule per person. Click any date to toggle Done → Rest → Clear.
            </p>
          </div>
          <div className="exercise-nav-pills">
            <button
              className="mini-pill-btn"
              onClick={() => setMonthOffset((m) => m - 1)}
            >
              ← Prev
            </button>
            <span className="today-pill" style={{ padding: '6px 12px', fontSize: 13 }}>
              <strong>{monthLabel}</strong>
            </span>
            <button
              className="mini-pill-btn"
              onClick={() => setMonthOffset((m) => m + 1)}
            >
              Next →
            </button>
          </div>
        </div>

        <div className="calendar-legend">
          <span className="legend-chip done">Workout Done</span>
          <span className="legend-chip rest">Rest / Skipped</span>
          <span className="legend-chip scheduled">Scheduled Rolling Day</span>
        </div>

        <div className="calendar-grid-two">
          {profiles.slice(0, 2).map((profile) => {
            const historyByDate = new Map(profile.history.map((h) => [h.dateISO, h]));
            const rolling = getRollingPlanSlots(program, profile);
            const projectedByISO = new Map<string, number>();
            const now = new Date();
            const todayLoggedRest = profile.history.some(
              (h) => h.dateISO === todayISO && h.type === 'rest',
            );
            rolling.forEach((slot, idx) => {
              const d = new Date(now);
              d.setDate(d.getDate() + idx + (todayLoggedRest ? 1 : 0));
              projectedByISO.set(getTodayISO(d), slot.day.dayNumber);
            });

            const doneCount = profile.history.filter(
              (h) => h.type === 'completed' && h.dateISO.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`),
            ).length;
            const restCount = profile.history.filter(
              (h) => h.type === 'rest' && h.dateISO.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`),
            ).length;

            return (
              <div key={profile.id} className="calendar-person-card">
                <div className="panel-header">
                  <div className="cal-person-header">
                    <img className="cal-avatar" src={profile.avatarUrl} alt={profile.name} />
                    <div className="cal-person-meta">
                      <span className="cal-person-name">{profile.name}</span>
                      <span className="cal-person-goal">{profile.goalTitle}</span>
                    </div>
                  </div>
                  <span className="panel-meta">
                    {doneCount} {doneCount === 1 ? 'workout' : 'workouts'} · {restCount} rest
                  </span>
                </div>

                <div className="cal-weekdays">
                  {WEEKDAYS.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>

                <div className="cal-days-grid">
                  {Array.from({ length: firstWeekday }, (_, i) => (
                    <div key={`pad-${i}`} className="cal-cell empty" />
                  ))}

                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const dayNum = i + 1;
                    const dateISO = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                    const entry = historyByDate.get(dateISO);
                    const scheduledDayNum = projectedByISO.get(dateISO);
                    const isToday = dateISO === todayISO;

                    const nextStatus: 'completed' | 'rest' | 'clear' =
                      !entry ? 'completed' : entry.type === 'completed' ? 'rest' : 'clear';

                    const fallbackDay = program[profile.programCursor] ?? program[0];

                    return (
                      <button
                        key={dateISO}
                        className={`cal-cell ${entry ? entry.type : ''} ${
                          !entry && scheduledDayNum ? 'scheduled' : ''
                        } ${isToday ? 'today' : ''}`}
                        onClick={() =>
                          onToggleDay(
                            profile.id,
                            dateISO,
                            nextStatus,
                            fallbackDay.dayNumber,
                            fallbackDay.shortTitle,
                          )
                        }
                        title={`${profile.name} · ${dateISO} (click to toggle)`}
                      >
                        <span className="cal-num">{dayNum}</span>
                        <span className="cal-tag">
                          {entry
                            ? entry.type === 'completed'
                              ? `D${entry.dayNumber}`
                              : 'Rest'
                            : scheduledDayNum
                              ? `D${scheduledDayNum}`
                              : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-actions-end">
          <button className="modal-save" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
