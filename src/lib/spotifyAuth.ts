import type { SavedMediaPlaylist, SpotifyAccountState } from './cloudSync';

const PKCE_VERIFIER_KEY = 'mygym_spotify_pkce_verifier';
const PKCE_STATE_KEY = 'mygym_spotify_pkce_state';
const PKCE_CLIENT_KEY = 'mygym_spotify_pkce_client';

function randomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getSpotifyRedirectUri(): string {
  return `${window.location.origin}/`;
}

export async function startSpotifyPKCELogin(clientId: string): Promise<void> {
  const cleanId = clientId.trim();
  if (!cleanId) throw new Error('Enter your Spotify Client ID first.');

  const verifier = randomString(64);
  const state = randomString(24);
  const challenge = await sha256Base64Url(verifier);

  window.localStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  window.localStorage.setItem(PKCE_STATE_KEY, state);
  window.localStorage.setItem(PKCE_CLIENT_KEY, cleanId);

  const params = new URLSearchParams({
    client_id: cleanId,
    response_type: 'code',
    redirect_uri: getSpotifyRedirectUri(),
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope:
      'user-read-private playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state',
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

export async function fetchSpotifyUserAndPlaylists(
  accessToken: string,
): Promise<{ displayName: string; playlists: SavedMediaPlaylist[] }> {
  const [meRes, plRes] = await Promise.all([
    fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    fetch('https://api.spotify.com/v1/me/playlists?limit=8', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  ]);

  if (!meRes.ok) {
    throw new Error('Spotify session expired or unauthorized');
  }
  const me = (await meRes.json()) as { display_name?: string; id?: string };
  const plData = plRes.ok
    ? ((await plRes.json()) as {
        items?: Array<{
          id: string;
          name: string;
          uri: string;
          tracks?: { total?: number };
          images?: Array<{ url: string }>;
        }>;
      })
    : { items: [] };

  const playlists: SavedMediaPlaylist[] = (plData.items ?? []).map((pl) => ({
    id: `sp-${pl.id}`,
    app: 'spotify',
    title: pl.name,
    sub: `Spotify · ${pl.tracks?.total ?? 0} tracks`,
    embedUrl: `https://open.spotify.com/embed/playlist/${pl.id}?utm_source=generator&theme=0`,
    uri: pl.uri,
    thumb: pl.images?.[0]?.url || '/images/juice-2.jpg',
  }));

  return {
    displayName: me.display_name || me.id || 'Spotify User',
    playlists,
  };
}

export async function completeSpotifyCallbackIfPresent(): Promise<SpotifyAccountState | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expectedState = window.localStorage.getItem(PKCE_STATE_KEY);
  const verifier = window.localStorage.getItem(PKCE_VERIFIER_KEY);
  const clientId = window.localStorage.getItem(PKCE_CLIENT_KEY);

  if (!code || !state || !expectedState || state !== expectedState || !verifier || !clientId) {
    return null;
  }

  // Clear callback query params immediately
  window.history.replaceState({}, document.title, window.location.pathname);
  window.localStorage.removeItem(PKCE_STATE_KEY);
  window.localStorage.removeItem(PKCE_VERIFIER_KEY);

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: getSpotifyRedirectUri(),
    code_verifier: verifier,
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!tokenRes.ok) {
    throw new Error('Failed to exchange Spotify authorization code');
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const info = await fetchSpotifyUserAndPlaylists(tokenData.access_token);
  return {
    clientId,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: Date.now() + tokenData.expires_in * 1000,
    displayName: info.displayName,
    playlists: info.playlists,
  };
}

export async function playSpotifyPlaylistOnDevice(
  accessToken: string,
  contextUri: string,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch('https://api.spotify.com/v1/me/player/play', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ context_uri: contextUri }),
  });

  if (res.ok || res.status === 204) {
    return { ok: true, message: 'Playing on your active Spotify device' };
  }
  if (res.status === 404) {
    return {
      ok: false,
      message: 'Open Spotify on your TV or phone once so it appears as an active device',
    };
  }
  return {
    ok: false,
    message: 'Playback control requires Spotify Premium & an active Spotify app',
  };
}
