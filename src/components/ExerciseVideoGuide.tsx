import { useState } from 'react';
import type { BodyMuscle, SessionMode } from '../types/gym';
import { MuscleHighlightMap } from './MuscleHighlightMap';

interface ExerciseVideoGuideProps {
  active: boolean;
  exerciseName: string;
  targetMuscles: BodyMuscle[];
  defaultVideoId: string;
  sessionMode: SessionMode;
  selectedPartner: 'A' | 'B';
  onSelectPartner: (partner: 'A' | 'B') => void;
  partnerAName: string;
  partnerAExercise: string;
  partnerAVideoId: string;
  partnerBName: string;
  partnerBExercise: string;
  partnerBVideoId: string;
}

export function ExerciseVideoGuide({
  active,
  exerciseName,
  targetMuscles,
  defaultVideoId,
  sessionMode,
  selectedPartner,
  onSelectPartner,
  partnerAName,
  partnerAExercise,
  partnerAVideoId,
  partnerBName,
  partnerBExercise,
  partnerBVideoId,
}: ExerciseVideoGuideProps) {
  const [showMuscleMap, setShowMuscleMap] = useState(true);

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

  const embedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&rel=0&modestbranding=1`;

  return (
    <div className="video-overlay active">
      <div className={`video-dual-grid ${showMuscleMap ? 'with-muscles' : 'single'}`}>
        <div className="video-player-frame">
          <iframe
            key={`${selectedPartner}-${videoId}`}
            src={embedSrc}
            title={`${activeTitle} form demonstration`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>

        {showMuscleMap && (
          <div className="video-muscle-panel">
            <MuscleHighlightMap muscles={targetMuscles} compact />
          </div>
        )}
      </div>

      <div className="video-controls-bar">
        {sessionMode === 'together' && (
          <div className="guide-switcher" role="group" aria-label="Select partner form video">
            <button
              type="button"
              className={`guide-btn ${selectedPartner === 'A' ? 'active' : ''}`}
              onClick={() => onSelectPartner('A')}
            >
              {partnerAName}: {partnerAExercise}
            </button>
            <button
              type="button"
              className={`guide-btn ${selectedPartner === 'B' ? 'active' : ''}`}
              onClick={() => onSelectPartner('B')}
            >
              {partnerBName}: {partnerBExercise}
            </button>
          </div>
        )}

        <button
          type="button"
          className="mini-pill-btn"
          onClick={() => setShowMuscleMap((prev) => !prev)}
        >
          {showMuscleMap ? 'Video Only' : 'Show Video + Muscles'}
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
