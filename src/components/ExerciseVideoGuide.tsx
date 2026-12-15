import { useEffect, useRef, useState } from 'react';
import type { MovementPattern } from '../types/gym';
import { drawMovementPatternFrame } from './MovementCanvas';

interface ExerciseVideoGuideProps {
  active: boolean;
  exerciseName: string;
  pattern: MovementPattern;
  youtubeVideoId: string;
}

export function ExerciseVideoGuide({
  active,
  exerciseName,
  pattern,
  youtubeVideoId,
}: ExerciseVideoGuideProps) {
  const [sourceMode, setSourceMode] = useState<'loop' | 'youtube'>('loop');
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const phaseRef = useRef(0);

  // Reset to inline looping video stream whenever exercise changes
  useEffect(() => {
    setSourceMode('loop');
    setPlaying(true);
    setProgress(0);
  }, [exerciseName, youtubeVideoId]);

  useEffect(() => {
    if (!active || sourceMode !== 'loop') return;
    const canvas = canvasRef.current;
    const videoEl = videoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = 640;
    canvas.height = 360;

    // Bind real HTMLVideoElement via captureStream when supported so an inline <video> plays smoothly
    if (videoEl && typeof (canvas as unknown as { captureStream?: (fps: number) => MediaStream }).captureStream === 'function') {
      try {
        const stream = (canvas as unknown as { captureStream: (fps: number) => MediaStream }).captureStream(30);
        if (videoEl.srcObject !== stream) {
          videoEl.srcObject = stream;
          void videoEl.play().catch(() => undefined);
        }
      } catch {
        // Fallback: canvas remains visible underneath
      }
    }

    let raf = 0;
    const render = () => {
      if (playing) {
        phaseRef.current += 0.045;
        setProgress(Math.round(((phaseRef.current % (Math.PI * 2)) / (Math.PI * 2)) * 100));
      }
      ctx.fillStyle = '#111013';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawMovementPatternFrame(ctx, canvas.width, canvas.height, pattern, phaseRef.current);

      // Subtle rep tempo label inside the inline video frame
      ctx.fillStyle = 'rgba(247, 247, 247, 0.72)';
      ctx.font = '600 14px Manrope, sans-serif';
      ctx.fillText(`${exerciseName} · Form Loop`, 18, 28);
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [active, exerciseName, pattern, playing, sourceMode]);

  return (
    <div className={`video-overlay ${active ? 'active' : ''}`}>
      <div className="video-player-frame">
        {sourceMode === 'youtube' ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&rel=0&modestbranding=1`}
            title={`${exerciseName} form video tutorial`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <canvas
              ref={canvasRef}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
              }}
            />
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              loop
              aria-label={`${exerciseName} inline demonstration video`}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.99 }}
            />
          </>
        )}
      </div>

      <div className="video-controls-bar">
        {sourceMode === 'loop' && (
          <>
            <button
              className="play-ring"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? 'Pause inline video' : 'Play inline video'}
            >
              <span className="play-disc">
                {playing ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="5" width="4" height="14" />
                    <rect x="14" y="5" width="4" height="14" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="7,5 19,12 7,19" />
                  </svg>
                )}
              </span>
            </button>
            <div className="video-scrubber" aria-hidden="true">
              <div className="video-scrubber-fill" style={{ width: `${progress}%` }} />
            </div>
          </>
        )}

        <button
          className="mini-pill-btn"
          onClick={() => setSourceMode((m) => (m === 'loop' ? 'youtube' : 'loop'))}
        >
          {sourceMode === 'loop' ? 'Load YouTube Tutorial' : 'Back to Inline Loop Video'}
        </button>
      </div>
    </div>
  );
}
