import type { SavedMediaPlaylist, SpotifyAccountState } from './cloudSync';

const PKCE_VERIFIER_KEY = 'mygym_spotify_pkce_verifier';
const PKCE_STATE_KEY = 'mygym_spotify_pkce_state';
const PKCE_CLIENT_KEY = 'mygym_spotify_pkce_client';

const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ');

export const PLAYLIST_CACHE_TTL_MS = 60_000;

export class SpotifyApiError extends Error {
  status: number;
  code: 'quota_exceeded' | 'reauth_required' | 'forbidden' | 'no_device' | 'rate_limited' | 'http_error';

  constructor(
    message: string,
    status: number,
    code: SpotifyApiError['code'],
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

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

// Spotify requires HTTPS, or explicit 127.0.0.1:PORT loopback (never "localhost")
export function getSpotifyRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:5173/callback';
  const { protocol, hostname, port, origin } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    const p = port || (protocol === 'https:' ? '443' : '5173');
    return `http://127.0.0.1:${p}/callback`;
  }
  return `${origin}/callback`;
}

export function isUsingDisallowedLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost';
}

export function getLoopbackOriginUrl(): string {
  const port = window.location.port ? `:${window.location.port}` : '';
  return `http://127.0.0.1${port}${window.location.pathname}`;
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
    scope: SPOTIFY_SCOPES,
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

export async function refreshSpotifyAccessToken(
  clientId: string,
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken: string; expiresAt: number }> {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    throw new SpotifyApiError(
      'Spotify token refresh failed. Please re-authorize your Spotify account.',
      res.status,
      'reauth_required',
    );
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

export async function ensureFreshSpotifyAccount(
  account: SpotifyAccountState,
): Promise<SpotifyAccountState> {
  if (!account.accessToken) {
    throw new SpotifyApiError('Spotify is not linked.', 401, 'reauth_required');
  }
  const expiresSoon = !account.expiresAt || Date.now() >= account.expiresAt - 60_000;
  if (!expiresSoon) {
    return account;
  }
  if (!account.clientId || !account.refreshToken) {
    throw new SpotifyApiError(
      'Spotify session expired. Please re-authorize.',
      401,
      'reauth_required',
    );
  }
  const refreshed = await refreshSpotifyAccessToken(account.clientId, account.refreshToken);
  return {
    ...account,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken,
    expiresAt: refreshed.expiresAt,
  };
}

async function parseErrorBody(res: Response): Promise<{ message?: string; reason?: string }> {
  try {
    const json = (await res.json()) as {
      reason?: string;
      error?: { message?: string; reason?: string };
      message?: string;
    };
    return {
      reason: json.reason ?? json.error?.reason,
      message: json.error?.message ?? json.message,
    };
  } catch {
    return {};
  }
}

export async function spotifyApiFetch(
  path: string,
  account: SpotifyAccountState,
  init: RequestInit = {},
  attempt = 0,
): Promise<{ res: Response; updatedAccount: SpotifyAccountState }> {
  if (account.quotaExceeded) {
    throw new SpotifyApiError(
      'Spotify quota exceeded for this Personal app (QUOTA_EXCEEDED). Endpoint calls paused; visit developer.spotify.com/business/apply if higher limits are needed.',
      429,
      'quota_exceeded',
    );
  }

  const currentAccount = await ensureFreshSpotifyAccount(account);
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${currentAccount.accessToken}`,
    },
  });

  if (res.status === 401) {
    if (attempt === 0 && currentAccount.clientId && currentAccount.refreshToken) {
      const refreshed = await refreshSpotifyAccessToken(
        currentAccount.clientId,
        currentAccount.refreshToken,
      );
      return spotifyApiFetch(
        path,
        {
          ...currentAccount,
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresAt: refreshed.expiresAt,
        },
        init,
        attempt + 1,
      );
    }
    throw new SpotifyApiError(
      'Spotify authorization expired (401). Please re-authorize.',
      401,
      'reauth_required',
    );
  }

  if (res.status === 403) {
    const err = await parseErrorBody(res);
    throw new SpotifyApiError(
      `Spotify 403 Forbidden${err.message ? ` (${err.message})` : ''}: For a Personal app, verify (1) your Spotify account is added under User Management (up to 5 users), (2) the app owner has Spotify Premium, (3) required scopes are approved, and (4) playback control requires Spotify Premium.`,
      403,
      'forbidden',
    );
  }

  if (res.status === 429) {
    const err = await parseErrorBody(res);
    if (err.reason === 'QUOTA_EXCEEDED') {
      throw new SpotifyApiError(
        'Spotify returned 429 QUOTA_EXCEEDED. Stopping automatic retries to protect your Personal app quota.',
        429,
        'quota_exceeded',
      );
    }
    const retryAfterSec = Math.min(10, Math.max(1, Number(res.headers.get('Retry-After') || '2')));
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, retryAfterSec * 1000));
      return spotifyApiFetch(path, currentAccount, init, attempt + 1);
    }
    throw new SpotifyApiError(
      `Spotify rate limited (429). Please wait ${retryAfterSec}s before trying again.`,
      429,
      'rate_limited',
    );
  }

  if (res.status === 404) {
    const err = await parseErrorBody(res);
    throw new SpotifyApiError(
      err.message ||
        'No active Spotify Connect device found (404). Open Spotify on your TV or phone once to activate a device.',
      404,
      'no_device',
    );
  }

  if (!res.ok && res.status !== 204) {
    const err = await parseErrorBody(res);
    throw new SpotifyApiError(
      `Spotify API error (${res.status}): ${err.message || res.statusText}`,
      res.status,
      'http_error',
    );
  }

  return { res, updatedAccount: currentAccount };
}

export async function fetchSpotifyUserAndPlaylists(
  account: SpotifyAccountState,
): Promise<{
  accountId: string;
  displayName: string;
  playlists: SavedMediaPlaylist[];
  updatedAccount: SpotifyAccountState;
}> {
  const meCall = await spotifyApiFetch('/me', account);
  const me = (await meCall.res.json()) as {
    account_id?: string;
    id?: string;
    display_name?: string | null;
  };

  const plCall = await spotifyApiFetch('/me/playlists?limit=8', meCall.updatedAccount);
  const plData = (await plCall.res.json()) as {
    items?: Array<{
      id: string;
      name: string;
      uri: string;
      items?: { total?: number };
      tracks?: { total?: number };
      images?: Array<{ url: string }>;
    }>;
  };

  const playlists: SavedMediaPlaylist[] = (plData.items ?? []).map((pl) => ({
    id: `sp-${pl.id}`,
    app: 'spotify',
    title: pl.name,
    sub: `Spotify · ${pl.items?.total ?? pl.tracks?.total ?? 0} items`,
    embedUrl: `https://open.spotify.com/embed/playlist/${pl.id}?utm_source=generator&theme=0`,
    uri: pl.uri,
    thumb: pl.images?.[0]?.url || '/images/juice-2.jpg',
  }));

  return {
    accountId: me.account_id || me.id || 'spotify-user',
    displayName: me.display_name || me.account_id || me.id || 'Spotify User',
    playlists,
    updatedAccount: {
      ...plCall.updatedAccount,
      accountId: me.account_id || me.id,
      displayName: me.display_name || me.account_id || me.id || 'Spotify User',
      playlists,
      playlistsCachedAt: Date.now(),
      quotaExceeded: false,
    },
  };
}

export async function completeSpotifyCallbackIfPresent(): Promise<SpotifyAccountState | null> {
  const url = new URL(window.location.href);
  const oauthError = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expectedState = window.localStorage.getItem(PKCE_STATE_KEY);
  const verifier = window.localStorage.getItem(PKCE_VERIFIER_KEY);
  const clientId = window.localStorage.getItem(PKCE_CLIENT_KEY);

  if (oauthError) {
    window.history.replaceState({}, document.title, '/');
    throw new SpotifyApiError(
      `Spotify authorization canceled or denied (${oauthError}).`,
      400,
      'http_error',
    );
  }

  if (!code || !state || !expectedState || state !== expectedState || !verifier || !clientId) {
    return null;
  }

  window.history.replaceState({}, document.title, '/');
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
    const err = await parseErrorBody(tokenRes);
    throw new SpotifyApiError(
      `Spotify token exchange failed (${tokenRes.status}): ${err.message || 'Check your Redirect URI in Spotify Dashboard'}`,
      tokenRes.status,
      'reauth_required',
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const baseAccount: SpotifyAccountState = {
    clientId,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: Date.now() + tokenData.expires_in * 1000,
  };

  const info = await fetchSpotifyUserAndPlaylists(baseAccount);
  return info.updatedAccount;
}

export interface SpotifyDevice {
  id: string | null;
  is_active: boolean;
  name: string;
  type: string;
}

export async function getSpotifyDevices(
  account: SpotifyAccountState,
): Promise<{ devices: SpotifyDevice[]; updatedAccount: SpotifyAccountState }> {
  const call = await spotifyApiFetch('/me/player/devices', account);
  const data = (await call.res.json()) as { devices?: SpotifyDevice[] };
  return { devices: data.devices ?? [], updatedAccount: call.updatedAccount };
}

export async function getCurrentlyPlayingTrack(
  account: SpotifyAccountState,
): Promise<{
  isPlaying: boolean;
  trackLabel: string | null;
  updatedAccount: SpotifyAccountState;
}> {
  const call = await spotifyApiFetch('/me/player/currently-playing', account);
  if (call.res.status === 204) {
    return { isPlaying: false, trackLabel: null, updatedAccount: call.updatedAccount };
  }
  const data = (await call.res.json()) as {
    is_playing?: boolean;
    item?: { name?: string; artists?: Array<{ name: string }> } | null;
  };
  const title = data.item?.name;
  const artist = data.item?.artists?.[0]?.name;
  return {
    isPlaying: Boolean(data.is_playing),
    trackLabel: title ? (artist ? `${title} · ${artist}` : title) : null,
    updatedAccount: call.updatedAccount,
  };
}

export async function sendSpotifyPlaybackCommand(
  account: SpotifyAccountState,
  action: 'play' | 'pause' | 'next' | 'previous',
  options?: { contextUri?: string; deviceId?: string },
): Promise<{ message: string; updatedAccount: SpotifyAccountState }> {
  const deviceQuery = options?.deviceId
    ? `?device_id=${encodeURIComponent(options.deviceId)}`
    : '';

  if (action === 'play') {
    const call = await spotifyApiFetch(`/me/player/play${deviceQuery}`, account, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: options?.contextUri ? JSON.stringify({ context_uri: options.contextUri }) : undefined,
    });
    return { message: 'Playing on Spotify Connect device', updatedAccount: call.updatedAccount };
  }
  if (action === 'pause') {
    const call = await spotifyApiFetch(`/me/player/pause${deviceQuery}`, account, {
      method: 'PUT',
    });
    return { message: 'Paused Spotify playback', updatedAccount: call.updatedAccount };
  }
  if (action === 'next') {
    const call = await spotifyApiFetch(`/me/player/next${deviceQuery}`, account, {
      method: 'POST',
    });
    return { message: 'Skipped to next track', updatedAccount: call.updatedAccount };
  }
  const call = await spotifyApiFetch(`/me/player/previous${deviceQuery}`, account, {
    method: 'POST',
  });
  return { message: 'Skipped to previous track', updatedAccount: call.updatedAccount };
}
