import type { BodyMuscle } from '../types/gym';
import { DISPLAY_MUSCLE_LABELS, MuscleHighlightMap } from './MuscleHighlightMap';

interface ExerciseVideoGuideProps {
  exerciseName: string;
  cue: string;
  targetMuscles: BodyMuscle[];
  videoId: string;
  setsCount: number;
  currentSet: number;
  exerciseDone: boolean;
}

export function ExerciseVideoGuide({
  exerciseName,
  cue,
  targetMuscles,
  videoId,
  setsCount,
  currentSet,
  exerciseDone,
}: ExerciseVideoGuideProps) {
  const embedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&rel=0&modestbranding=1`;

  return (
    <div className="media-grid">
      <div className="video-card">
        <div className="video-iframe-wrap">
          <iframe
            key={videoId}
            src={embedSrc}
            title={`${exerciseName} CrossFit form demonstration`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
        <div className="video-bar-strip">
          <span className="video-cue-pill">{cue}</span>
          <a
            className="video-yt-link"
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open on YouTube ↗
          </a>
        </div>
      </div>

      <div className="muscle-card" aria-label="Target Muscle Groups and Set Progress">
        <div className="anatomy-panel">
          <MuscleHighlightMap muscles={targetMuscles} compact />
        </div>

        <div className="muscle-info">
          <div className="muscle-heading">Target Muscles</div>
          <div className="muscle-tags">
            {targetMuscles.map((muscle, idx) => (
              <span
                key={muscle}
                className={`muscle-tag ${idx === 0 ? 'primary' : 'secondary'}`}
              >
                {DISPLAY_MUSCLE_LABELS[muscle]}
              </span>
            ))}
          </div>

          <div className="set-progress-row">
            <span>
              {exerciseDone
                ? `All ${setsCount} Sets Done ✓`
                : `Set ${Math.min(currentSet, setsCount)} of ${setsCount}`}
            </span>
            <div className="set-dots" aria-hidden="true">
              {Array.from({ length: setsCount }, (_, idx) => {
                const setNumber = idx + 1;
                const cls =
                  exerciseDone || setNumber < currentSet
                    ? 'done'
                    : setNumber === currentSet
                      ? 'current'
                      : '';
                return <span key={setNumber} className={`set-dot ${cls}`} />;
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
