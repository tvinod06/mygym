import { getFreshSpotifyAccessToken } from './spotifyAuth';

export interface SpotifySdkTrackState {
  isPlaying: boolean;
  trackTitle: string;
  artistName: string;
  albumArtUrl: string | null;
  hasTrackLoaded: boolean;
}

interface SpotifyPlayerInstance {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  togglePlay(): Promise<void>;
  nextTrack(): Promise<void>;
  previousTrack(): Promise<void>;
  setVolume(volume: number): Promise<void>;
  addListener(event: string, cb: (payload: unknown) => void): void;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayerInstance;
    };
    onSpotifyIframeApiReady?: (api: {
      createController: (
        el: HTMLElement,
        opts: { uri: string; width?: string; height?: number },
        cb: (controller: SpotifyEmbedController) => void,
      ) => void;
    }) => void;
  }
}

export interface SpotifyEmbedController {
  loadUri: (uri: string) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  destroy: () => void;
  addListener?: (
    event: 'playback_update' | 'ready',
    cb: (payload: { data?: { isPaused?: boolean; isBuffering?: boolean } }) => void,
  ) => void;
}

let sdkScriptLoaded = false;

export function loadSpotifyWebPlaybackSdkScript(): Promise<void> {
  if (window.Spotify?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const prevReady = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      prevReady?.();
      resolve();
    };
    if (sdkScriptLoaded || document.getElementById('spotify-web-playback-sdk')) {
      return;
    }
    sdkScriptLoaded = true;
    const script = document.createElement('script');
    script.id = 'spotify-web-playback-sdk';
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => reject(new Error('Failed to load Spotify Web Playback SDK.'));
    document.body.appendChild(script);
  });
}

let activeSdkPlayer: SpotifyPlayerInstance | null = null;
let activeSdkDeviceId: string | null = null;

export function getActiveSdkDeviceId(): string | null {
  return activeSdkDeviceId;
}

export function getActiveSdkPlayer(): SpotifyPlayerInstance | null {
  return activeSdkPlayer;
}

export async function initializeSpotifyWebPlayer(callbacks: {
  householdId: string;
  onReady: (deviceId: string) => void;
  onStateChanged: (state: SpotifySdkTrackState) => void;
  onError: (kind: 'auth' | 'account' | 'playback', message: string) => void;
}): Promise<SpotifyPlayerInstance> {
  await loadSpotifyWebPlaybackSdkScript();
  if (!window.Spotify?.Player) {
    throw new Error('Spotify Web Playback SDK unavailable in this browser.');
  }

  if (activeSdkPlayer) {
    return activeSdkPlayer;
  }

  const player = new window.Spotify.Player({
    name: 'MyGym TV',
    getOAuthToken: (cb) => {
      void getFreshSpotifyAccessToken(callbacks.householdId)
        .then((token) => cb(token))
        .catch(() => cb(''));
    },
    volume: 0.85,
  });

  player.addListener('ready', (payload) => {
    const data = payload as { device_id?: string };
    if (data.device_id) {
      activeSdkDeviceId = data.device_id;
      callbacks.onReady(data.device_id);
    }
  });

  player.addListener('not_ready', () => {
    activeSdkDeviceId = null;
  });

  player.addListener('player_state_changed', (payload) => {
    const st = payload as {
      paused?: boolean;
      track_window?: {
        current_track?: {
          name?: string;
          artists?: Array<{ name: string }>;
          album?: { images?: Array<{ url: string }> };
        };
      };
    } | null;

    if (!st?.track_window?.current_track) return;
    const track = st.track_window.current_track;
    callbacks.onStateChanged({
      isPlaying: !st.paused,
      trackTitle: track.name || 'Playing Track',
      artistName: track.artists?.map((a) => a.name).join(', ') || 'Spotify',
      albumArtUrl: track.album?.images?.[0]?.url ?? null,
      hasTrackLoaded: true,
    });
  });

  player.addListener('authentication_error', (payload) => {
    const err = payload as { message?: string };
    callbacks.onError(
      'auth',
      `Spotify streaming auth needed (${err.message || 're-authorize with streaming permission'}).`,
    );
  });

  player.addListener('account_error', (payload) => {
    const err = payload as { message?: string };
    callbacks.onError(
      'account',
      `Spotify Premium account check failed (${err.message || 'verify Premium subscription & allowlist'}).`,
    );
  });

  player.addListener('playback_error', (payload) => {
    const err = payload as { message?: string };
    callbacks.onError('playback', err.message || 'Audio playback error in browser.');
  });

  const connected = await player.connect();
  if (!connected) {
    throw new Error('Could not connect MyGym TV Web Playback SDK.');
  }

  activeSdkPlayer = player;
  return player;
}

export function teardownSpotifyWebPlayer(): void {
  if (activeSdkPlayer) {
    activeSdkPlayer.disconnect();
    activeSdkPlayer = null;
    activeSdkDeviceId = null;
  }
}

let embedApiPromise: Promise<NonNullable<Window['onSpotifyIframeApiReady'] extends ((a: infer T) => void) | undefined ? T : never>> | null = null;

export function loadSpotifyEmbedIframeApi(): Promise<{
  createController: (
    el: HTMLElement,
    opts: { uri: string; width?: string; height?: number },
    cb: (controller: SpotifyEmbedController) => void,
  ) => void;
}> {
  if (embedApiPromise) return embedApiPromise;
  embedApiPromise = new Promise((resolve) => {
    window.onSpotifyIframeApiReady = (IFrameAPI) => {
      resolve(IFrameAPI);
    };
    if (!document.getElementById('spotify-iframe-api-script')) {
      const s = document.createElement('script');
      s.id = 'spotify-iframe-api-script';
      s.src = 'https://open.spotify.com/embed/iframe-api/v1';
      s.async = true;
      document.body.appendChild(s);
    }
  });
  return embedApiPromise;
}
