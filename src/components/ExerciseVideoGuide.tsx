import { useCallback, useEffect, useRef, useState } from 'react';
import type { BodyMuscle } from '../types/gym';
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
  exerciseName: string;
  cue: string;
  targetMuscles: BodyMuscle[];
  videoId: string;
  setsCount: number;
  currentSet: number;
  exerciseDone: boolean;
  spotifyPlaying: boolean;
  pausedByModal?: boolean;
}

export function ExerciseVideoGuide({
  exerciseName,
  cue,
  targetMuscles,
  videoId,
  setsCount,
  currentSet,
  exerciseDone,
  spotifyPlaying,
  pausedByModal = false,
}: ExerciseVideoGuideProps) {
  const [manualMuted, setManualMuted] = useState(false);
  const [autoplayNeedsTap, setAutoplayNeedsTap] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [apiFallback, setApiFallback] = useState(false);

  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const shouldMuteRef = useRef<boolean>(spotifyPlaying);
  const pausedByOverlayRef = useRef<boolean>(pausedByModal);

  const shouldMute = spotifyPlaying || manualMuted;
  shouldMuteRef.current = shouldMute;
  pausedByOverlayRef.current = pausedByModal;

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

  // Recreate YT.Player cleanly per exercise so Chromium releases prior MSE video buffers
  // instead of accumulating memory/VRAM across a long TV workout session.
  useEffect(() => {
    if (apiFallback) return;
    const container = hostRef.current;
    if (!container) return;

    let mounted = true;
    let autoplayCheckTimeout: number | null = null;
    const targetNode = document.createElement('div');
    container.replaceChildren(targetNode);

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted) return;

        const instance = new YT.Player(targetNode, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: shouldMuteRef.current ? 1 : 0,
            loop: 1,
            playlist: videoId,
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

              if (pausedByOverlayRef.current || document.hidden) {
                event.target.pauseVideo();
                return;
              }

              event.target.playVideo();

              if (!shouldMuteRef.current) {
                autoplayCheckTimeout = window.setTimeout(() => {
                  if (!mounted || shouldMuteRef.current || pausedByOverlayRef.current || document.hidden) {
                    return;
                  }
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
              if (event.data === 0 && !pausedByOverlayRef.current && !document.hidden) {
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
      if (autoplayCheckTimeout !== null) {
        window.clearTimeout(autoplayCheckTimeout);
      }
      setPlayerReady(false);
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore destroy error
      }
      playerRef.current = null;
      if (hostRef.current) {
        hostRef.current.replaceChildren();
      }
    };
  }, [apiFallback, applyMuteState, videoId]);

  // Pause active video playback when a full-screen modal opens or the TV browser tab hides
  useEffect(() => {
    const syncOverlayPlayback = () => {
      const player = playerRef.current;
      if (!player || !playerReady) return;
      try {
        if (pausedByModal || document.hidden) {
          player.pauseVideo();
        } else {
          player.playVideo();
          applyMuteState(player, shouldMuteRef.current);
        }
      } catch {
        // ignore transient player state error
      }
    };

    syncOverlayPlayback();
    document.addEventListener('visibilitychange', syncOverlayPlayback);
    return () => document.removeEventListener('visibilitychange', syncOverlayPlayback);
  }, [applyMuteState, pausedByModal, playerReady]);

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
