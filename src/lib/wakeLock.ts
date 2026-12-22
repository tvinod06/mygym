import { useCallback, useEffect, useRef, useState } from 'react';

// Static 16x16 1-second silent Baseline H.264 MP4 keepalive (1054 bytes).
// Used solely as a zero-GPU, zero-audio fallback so Smart TV browsers that do not
// honor W3C Screen Wake Lock across iframes or rest pauses keep the display awake.
export const SILENT_KEEPAWAKE_MP4_DATA_URI =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAJsbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAfh0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAGUbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAAA+hVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABP21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAP9zdGJsAAAAg3N0c2QAAAAAAAAAAQAAAHNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAHWF2Y0MBQsAK/+EABmdCwAr7iAEABGjOOIAAAAAYc3R0cwAAAAAAAAABAAAAAQAAA+gAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAGHN0c3oAAAAAAAAAAAAAAAEAAAGKAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAAUc3RjbwAAAAAAAAABAAAClAAAAZJtZGF0AAABhmWIhAhoEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

export type WakeLockMethod = 'tizen' | 'wakelock' | 'video-keepalive' | 'idle';

export interface TvScreenWakeLockState {
  awakeActive: boolean;
  awakeMethod: WakeLockMethod;
  needsGesture: boolean;
  retryWakeLock: () => void;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

/**
 * Multi-layer display keep-awake hook for Samsung Smart TVs and browsers:
 * 1. Tizen TV Power API (`window.tizen.power.request('SCREEN', 'SCREEN_NORMAL')`)
 * 2. W3C Screen Wake Lock API (`navigator.wakeLock.request('screen')`)
 * 3. Top-level muted tiny H.264 looping video keepalive (`16x16px`, `opacity: 0.001`)
 *    so Samsung Internet keeps screen awake even when cross-origin iframes play or pause.
 */
export function useTvScreenWakeLock(active: boolean): TvScreenWakeLockState {
  const [tizenLocked, setTizenLocked] = useState(false);
  const [apiLocked, setApiLocked] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);

  const activeRef = useRef(active);
  activeRef.current = active;

  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const apiHeldRef = useRef(false);
  const tizenHeldRef = useRef(false);
  const acquiringRef = useRef(false);

  const releaseAll = useCallback(() => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    apiHeldRef.current = false;
    if (sentinel && !sentinel.released) {
      void sentinel.release().catch(() => {});
    }

    if (tizenHeldRef.current) {
      tizenHeldRef.current = false;
      try {
        window.tizen?.power?.release?.('SCREEN');
      } catch {
        // ignore non-Tizen cleanup
      }
    }

    const vid = videoElRef.current;
    if (vid) {
      videoElRef.current = null;
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {
        // ignore
      }
      vid.remove();
    }

    setTizenLocked(false);
    setApiLocked(false);
    setVideoPlaying(false);
    setNeedsGesture(false);
  }, []);

  const ensureKeepaliveVideo = useCallback((): HTMLVideoElement | null => {
    if (typeof document === 'undefined' || !document.body) return null;
    let vid = videoElRef.current;
    if (!vid) {
      vid = document.createElement('video');
      vid.muted = true;
      vid.defaultMuted = true;
      vid.loop = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.setAttribute('muted', '');
      vid.setAttribute('playsinline', '');
      vid.setAttribute('webkit-playsinline', '');
      vid.setAttribute('aria-hidden', 'true');
      vid.disablePictureInPicture = true;
      vid.disableRemotePlayback = true;
      vid.width = 16;
      vid.height = 16;
      // Native 16x16 box, visible opacity (>= 10/255), and non-occluded z-index so Samsung TV
      // Chromium/Tizen treats it as an active media surface and does not drop the wake lock.
      vid.style.cssText =
        'position:fixed;bottom:0;right:0;width:16px;height:16px;display:block;opacity:0.04;pointer-events:none;z-index:1;';
      vid.src = SILENT_KEEPAWAKE_MP4_DATA_URI;

      vid.addEventListener('playing', () => {
        if (activeRef.current) {
          setVideoPlaying(true);
          setNeedsGesture(false);
        }
      });
      vid.addEventListener('pause', () => {
        if (!activeRef.current) return;
        setVideoPlaying(false);
      });
      vid.addEventListener('error', () => {
        setVideoPlaying(false);
      });

      document.body.appendChild(vid);
      videoElRef.current = vid;
    }
    return vid;
  }, []);

  const acquireAll = useCallback(async () => {
    if (!activeRef.current || acquiringRef.current) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    acquiringRef.current = true;

    try {
      // 1. Native Tizen Power API (installed Tizen WGT TV app)
      if (!tizenHeldRef.current && typeof window !== 'undefined' && window.tizen?.power?.request) {
        try {
          window.tizen.power.request('SCREEN', 'SCREEN_NORMAL');
          tizenHeldRef.current = true;
          setTizenLocked(true);
        } catch {
          tizenHeldRef.current = false;
          setTizenLocked(false);
        }
      }

      // 2. W3C Screen Wake Lock API (desktop browsers & modern Chromium TVs)
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && (!sentinelRef.current || sentinelRef.current.released)) {
        try {
          const sentinel = await nav.wakeLock.request('screen');
          if (!activeRef.current) {
            void sentinel.release().catch(() => {});
            return;
          }
          sentinelRef.current = sentinel;
          apiHeldRef.current = true;
          setApiLocked(true);
          setNeedsGesture(false);
          sentinel.addEventListener?.('release', () => {
            if (sentinelRef.current === sentinel) {
              sentinelRef.current = null;
              apiHeldRef.current = false;
              setApiLocked(false);
            }
          });
        } catch {
          apiHeldRef.current = false;
          setApiLocked(false);
        }
      }

      // 3. Silent top-level video keepalive for Smart TV browsers (Samsung Internet)
      //    where W3C Wake Lock or cross-origin YouTube iframes still allow screen dim/standby.
      if (activeRef.current) {
        const vid = ensureKeepaliveVideo();
        if (vid && vid.paused) {
          try {
            await vid.play();
            if (activeRef.current) {
              setVideoPlaying(true);
              setNeedsGesture(false);
            }
          } catch {
            if (activeRef.current && !tizenHeldRef.current && !apiHeldRef.current) {
              setNeedsGesture(true);
            }
          }
        }
      }
    } finally {
      acquiringRef.current = false;
    }
  }, [ensureKeepaliveVideo]);

  useEffect(() => {
    if (!active) {
      releaseAll();
      return;
    }

    void acquireAll();

    const onWakeEvent = () => {
      if (activeRef.current && !document.hidden) {
        void acquireAll();
      }
    };

    const onFirstGesture = () => {
      if (activeRef.current && (!sentinelRef.current || videoElRef.current?.paused)) {
        void acquireAll();
      }
    };

    document.addEventListener('visibilitychange', onWakeEvent);
    window.addEventListener('focus', onWakeEvent);
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });

    // Light safety check every 45s in case the browser dropped wake-lock silently
    const safetyTimer = window.setInterval(() => {
      if (activeRef.current && !document.hidden) {
        const missingSentinel =
          'wakeLock' in navigator && (!sentinelRef.current || Boolean(sentinelRef.current.released));
        const pausedVideo = Boolean(videoElRef.current && videoElRef.current.paused);
        if (missingSentinel || pausedVideo || (!tizenHeldRef.current && !apiHeldRef.current)) {
          void acquireAll();
        }
      }
    }, 45_000);

    return () => {
      window.clearInterval(safetyTimer);
      document.removeEventListener('visibilitychange', onWakeEvent);
      window.removeEventListener('focus', onWakeEvent);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      releaseAll();
    };
  }, [acquireAll, active, releaseAll]);

  const awakeMethod: WakeLockMethod = tizenLocked
    ? 'tizen'
    : apiLocked
      ? 'wakelock'
      : videoPlaying
        ? 'video-keepalive'
        : 'idle';

  const awakeActive = tizenLocked || apiLocked || videoPlaying;

  return {
    awakeActive,
    awakeMethod,
    needsGesture,
    retryWakeLock: () => {
      void acquireAll();
    },
  };
}

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

function getActiveFullscreenEl(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? doc.msFullscreenElement ?? null;
}

function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement as FullscreenElement;
  return Boolean(
    root.requestFullscreen || root.webkitRequestFullscreen || root.msRequestFullscreen,
  );
}

export interface TvFullscreenState {
  isFullscreen: boolean;
  supported: boolean;
  enterFullscreen: () => Promise<boolean>;
  exitFullscreen: () => Promise<void>;
  toggleFullscreen: () => Promise<void>;
}

/**
 * Fullscreen mode controller supporting standard Fullscreen API plus Tizen/WebKit prefixes.
 * Samsung Smart TV Internet Browser keeps display power awake far more reliably in fullscreen.
 */
export function useTvFullscreen(onEnter?: () => void): TvFullscreenState {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getActiveFullscreenEl()));
  const [supported] = useState<boolean>(() => isFullscreenSupported());
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => {
      const nowFull = Boolean(getActiveFullscreenEl());
      setIsFullscreen(nowFull);
      if (nowFull) {
        onEnterRef.current?.();
      }
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  const enterFullscreen = useCallback(async (): Promise<boolean> => {
    if (typeof document === 'undefined') return false;
    if (getActiveFullscreenEl()) {
      onEnterRef.current?.();
      return true;
    }
    const root = document.documentElement as FullscreenElement;
    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else if (root.msRequestFullscreen) {
        await root.msRequestFullscreen();
      } else {
        return false;
      }
      onEnterRef.current?.();
      return true;
    } catch {
      return false;
    }
  }, []);

  const exitFullscreen = useCallback(async (): Promise<void> => {
    if (typeof document === 'undefined' || !getActiveFullscreenEl()) return;
    const doc = document as FullscreenDocument;
    try {
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      } else if (doc.msExitFullscreen) {
        await doc.msExitFullscreen();
      }
    } catch {
      // ignore exit errors
    }
  }, []);

  const toggleFullscreen = useCallback(async (): Promise<void> => {
    if (getActiveFullscreenEl()) {
      await exitFullscreen();
    } else {
      await enterFullscreen();
    }
  }, [enterFullscreen, exitFullscreen]);

  return {
    isFullscreen,
    supported,
    enterFullscreen,
    exitFullscreen,
    toggleFullscreen,
  };
}
