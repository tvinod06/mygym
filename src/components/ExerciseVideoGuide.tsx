import { useCallback, useEffect, useRef, useState } from 'react';
import type { BodyMuscle, ExerciseVideoClip } from '../types/gym';
import { DISPLAY_MUSCLE_LABELS, MuscleHighlightMap } from './MuscleHighlightMap';

interface YTPlayerInstance {
  mute(): void;
  unMute(): void;
  isMuted?(): boolean;
  setVolume(volume: number): void;
  playVideo(): void;
  pauseVideo(): void;
  loadVideoById(videoId: string): void;
  getPlayerState?(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      host?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    },
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window environment'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize.'));
      }
    };

    if (!document.getElementById('youtube-iframe-api-script')) {
      const script = document.createElement('script');
      script.id = 'youtube-iframe-api-script';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Could not load YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface ExerciseVideoGuideProps {
  exerciseId: string;
  exerciseName: string;
  cue: string;
  targetMuscles: BodyMuscle[];
  videos: ExerciseVideoClip[];
  setsCount: number;
  currentSet: number;
  exerciseDone: boolean;
  spotifyPlaying: boolean;
  warmupSteps?: string[];
  warmupCheckedSteps?: boolean[];
  onToggleWarmupStep?: (idx: number) => void;
}

export function ExerciseVideoGuide({
  exerciseId,
  exerciseName,
  cue,
  targetMuscles,
  videos,
  setsCount,
  currentSet,
  exerciseDone,
  spotifyPlaying,
  warmupSteps,
  warmupCheckedSteps,
  onToggleWarmupStep,
}: ExerciseVideoGuideProps) {
  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
  const [manualMuted, setManualMuted] = useState(false);
  const [autoplayNeedsTap, setAutoplayNeedsTap] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [apiFallback, setApiFallback] = useState(false);

  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const activeLoadedVideoIdRef = useRef<string>('');
  const shouldMuteRef = useRef<boolean>(spotifyPlaying);

  const safeClips: ExerciseVideoClip[] =
    videos.length > 0 ? videos : [{ id: 'SCVCLChPQFY', label: exerciseName }];
  const activeClip = safeClips[selectedClipIdx] ?? safeClips[0];
  const videoId = activeClip.id;

  // Reset clip selector whenever exercise or warm-up changes
  useEffect(() => {
    setSelectedClipIdx(0);
  }, [exerciseId]);

  const shouldMute = spotifyPlaying || manualMuted;
  shouldMuteRef.current = shouldMute;

  const applyMuteState = useCallback((player: YTPlayerInstance, muted: boolean) => {
    try {
      if (muted) {
        player.mute();
      } else {
        player.unMute();
        player.setVolume(100);
        setAutoplayNeedsTap(false);
        const state = player.getPlayerState?.();
        if (state === 2 || state === -1 || state === 5) {
          player.playVideo();
        }
      }
    } catch {
      // ignore transient YT player state error
    }
  }, []);

  // Mount YouTube IFrame API player once cleanly
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let mounted = true;
    const targetNode = document.createElement('div');
    container.replaceChildren(targetNode);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted) return;
        const startId = activeLoadedVideoIdRef.current || videoId;
        activeLoadedVideoIdRef.current = startId;

        const instance = new YT.Player(targetNode, {
          videoId: startId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: shouldMuteRef.current ? 1 : 0,
            loop: 1,
            playlist: startId,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (!mounted) return;
              playerRef.current = event.target;
              setPlayerReady(true);
              applyMuteState(event.target, shouldMuteRef.current);
              event.target.playVideo();

              // Safety fallback: if browser autoplay policy blocks unmuted initial play,
              // immediately fall back to muted playback and prompt a single tap to unmute.
              if (!shouldMuteRef.current) {
                window.setTimeout(() => {
                  if (!mounted || shouldMuteRef.current) return;
                  try {
                    const st = event.target.getPlayerState?.();
                    if (st === -1 || st === 2 || st === 5) {
                      event.target.mute();
                      event.target.playVideo();
                      setAutoplayNeedsTap(true);
                    }
                  } catch {
                    // ignore
                  }
                }, 900);
              }
            },
            onStateChange: (event) => {
              if (!mounted) return;
              // Seamlessly loop every video (including multi-clip switches via loadVideoById)
              if (event.data === 0) {
                event.target.playVideo();
              }
            },
          },
        });

        playerRef.current = instance;
      })
      .catch(() => {
        if (mounted) {
          setApiFallback(true);
        }
      });

    return () => {
      mounted = false;
      setPlayerReady(false);
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore destroy error
      }
      playerRef.current = null;
      activeLoadedVideoIdRef.current = '';
      if (hostRef.current) {
        hostRef.current.replaceChildren();
      }
    };
    // Intentionally mount YT.Player once; videoId swaps happen cleanly via loadVideoById below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiFallback]);

  // Swap video ID without tearing down or resetting mute sync when changing exercise/clip tab
  useEffect(() => {
    if (!playerReady || !playerRef.current) return;
    if (activeLoadedVideoIdRef.current === videoId) return;
    activeLoadedVideoIdRef.current = videoId;
    try {
      playerRef.current.loadVideoById(videoId);
      applyMuteState(playerRef.current, shouldMuteRef.current);
    } catch {
      // ignore load errors during unmount
    }
  }, [applyMuteState, playerReady, videoId]);

  // Automatically mute YouTube audio when Spotify starts playing and unmute when Spotify pauses/stops
  useEffect(() => {
    if (!playerReady || !playerRef.current) return;
    applyMuteState(playerRef.current, shouldMute);
  }, [applyMuteState, playerReady, shouldMute]);

  const handleAudioBadgeClick = () => {
    if (spotifyPlaying) {
      return;
    }
    if (autoplayNeedsTap) {
      setManualMuted(false);
      setAutoplayNeedsTap(false);
      if (playerRef.current) {
        applyMuteState(playerRef.current, false);
      }
      return;
    }
    const nextManual = !manualMuted;
    setManualMuted(nextManual);
    if (playerRef.current) {
      applyMuteState(playerRef.current, nextManual);
    }
  };

  const fallbackEmbedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=${
    shouldMute ? 1 : 0
  }&loop=1&playlist=${videoId}&rel=0&modestbranding=1&enablejsapi=1`;

  return (
    <div className="media-grid">
      <div className="video-card">
        {safeClips.length > 1 && (
          <div className="video-split-tabs" role="tablist" aria-label="Movement Video Parts">
            {safeClips.map((clip, idx) => (
              <button
                key={`${clip.id}-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === selectedClipIdx}
                className={`video-split-tab ${idx === selectedClipIdx ? 'active' : ''}`}
                onClick={() => setSelectedClipIdx(idx)}
              >
                {clip.label}
              </button>
            ))}
          </div>
        )}

        <div className="video-iframe-wrap">
          {apiFallback ? (
            <iframe
              key={`${videoId}-${shouldMute ? 'm' : 'u'}`}
              src={fallbackEmbedSrc}
              title={`${exerciseName} demonstration`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <div ref={hostRef} className="yt-player-host" />
          )}
        </div>

        <div className="video-bar-strip">
          <span className="video-cue-pill">{cue}</span>
          <div className="video-strip-right">
            <button
              type="button"
              className={`video-audio-pill ${
                spotifyPlaying ? 'spotify-ducked' : autoplayNeedsTap || manualMuted ? 'muted' : 'audible'
              }`}
              onClick={handleAudioBadgeClick}
              title={
                spotifyPlaying
                  ? 'YouTube is auto-muted while Spotify plays'
                  : 'Toggle YouTube coaching audio'
              }
            >
              {spotifyPlaying
                ? 'Auto-Muted (Spotify Playing)'
                : autoplayNeedsTap
                  ? 'Tap for Video Audio'
                  : manualMuted
                    ? 'Video Muted'
                    : 'Audio On'}
            </button>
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
      </div>

      {warmupSteps && warmupSteps.length > 0 ? (
        <div className="muscle-card warmup-checklist-card" aria-label="Warm-Up Checklist">
          <div className="muscle-info" style={{ width: '100%' }}>
            <div className="muscle-heading">Pre-Workout Warm-Up Checklist</div>
            <div className="warmup-steps-list">
              {warmupSteps.map((step, idx) => {
                const checked = Boolean(warmupCheckedSteps?.[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`warmup-step-item ${checked ? 'checked' : ''}`}
                    onClick={() => onToggleWarmupStep?.(idx)}
                  >
                    <span className="warmup-step-num">{checked ? '✓' : idx + 1}</span>
                    <span className="warmup-step-text">{step}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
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
      )}
    </div>
  );
}
