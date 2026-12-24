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
  const fallbackIframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const shouldMuteRef = useRef<boolean>(spotifyPlaying);
  const spotifyPlayingRef = useRef<boolean>(spotifyPlaying);
  const pausedByOverlayRef = useRef<boolean>(pausedByModal);
  const duckResumeCountRef = useRef<number>(0);

  const shouldMute = spotifyPlaying || manualMuted;
  shouldMuteRef.current = shouldMute;
  spotifyPlayingRef.current = spotifyPlaying;
  pausedByOverlayRef.current = pausedByModal;

  const sendFallbackCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = fallbackIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    } catch {
      // ignore cross-origin postMessage errors
    }
  }, []);

  // Reset autoplay warning whenever moving to a new exercise video
  useEffect(() => {
    setAutoplayNeedsTap(false);
    duckResumeCountRef.current = 0;
  }, [videoId]);

  const applyMuteState = useCallback(
    (player: YTPlayerInstance, muted: boolean, ensurePlaying = true) => {
      try {
        if (muted) {
          player.mute();
        } else {
          player.unMute();
          player.setVolume(100);
          setAutoplayNeedsTap(false);
        }
        if (ensurePlaying && !pausedByOverlayRef.current && !document.hidden) {
          const state = player.getPlayerState?.();
          if (state !== 1 && state !== 3) {
            player.playVideo();
          }
        }
      } catch {
        // ignore transient YT player state error
      }
    },
    [],
  );

  // Recreate YT.Player cleanly per exercise so Chromium releases prior MSE video buffers
  // instead of accumulating memory/VRAM across a long TV workout session.
  useEffect(() => {
    if (apiFallback) return;
    const container = hostRef.current;
    if (!container) return;

    let mounted = true;
    let autoplayCheckTimeout: number | null = null;
    let duckResumeTimeout: number | null = null;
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

              if (pausedByOverlayRef.current || document.hidden) {
                applyMuteState(event.target, shouldMuteRef.current, false);
                event.target.pauseVideo();
                return;
              }

              applyMuteState(event.target, shouldMuteRef.current, true);

              // Give slow TV Wi-Fi / YouTube buffering enough time before deciding autoplay was blocked.
              if (!shouldMuteRef.current) {
                autoplayCheckTimeout = window.setTimeout(() => {
                  if (!mounted || shouldMuteRef.current || pausedByOverlayRef.current || document.hidden) {
                    return;
                  }
                  try {
                    const st = event.target.getPlayerState?.();
                    // Only mute-fallback if genuinely paused/blocked (never while actively playing=1 or buffering=3)
                    if (st === 2 || st === -1 || st === 5) {
                      event.target.mute();
                      event.target.playVideo();
                      setAutoplayNeedsTap(true);
                    }
                  } catch {
                    // ignore
                  }
                }, 3500);
              }
            },
            onStateChange: (event) => {
              if (!mounted) return;
              if (pausedByOverlayRef.current || document.hidden) return;

              // Loop video cleanly when ended
              if (event.data === 0) {
                if (shouldMuteRef.current) {
                  event.target.mute();
                } else {
                  event.target.unMute();
                  event.target.setVolume(100);
                }
                event.target.playVideo();
                return;
              }

              // Guarantee audio stays unmuted once playback genuinely starts unless muted/ducked
              if (event.data === 1) {
                duckResumeCountRef.current = 0;
                if (shouldMuteRef.current) {
                  try {
                    event.target.mute();
                  } catch {
                    // ignore
                  }
                } else {
                  try {
                    if (event.target.isMuted?.()) {
                      event.target.unMute();
                    }
                    event.target.setVolume(100);
                    setAutoplayNeedsTap(false);
                  } catch {
                    // ignore
                  }
                }
                return;
              }

              // If browser/TV audio-focus pauses YouTube when Spotify starts playing, keep video running muted
              if (event.data === 2 && spotifyPlayingRef.current && duckResumeCountRef.current < 4) {
                duckResumeCountRef.current += 1;
                if (duckResumeTimeout !== null) window.clearTimeout(duckResumeTimeout);
                duckResumeTimeout = window.setTimeout(() => {
                  if (!mounted || !spotifyPlayingRef.current || pausedByOverlayRef.current || document.hidden) {
                    return;
                  }
                  try {
                    event.target.mute();
                    event.target.playVideo();
                  } catch {
                    // ignore
                  }
                }, 180);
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
      if (duckResumeTimeout !== null) {
        window.clearTimeout(duckResumeTimeout);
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
      if (apiFallback) {
        if (pausedByModal || document.hidden) {
          sendFallbackCommand('pauseVideo');
        } else {
          sendFallbackCommand(shouldMuteRef.current ? 'mute' : 'unMute');
          if (!shouldMuteRef.current) sendFallbackCommand('setVolume', [100]);
          sendFallbackCommand('playVideo');
        }
        return;
      }
      const player = playerRef.current;
      if (!player || !playerReady) return;
      try {
        if (pausedByModal || document.hidden) {
          player.pauseVideo();
        } else {
          applyMuteState(player, shouldMuteRef.current, true);
        }
      } catch {
        // ignore transient player state error
      }
    };

    syncOverlayPlayback();
    document.addEventListener('visibilitychange', syncOverlayPlayback);
    return () => document.removeEventListener('visibilitychange', syncOverlayPlayback);
  }, [apiFallback, applyMuteState, pausedByModal, playerReady, sendFallbackCommand]);

  // Automatically mute YouTube audio when Spotify plays (keeping the video rolling!)
  // and unmute cleanly when Spotify pauses or stops.
  useEffect(() => {
    duckResumeCountRef.current = 0;

    if (apiFallback) {
      sendFallbackCommand(shouldMute ? 'mute' : 'unMute');
      if (!shouldMute) sendFallbackCommand('setVolume', [100]);
      if (!pausedByOverlayRef.current && !document.hidden) {
        sendFallbackCommand('playVideo');
      }
      return;
    }

    if (!playerReady || !playerRef.current) return;
    const player = playerRef.current;
    applyMuteState(player, shouldMute, true);

    if (!spotifyPlaying) return;
    // Follow-up resume check in case Spotify Web Playback SDK steals audio focus ~300ms after state event
    const keepPlayingId = window.setTimeout(() => {
      if (!spotifyPlayingRef.current || pausedByOverlayRef.current || document.hidden) return;
      try {
        player.mute();
        const st = player.getPlayerState?.();
        if (st !== 1 && st !== 3) {
          player.playVideo();
        }
      } catch {
        // ignore
      }
    }, 450);

    return () => window.clearTimeout(keepPlayingId);
  }, [apiFallback, applyMuteState, playerReady, sendFallbackCommand, shouldMute, spotifyPlaying]);

  const handleAudioBadgeClick = () => {
    if (spotifyPlaying) {
      return;
    }
    if (autoplayNeedsTap) {
      setManualMuted(false);
      setAutoplayNeedsTap(false);
      if (apiFallback) {
        sendFallbackCommand('unMute');
        sendFallbackCommand('setVolume', [100]);
        sendFallbackCommand('playVideo');
      } else if (playerRef.current) {
        applyMuteState(playerRef.current, false, true);
      }
      return;
    }
    const nextManual = !manualMuted;
    setManualMuted(nextManual);
    if (apiFallback) {
      sendFallbackCommand(nextManual ? 'mute' : 'unMute');
      if (!nextManual) sendFallbackCommand('setVolume', [100]);
      sendFallbackCommand('playVideo');
    } else if (playerRef.current) {
      applyMuteState(playerRef.current, nextManual, true);
    }
  };

  // Never tie React iframe key to mute state so ducking/unmuting never reloads or pauses the iframe
  const fallbackEmbedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=0&loop=1&playlist=${videoId}&rel=0&modestbranding=1&enablejsapi=1`;

  return (
    <div className="media-grid">
      <div
        className="video-card"
        data-yt-muted={shouldMute ? 'true' : 'false'}
        data-spotify-ducked={spotifyPlaying ? 'true' : 'false'}
      >
        <div className="video-iframe-wrap">
          {apiFallback ? (
            <iframe
              ref={fallbackIframeRef}
              key={videoId}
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
                ? 'Spotify Duck'
                : autoplayNeedsTap
                  ? 'Tap Audio'
                  : manualMuted
                    ? 'Muted'
                    : 'Audio On'}
            </button>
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
