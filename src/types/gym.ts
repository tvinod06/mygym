export type Equipment = 'treadmill' | 'bench' | 'dumbbells' | 'barbell';

export type EquipmentStation = 'bench_barbell' | 'dumbbells' | 'treadmill';

export type MuscleGroup =
  | 'Chest'
  | 'Shoulders'
  | 'Upper Back'
  | 'Quads & Glutes'
  | 'Hamstrings & Glutes'
  | 'Biceps & Forearms'
  | 'Cardio & Full Body';

export type MovementPattern =
  | 'overhead_press'
  | 'bench_press'
  | 'bent_row'
  | 'squat'
  | 'deadlift'
  | 'treadmill'
  | 'curl'
  | 'fly'
  | 'thruster'
  | 'lunge'
  | 'hip_thrust';

export type GoalMode = 'lose_weight' | 'build_fit';

export interface PartnerAssignment {
  exerciseName: string;
  equipment: Equipment[];
  sets: string;
  reps: string;
  loadHint: string;
  pattern: MovementPattern;
  youtubeVideoId: string;
}

export interface ExerciseItem {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  setsCount: number;
  repsLabel: string;
  workSeconds: number;
  restSeconds: number;
  demoSeconds: number;
  equipment: Equipment[];
  pattern: MovementPattern;
  photoUrl: string;
  photoAlt: string;
  cues: string[];
  youtubeFormVideoId: string;
  partnerA: PartnerAssignment;
  partnerB: PartnerAssignment;
}

export interface WorkoutDay {
  id: string;
  dayNumber: number; // 1..5
  shortTitle: string;
  focus: string;
  goalNote: string;
  equipSummary: string;
  estimatedMinutes: number;
  exercises: ExerciseItem[];
}

export interface HistoryEntry {
  id: string;
  dateISO: string;
  type: 'completed' | 'rest';
  dayNumber: number;
  dayTitle: string;
  durationMinutes?: number;
}

export interface UserProfile {
  id: string;
  name: string;
  avatarUrl: string;
  goalMode: GoalMode;
  goalTitle: string;
  startWeightKg: number;
  currentWeightKg: number;
  targetWeightKg: number;
  muscleMassKg: number;
  targetMuscleMassKg: number;
  weeklyTargetDays: number;
  weeklyTargetMinutes: number;
  programCursor: number; // 0..4 index into the 5-day sequence
  restOffsetDays: number; // flexible rest/skip day counter
  history: HistoryEntry[];
}

export type SessionMode = 'together' | 'solo';
export type GuideMode = 'photo' | 'demo' | 'video';
export type TimerPhase = 'demo' | 'work' | 'rest';
export type MediaAppKey = 'youtube' | 'ytmusic' | 'spotify' | 'netflix';

export interface RollingDaySlot {
  programIndex: number;
  day: WorkoutDay;
  projectedDateLabel: string;
  projectedDayName: string;
  projectedDayNum: number;
  isCurrentNext: boolean;
  isTodayLoggedRest: boolean;
  isCompletedRecently: boolean;
}
