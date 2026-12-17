export type Equipment = 'treadmill' | 'bench' | 'dumbbells' | 'barbell';

export type EquipmentStation = 'bench_barbell' | 'dumbbells' | 'treadmill';

export type BodyMuscle =
  | 'Chest'
  | 'Lats & Mid-Back'
  | 'Traps'
  | 'Front & Side Delts'
  | 'Rear Delts'
  | 'Biceps'
  | 'Triceps'
  | 'Forearms'
  | 'Quads'
  | 'Hamstrings'
  | 'Glutes'
  | 'Calves'
  | 'Abs & Obliques'
  | 'Lower Back';

export type MuscleGroup =
  | BodyMuscle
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
  plateHint: string;
  suggestedWeight: string;
  met: number;
  pattern: MovementPattern;
  youtubeVideoId: string;
}

export interface ExerciseVideoClip {
  id: string;
  label: string;
}

export type WarmupAnimationKind =
  | 'arm_circles'
  | 'squat_mobility'
  | 'thoracic_twist'
  | 'jumping_jacks'
  | 'hip_hinge'
  | 'full_body_flow';

export interface WarmupRoutine {
  id: string;
  title: string;
  durationMinutes: number;
  durationSeconds: number;
  focus: string;
  steps: string[];
  animationKind: WarmupAnimationKind;
}

export interface ExerciseItem {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  targetMuscles: BodyMuscle[];
  setsCount: number;
  repsLabel: string;
  suggestedWeight: string;
  workSeconds: number;
  restSeconds: number;
  demoSeconds: number;
  met: number;
  equipment: Equipment[];
  pattern: MovementPattern;
  photoUrl: string;
  photoAlt: string;
  cues: string[];
  youtubeFormVideoId: string;
  videoGuides?: ExerciseVideoClip[];
  partnerA: PartnerAssignment;
  partnerB: PartnerAssignment;
}

export interface WorkoutDay {
  id: string;
  dayNumber: number; // 1..6
  isOptional?: boolean;
  shortTitle: string;
  focus: string;
  goalNote: string;
  equipSummary: string;
  estimatedMinutes: number;
  warmup?: WarmupRoutine;
  exercises: ExerciseItem[];
}

export type WorkoutFeeling = 'easy' | 'just_right' | 'tough';

export interface HistoryEntry {
  id: string;
  dateISO: string;
  type: 'completed' | 'rest';
  dayNumber: number;
  dayTitle: string;
  durationMinutes?: number;
  caloriesBurned?: number;
  feeling?: WorkoutFeeling;
  note?: string;
}

export interface ExerciseCompletionLog {
  id: string;
  dateISO: string;
  profileId: string;
  dayNumber: number;
  exerciseId: string;
  exerciseName: string;
  setsCompleted: number;
  setsTotal: number;
  elapsedSeconds: number;
  caloriesBurned: number;
  weightUsed?: string;
  feeling?: WorkoutFeeling;
  completedAt: string;
}

export interface WeightLogEntry {
  id: string;
  dateISO: string;
  weightKg: number;
  note?: string;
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
  programCursor: number; // 0..4 index into core 5-day sequence
  restOffsetDays: number;
  history: HistoryEntry[];
  weightLog?: WeightLogEntry[];
}

export type SessionMode = 'together' | 'solo';
export type GuideMode = 'photo' | 'video';
export type TimerPhase = 'demo' | 'work' | 'rest';
export type MediaAppKey = 'spotify';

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
