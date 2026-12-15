import { useEffect, useState } from 'react';
import type { BodyMuscle, MovementPattern, SessionMode } from '../types/gym';
import { MovementCanvas } from './MovementCanvas';
import { MuscleHighlightMap } from './MuscleHighlightMap';

interface ExerciseVideoGuideProps {
  active: boolean;
  exerciseName: string;
  pattern: MovementPattern;
  targetMuscles: BodyMuscle[];
  defaultVideoId: string;
  sessionMode: SessionMode;
  partnerAName: string;
  partnerAExercise: string;
  partnerAPattern: MovementPattern;
  partnerAVideoId: string;
  partnerBName: string;
  partnerBExercise: string;
  partnerBPattern: MovementPattern;
  partnerBVideoId: string;
}

export function ExerciseVideoGuide({
  active,
  exerciseName,
  pattern,
  targetMuscles,
  defaultVideoId,
  sessionMode,
  partnerAName,
  partnerAExercise,
  partnerAPattern,
  partnerAVideoId,
  partnerBName,
  partnerBExercise,
  partnerBPattern,
  partnerBVideoId,
}: ExerciseVideoGuideProps) {
  const [selectedPartner, setSelectedPartner] = useState<'A' | 'B'>('A');
  const [showSplitAnim, setShowSplitAnim] = useState(true);

  useEffect(() => {
    setSelectedPartner('A');
  }, [exerciseName, defaultVideoId]);

  if (!active) return null;

  const videoId =
    sessionMode === 'together'
      ? selectedPartner === 'A'
        ? partnerAVideoId
        : partnerBVideoId
      : defaultVideoId;

  const activeTitle =
    sessionMode === 'together'
      ? selectedPartner === 'A'
        ? `${partnerAName}: ${partnerAExercise}`
        : `${partnerBName}: ${partnerBExercise}`
      : exerciseName;

  const animPattern =
    sessionMode === 'together'
      ? selectedPartner === 'A'
        ? partnerAPattern
        : partnerBPattern
      : pattern;

  const embedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&rel=0&modestbranding=1`;

  return (
    <div className="video-overlay active">
      <div className={`video-dual-grid ${showSplitAnim ? 'with-anim-muscles' : 'single'}`}>
        <div className="video-player-frame">
          <iframe
            key={videoId}
            src={embedSrc}
            title={`${activeTitle} human form demonstration`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>

        {showSplitAnim && (
          <>
            <div className="video-anim-panel">
              <MovementCanvas
                pattern={animPattern}
                active={active && showSplitAnim}
                label={activeTitle}
              />
              <span className="video-anim-caption">Loop Animation · {activeTitle}</span>
            </div>

            <div className="video-muscle-panel">
              <MuscleHighlightMap muscles={targetMuscles} compact />
            </div>
          </>
        )}
      </div>

      <div className="video-controls-bar">
        {sessionMode === 'together' && (
          <div className="guide-switcher" role="group" aria-label="Select partner form video">
            <button
              className={`guide-btn ${selectedPartner === 'A' ? 'active' : ''}`}
              onClick={() => setSelectedPartner('A')}
            >
              {partnerAName}: {partnerAExercise}
            </button>
            <button
              className={`guide-btn ${selectedPartner === 'B' ? 'active' : ''}`}
              onClick={() => setSelectedPartner('B')}
            >
              {partnerBName}: {partnerBExercise}
            </button>
          </div>
        )}

        <button
          className="mini-pill-btn"
          onClick={() => setShowSplitAnim((prev) => !prev)}
        >
          {showSplitAnim ? 'Human Video Only' : 'Show Video + Anim + Muscles'}
        </button>

        <a
          className="mini-pill-btn"
          href={`https://www.youtube.com/watch?v=${videoId}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ textDecoration: 'none' }}
        >
          Open on YouTube
        </a>
      </div>
    </div>
  );
}
