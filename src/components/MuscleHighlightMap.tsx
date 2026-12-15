import type { BodyMuscle } from '../types/gym';

export const DISPLAY_MUSCLE_LABELS: Record<BodyMuscle, string> = {
  Chest: 'Chest',
  'Lats & Mid-Back': 'Upper Back (Lats & Mid-Back)',
  Traps: 'Upper Back (Traps)',
  'Front & Side Delts': 'Shoulders (Front & Side)',
  'Rear Delts': 'Shoulders (Rear)',
  Biceps: 'Biceps',
  Triceps: 'Triceps',
  Forearms: 'Forearms',
  Quads: 'Quads (Front Thighs)',
  Hamstrings: 'Hamstrings (Back Thighs)',
  Glutes: 'Butt / Glutes',
  Calves: 'Calves',
  'Abs & Obliques': 'Abs & Obliques',
  'Lower Back': 'Lower Back',
};

interface MuscleHighlightMapProps {
  muscles: BodyMuscle[];
  compact?: boolean;
}

export function MuscleHighlightMap({ muscles, compact = false }: MuscleHighlightMapProps) {
  const active = new Set(muscles);
  const primary = muscles[0];

  const fillFor = (m: BodyMuscle) => {
    if (!active.has(m)) return '#2c2a2d';
    return m === primary ? '#92b586' : '#d4bb79';
  };

  const opacityFor = (m: BodyMuscle) => {
    if (!active.has(m)) return 0.72;
    return m === primary ? 0.96 : 0.85;
  };

  const strokeFor = (m: BodyMuscle) => {
    if (!active.has(m)) return '#444444';
    return m === primary ? '#b9d8ae' : '#ead498';
  };

  return (
    <div className={`muscle-map-wrap ${compact ? 'compact' : ''}`}>
      <div className="muscle-svgs-row">
        {/* FRONT VIEW */}
        <div className="muscle-view-col">
          <span className="muscle-view-label">Front</span>
          <svg
            viewBox="0 0 120 220"
            className="muscle-anatomy-svg"
            role="img"
            aria-label="Front view muscle highlights"
          >
            {/* Head & Neck */}
            <circle cx="60" cy="18" r="11" fill="#232124" stroke="#444444" strokeWidth="1.3" />
            <rect x="55" y="29" width="10" height="8" rx="3" fill="#232124" />

            {/* Shoulders (Front & Side Delts) */}
            <ellipse
              cx="36"
              cy="46"
              rx="9"
              ry="7"
              fill={fillFor('Front & Side Delts')}
              fillOpacity={opacityFor('Front & Side Delts')}
              stroke={strokeFor('Front & Side Delts')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="84"
              cy="46"
              rx="9"
              ry="7"
              fill={fillFor('Front & Side Delts')}
              fillOpacity={opacityFor('Front & Side Delts')}
              stroke={strokeFor('Front & Side Delts')}
              strokeWidth="1.2"
            />

            {/* Chest */}
            <path
              d="M42 40 Q51 37 59 42 L59 60 Q48 61 41 55 Z"
              fill={fillFor('Chest')}
              fillOpacity={opacityFor('Chest')}
              stroke={strokeFor('Chest')}
              strokeWidth="1.2"
            />
            <path
              d="M78 40 Q69 37 61 42 L61 60 Q72 61 79 55 Z"
              fill={fillFor('Chest')}
              fillOpacity={opacityFor('Chest')}
              stroke={strokeFor('Chest')}
              strokeWidth="1.2"
            />

            {/* Abs & Obliques */}
            <rect
              x="49"
              y="62"
              width="22"
              height="36"
              rx="5"
              fill={fillFor('Abs & Obliques')}
              fillOpacity={opacityFor('Abs & Obliques')}
              stroke={strokeFor('Abs & Obliques')}
              strokeWidth="1.2"
            />
            <path
              d="M43 62 L48 62 L48 95 L42 91 Z"
              fill={fillFor('Abs & Obliques')}
              fillOpacity={opacityFor('Abs & Obliques')}
              stroke={strokeFor('Abs & Obliques')}
              strokeWidth="1"
            />
            <path
              d="M72 62 L77 62 L78 91 L72 95 Z"
              fill={fillFor('Abs & Obliques')}
              fillOpacity={opacityFor('Abs & Obliques')}
              stroke={strokeFor('Abs & Obliques')}
              strokeWidth="1"
            />

            {/* Biceps */}
            <ellipse
              cx="30"
              cy="66"
              rx="5.5"
              ry="13"
              fill={fillFor('Biceps')}
              fillOpacity={opacityFor('Biceps')}
              stroke={strokeFor('Biceps')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="90"
              cy="66"
              rx="5.5"
              ry="13"
              fill={fillFor('Biceps')}
              fillOpacity={opacityFor('Biceps')}
              stroke={strokeFor('Biceps')}
              strokeWidth="1.2"
            />

            {/* Forearms */}
            <ellipse
              cx="26"
              cy="92"
              rx="4.5"
              ry="13"
              fill={fillFor('Forearms')}
              fillOpacity={opacityFor('Forearms')}
              stroke={strokeFor('Forearms')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="94"
              cy="92"
              rx="4.5"
              ry="13"
              fill={fillFor('Forearms')}
              fillOpacity={opacityFor('Forearms')}
              stroke={strokeFor('Forearms')}
              strokeWidth="1.2"
            />

            {/* Pelvis */}
            <path d="M43 99 L77 99 L73 112 L47 112 Z" fill="#232124" stroke="#444444" strokeWidth="1" />

            {/* Quads */}
            <path
              d="M43 113 L58 113 L56 156 L44 156 Z"
              fill={fillFor('Quads')}
              fillOpacity={opacityFor('Quads')}
              stroke={strokeFor('Quads')}
              strokeWidth="1.2"
            />
            <path
              d="M62 113 L77 113 L76 156 L64 156 Z"
              fill={fillFor('Quads')}
              fillOpacity={opacityFor('Quads')}
              stroke={strokeFor('Quads')}
              strokeWidth="1.2"
            />

            {/* Calves (front lower leg) */}
            <path
              d="M45 162 L55 162 L53 202 L46 202 Z"
              fill={fillFor('Calves')}
              fillOpacity={opacityFor('Calves')}
              stroke={strokeFor('Calves')}
              strokeWidth="1.2"
            />
            <path
              d="M65 162 L75 162 L74 202 L67 202 Z"
              fill={fillFor('Calves')}
              fillOpacity={opacityFor('Calves')}
              stroke={strokeFor('Calves')}
              strokeWidth="1.2"
            />
          </svg>
        </div>

        {/* BACK VIEW */}
        <div className="muscle-view-col">
          <span className="muscle-view-label">Back</span>
          <svg
            viewBox="0 0 120 220"
            className="muscle-anatomy-svg"
            role="img"
            aria-label="Back view muscle highlights"
          >
            {/* Head & Neck */}
            <circle cx="60" cy="18" r="11" fill="#232124" stroke="#444444" strokeWidth="1.3" />

            {/* Traps (Upper Back Diamond) */}
            <path
              d="M52 30 L68 30 L78 44 L60 56 L42 44 Z"
              fill={fillFor('Traps')}
              fillOpacity={opacityFor('Traps')}
              stroke={strokeFor('Traps')}
              strokeWidth="1.2"
            />

            {/* Rear Delts */}
            <ellipse
              cx="35"
              cy="46"
              rx="8.5"
              ry="7"
              fill={fillFor('Rear Delts')}
              fillOpacity={opacityFor('Rear Delts')}
              stroke={strokeFor('Rear Delts')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="85"
              cy="46"
              rx="8.5"
              ry="7"
              fill={fillFor('Rear Delts')}
              fillOpacity={opacityFor('Rear Delts')}
              stroke={strokeFor('Rear Delts')}
              strokeWidth="1.2"
            />

            {/* Upper Back (Lats & Mid-Back) */}
            <path
              d="M42 47 L59 56 L59 79 L45 77 Z"
              fill={fillFor('Lats & Mid-Back')}
              fillOpacity={opacityFor('Lats & Mid-Back')}
              stroke={strokeFor('Lats & Mid-Back')}
              strokeWidth="1.2"
            />
            <path
              d="M78 47 L61 56 L61 79 L75 77 Z"
              fill={fillFor('Lats & Mid-Back')}
              fillOpacity={opacityFor('Lats & Mid-Back')}
              stroke={strokeFor('Lats & Mid-Back')}
              strokeWidth="1.2"
            />

            {/* Lower Back */}
            <rect
              x="49"
              y="80"
              width="22"
              height="16"
              rx="4"
              fill={fillFor('Lower Back')}
              fillOpacity={opacityFor('Lower Back')}
              stroke={strokeFor('Lower Back')}
              strokeWidth="1.2"
            />

            {/* Triceps */}
            <ellipse
              cx="29"
              cy="66"
              rx="5.5"
              ry="13"
              fill={fillFor('Triceps')}
              fillOpacity={opacityFor('Triceps')}
              stroke={strokeFor('Triceps')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="91"
              cy="66"
              rx="5.5"
              ry="13"
              fill={fillFor('Triceps')}
              fillOpacity={opacityFor('Triceps')}
              stroke={strokeFor('Triceps')}
              strokeWidth="1.2"
            />

            {/* Forearms (Back) */}
            <ellipse
              cx="25"
              cy="92"
              rx="4.5"
              ry="13"
              fill={fillFor('Forearms')}
              fillOpacity={opacityFor('Forearms')}
              stroke={strokeFor('Forearms')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="95"
              cy="92"
              rx="4.5"
              ry="13"
              fill={fillFor('Forearms')}
              fillOpacity={opacityFor('Forearms')}
              stroke={strokeFor('Forearms')}
              strokeWidth="1.2"
            />

            {/* Butt / Glutes */}
            <ellipse
              cx="51"
              cy="107"
              rx="10"
              ry="10"
              fill={fillFor('Glutes')}
              fillOpacity={opacityFor('Glutes')}
              stroke={strokeFor('Glutes')}
              strokeWidth="1.3"
            />
            <ellipse
              cx="69"
              cy="107"
              rx="10"
              ry="10"
              fill={fillFor('Glutes')}
              fillOpacity={opacityFor('Glutes')}
              stroke={strokeFor('Glutes')}
              strokeWidth="1.3"
            />

            {/* Hamstrings */}
            <path
              d="M43 119 L58 119 L56 156 L45 156 Z"
              fill={fillFor('Hamstrings')}
              fillOpacity={opacityFor('Hamstrings')}
              stroke={strokeFor('Hamstrings')}
              strokeWidth="1.2"
            />
            <path
              d="M62 119 L77 119 L75 156 L64 156 Z"
              fill={fillFor('Hamstrings')}
              fillOpacity={opacityFor('Hamstrings')}
              stroke={strokeFor('Hamstrings')}
              strokeWidth="1.2"
            />

            {/* Calves (Back) */}
            <ellipse
              cx="50"
              cy="177"
              rx="6"
              ry="16"
              fill={fillFor('Calves')}
              fillOpacity={opacityFor('Calves')}
              stroke={strokeFor('Calves')}
              strokeWidth="1.2"
            />
            <ellipse
              cx="70"
              cy="177"
              rx="6"
              ry="16"
              fill={fillFor('Calves')}
              fillOpacity={opacityFor('Calves')}
              stroke={strokeFor('Calves')}
              strokeWidth="1.2"
            />
          </svg>
        </div>
      </div>

      {/* Clear Muscle Pills */}
      <div className="muscle-pills-list">
        {muscles.map((m, idx) => (
          <span
            key={m}
            className={`muscle-target-pill ${idx === 0 ? 'primary' : 'secondary'}`}
          >
            {DISPLAY_MUSCLE_LABELS[m]}
          </span>
        ))}
      </div>
    </div>
  );
}
