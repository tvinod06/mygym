import {
  getApiBaseUrl,
  getSessionHeaders,
  type SavedMediaPlaylist,
  type SpotifyAccountState,
} from './cloudSync';

// Ephemeral PKCE state during the OAuth redirect roundtrip only
const PKCE_VERIFIER_KEY = 'mygym_spotify_pkce_verifier_v2';
const PKCE_STATE_KEY = 'mygym_spotify_pkce_state_v2';
const PKCE_CLIENT_KEY = 'mygym_spotify_pkce_client_v2';
const PKCE_HOUSEHOLD_KEY = 'mygym_spotify_pkce_household_v2';

// Official Personal Web API scopes including Web Playback SDK (`streaming`)
const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'playlist-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ');

export const PLAYLIST_CACHE_TTL_MS = 60_000;

export interface SpotifyBackendStatus {
  hasClientId: boolean;
  linked: boolean;
  hasRefreshToken: boolean;
  hasStreamingScope: boolean;
  expiresAt: number | null;
  grantedScope?: string;
  accountId?: string;
  displayName?: string;
}

interface InMemorySpotifyToken {
  accessToken: string;
  expiresAt: number;
  grantedScope?: string;
}

// Keep access token strictly in JS heap (never serialized to localStorage or rendered in DOM)
let inMemoryToken: InMemorySpotifyToken | null = null;
let cachedBackendStatus: SpotifyBackendStatus | null = null;

function scrubLegacyBrowserSecrets(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('mygym_spotify_pkce_verifier');
    window.localStorage.removeItem('mygym_spotify_pkce_state');
    window.localStorage.removeItem('mygym_spotify_pkce_client');
    window.sessionStorage.removeItem('mygym_spotify_secret_session_v1');
  } catch {
    // ignore storage errors
  }
}

scrubLegacyBrowserSecrets();

export function hasSpotifySession(): boolean {
  return Boolean(inMemoryToken?.accessToken || cachedBackendStatus?.linked);
}

export function hasSpotifyStreamingScope(account?: SpotifyAccountState): boolean {
  const scope =
    inMemoryToken?.grantedScope ||
    cachedBackendStatus?.grantedScope ||
    account?.grantedScope ||
    '';
  return scope.split(/\s+/).includes('streaming');
}

export function getCachedSpotifyBackendStatus(): SpotifyBackendStatus | null {
  return cachedBackendStatus;
}

export function clearSpotifySessionSecrets(): void {
  inMemoryToken = null;
  scrubLegacyBrowserSecrets();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);
      window.sessionStorage.removeItem(PKCE_STATE_KEY);
      window.sessionStorage.removeItem(PKCE_CLIENT_KEY);
      window.sessionStorage.removeItem(PKCE_HOUSEHOLD_KEY);
    } catch {
      // ignore
    }
  }
}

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

export async function fetchSpotifyBackendStatus(
  householdId = 'default-home',
): Promise<SpotifyBackendStatus | null> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/spotify/status?household=${encodeURIComponent(householdId)}`,
      { headers: getSessionHeaders(), credentials: 'include', cache: 'no-store' },
    );
    if (!res.ok) return null;
    const status = (await res.json()) as SpotifyBackendStatus;
    cachedBackendStatus = status;
    return status;
  } catch {
    return null;
  }
}

export async function saveSpotifyClientIdToBackend(
  clientId: string,
  householdId = 'default-home',
): Promise<SpotifyBackendStatus | null> {
  const cleanId = clientId.trim();
  if (!cleanId) return cachedBackendStatus;
  const base = getApiBaseUrl();
  const res = await fetch(
    `${base}/api/spotify/client?household=${encodeURIComponent(householdId)}`,
    {
      method: 'POST',
      headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ clientId: cleanId }),
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { backendStatus?: SpotifyBackendStatus };
  if (data.backendStatus) {
    cachedBackendStatus = data.backendStatus;
    return data.backendStatus;
  }
  return null;
}

export async function hydrateSpotifyFromBackend(
  householdId = 'default-home',
): Promise<{
  status: SpotifyBackendStatus | null;
  accountUpdate?: SpotifyAccountState;
}> {
  const status = await fetchSpotifyBackendStatus(householdId);
  if (!status || !status.linked) {
    inMemoryToken = null;
    return { status };
  }

  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/spotify/sdk-token?household=${encodeURIComponent(householdId)}`,
      { method: 'POST', headers: getSessionHeaders(), credentials: 'include', cache: 'no-store' },
    );
    if (!res.ok) {
      inMemoryToken = null;
      const refreshedStatus = await fetchSpotifyBackendStatus(householdId);
      return { status: refreshedStatus };
    }
    const tokenRes = (await res.json()) as {
      ok: boolean;
      accessToken?: string;
      expiresAt?: number;
      grantedScope?: string;
      accountId?: string;
      displayName?: string;
    };
    if (tokenRes.ok && tokenRes.accessToken) {
      inMemoryToken = {
        accessToken: tokenRes.accessToken,
        expiresAt: tokenRes.expiresAt ?? Date.now() + 300_000,
        grantedScope: tokenRes.grantedScope ?? status.grantedScope,
      };
      const updatedAccount: SpotifyAccountState = {
        accountId: tokenRes.accountId ?? status.accountId,
        displayName: tokenRes.displayName ?? status.displayName,
        grantedScope: tokenRes.grantedScope ?? status.grantedScope,
      };
      return { status, accountUpdate: updatedAccount };
    }
  } catch {
    // offline fallback
  }
  return { status };
}

export async function startSpotifyPKCELogin(
  clientId?: string,
  householdId = 'default-home',
): Promise<void> {
  const cleanId = clientId?.trim() || '';
  const verifier = randomString(64);
  const state = randomString(24);
  const challenge = await sha256Base64Url(verifier);
  const redirectUri = getSpotifyRedirectUri();

  window.sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  window.sessionStorage.setItem(PKCE_STATE_KEY, state);
  window.sessionStorage.setItem(PKCE_HOUSEHOLD_KEY, householdId);
  if (cleanId) {
    window.sessionStorage.setItem(PKCE_CLIENT_KEY, cleanId);
  } else {
    window.sessionStorage.removeItem(PKCE_CLIENT_KEY);
  }

  const base = getApiBaseUrl();
  const res = await fetch(
    `${base}/api/spotify/authorize-url?household=${encodeURIComponent(householdId)}`,
    {
      method: 'POST',
      headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({
        clientId: cleanId || undefined,
        redirectUri,
        codeChallenge: challenge,
        state,
        scopes: SPOTIFY_SCOPES,
      }),
    },
  );

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    authorizeUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.authorizeUrl) {
    throw new Error(data.error || 'Enter your Spotify App Client ID first.');
  }

  window.location.assign(data.authorizeUrl);
}

export async function getFreshSpotifyAccessToken(
  householdId = 'default-home',
  forceRefresh = false,
): Promise<string> {
  const validNow =
    !forceRefresh &&
    Boolean(inMemoryToken?.accessToken) &&
    typeof inMemoryToken?.expiresAt === 'number' &&
    Date.now() < inMemoryToken.expiresAt - 60_000;

  if (validNow && inMemoryToken) {
    return inMemoryToken.accessToken;
  }

  const base = getApiBaseUrl();
  const res = await fetch(
    `${base}/api/spotify/sdk-token?household=${encodeURIComponent(householdId)}`,
    { method: 'POST', headers: getSessionHeaders(), credentials: 'include', cache: 'no-store' },
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: SpotifyApiError['code'];
    error?: string;
    accessToken?: string;
    expiresAt?: number;
    grantedScope?: string;
  };

  if (!res.ok || !data.ok || !data.accessToken) {
    inMemoryToken = null;
    await fetchSpotifyBackendStatus(householdId);
    throw new SpotifyApiError(
      data.error || 'Spotify session not linked in cloud yet.',
      res.status || 401,
      data.code || 'reauth_required',
    );
  }

  inMemoryToken = {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt ?? Date.now() + 300_000,
    grantedScope: data.grantedScope,
  };
  return data.accessToken;
}

export async function disconnectSpotifySession(
  householdId = 'default-home',
  clearClientId = false,
): Promise<SpotifyBackendStatus | null> {
  clearSpotifySessionSecrets();
  try {
    const base = getApiBaseUrl();
    const res = await fetch(
      `${base}/api/spotify/disconnect?household=${encodeURIComponent(householdId)}`,
      {
        method: 'POST',
        headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ clearClientId }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      backendStatus?: SpotifyBackendStatus;
    };
    if (data.backendStatus) {
      cachedBackendStatus = data.backendStatus;
      return data.backendStatus;
    }
  } catch {
    // ignore offline error
  }
  cachedBackendStatus = null;
  return null;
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
  householdId = 'default-home',
): Promise<{ res: Response; updatedAccount: SpotifyAccountState }> {
  if (account.quotaExceeded) {
    throw new SpotifyApiError(
      'Spotify quota exceeded for this Personal app (QUOTA_EXCEEDED). Endpoint calls paused; visit developer.spotify.com/business/apply if higher limits are needed.',
      429,
      'quota_exceeded',
    );
  }

  const token = await getFreshSpotifyAccessToken(householdId, attempt > 0);
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    if (attempt === 0) {
      return spotifyApiFetch(path, account, init, attempt + 1, householdId);
    }
    inMemoryToken = null;
    throw new SpotifyApiError(
      'Spotify session expired (401). Please sign in again.',
      401,
      'reauth_required',
    );
  }

  if (res.status === 403) {
    const err = await parseErrorBody(res);
    throw new SpotifyApiError(
      `Spotify 403 Forbidden${err.message ? ` (${err.message})` : ''}: Verify (1) your account is in Spotify Dashboard User Management (up to 5 users on Personal), (2) app owner has Spotify Premium, and (3) streaming & playback permissions are approved.`,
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
      return spotifyApiFetch(path, account, init, attempt + 1, householdId);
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
      err.message || 'No active Spotify Connect device ready yet.',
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

  return { res, updatedAccount: account };
}

export async function fetchSpotifyUserAndPlaylists(
  account: SpotifyAccountState,
  householdId = 'default-home',
): Promise<{
  accountId: string;
  displayName: string;
  playlists: SavedMediaPlaylist[];
  updatedAccount: SpotifyAccountState;
}> {
  const meCall = await spotifyApiFetch('/me', account, {}, 0, householdId);
  const me = (await meCall.res.json()) as {
    account_id?: string;
    id?: string;
    display_name?: string | null;
  };

  const plCall = await spotifyApiFetch('/me/playlists?limit=8', meCall.updatedAccount, {}, 0, householdId);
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
    sub: `Spotify · ${pl.items?.total ?? pl.tracks?.total ?? 0} tracks`,
    embedUrl: `https://open.spotify.com/embed/playlist/${pl.id}?utm_source=generator&theme=0`,
    uri: pl.uri,
    thumb: pl.images?.[0]?.url || '/images/juice-2.jpg',
  }));

  const grantedScope = inMemoryToken?.grantedScope || account.grantedScope;

  return {
    accountId: me.account_id || me.id || 'spotify-user',
    displayName: me.display_name || me.account_id || me.id || 'Spotify Member',
    playlists,
    updatedAccount: {
      accountId: me.account_id || me.id,
      displayName: me.display_name || me.account_id || me.id || 'Spotify Member',
      playlists,
      playlistsCachedAt: Date.now(),
      quotaExceeded: false,
      grantedScope,
    },
  };
}

export async function completeSpotifyCallbackIfPresent(
  defaultHouseholdId = 'default-home',
): Promise<{ account: SpotifyAccountState; backendStatus?: SpotifyBackendStatus } | null> {
  const url = new URL(window.location.href);
  const oauthError = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  // Scrub URL params immediately so authorization codes never remain visible in address bar
  if (oauthError || code || state) {
    window.history.replaceState({}, document.title, '/');
  }

  const expectedState = window.sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = window.sessionStorage.getItem(PKCE_VERIFIER_KEY);
  const clientId = window.sessionStorage.getItem(PKCE_CLIENT_KEY) || undefined;
  const householdId = window.sessionStorage.getItem(PKCE_HOUSEHOLD_KEY) || defaultHouseholdId;

  if (oauthError) {
    throw new SpotifyApiError(
      `Spotify authorization canceled or denied (${oauthError}).`,
      400,
      'http_error',
    );
  }

  if (!code || !state || !expectedState || state !== expectedState || !verifier) {
    return null;
  }

  window.sessionStorage.removeItem(PKCE_STATE_KEY);
  window.sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  window.sessionStorage.removeItem(PKCE_CLIENT_KEY);
  window.sessionStorage.removeItem(PKCE_HOUSEHOLD_KEY);

  const base = getApiBaseUrl();
  const exchangeRes = await fetch(
    `${base}/api/spotify/exchange?household=${encodeURIComponent(householdId)}`,
    {
      method: 'POST',
      headers: getSessionHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({
        code,
        codeVerifier: verifier,
        redirectUri: getSpotifyRedirectUri(),
        clientId,
      }),
    },
  );

  const data = (await exchangeRes.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: number;
    error?: string;
    accessToken?: string;
    expiresAt?: number;
    grantedScope?: string;
    account?: SpotifyAccountState;
    backendStatus?: SpotifyBackendStatus;
  };

  if (!exchangeRes.ok || !data.ok || !data.accessToken || !data.account) {
    throw new SpotifyApiError(
      data.error || 'Spotify token exchange failed.',
      data.status || exchangeRes.status || 400,
      'reauth_required',
    );
  }

  inMemoryToken = {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt ?? Date.now() + 3_600_000,
    grantedScope: data.grantedScope,
  };
  if (data.backendStatus) {
    cachedBackendStatus = data.backendStatus;
  }

  return { account: data.account, backendStatus: data.backendStatus };
}

export interface SpotifyDevice {
  id: string | null;
  is_active: boolean;
  name: string;
  type: string;
}

export async function getSpotifyDevices(
  account: SpotifyAccountState,
  householdId = 'default-home',
): Promise<{ devices: SpotifyDevice[]; updatedAccount: SpotifyAccountState }> {
  const call = await spotifyApiFetch('/me/player/devices', account, {}, 0, householdId);
  const data = (await call.res.json()) as { devices?: SpotifyDevice[] };
  return { devices: data.devices ?? [], updatedAccount: call.updatedAccount };
}

export async function getCurrentlyPlayingTrack(
  account: SpotifyAccountState,
  householdId = 'default-home',
): Promise<{
  isPlaying: boolean;
  trackLabel: string | null;
  updatedAccount: SpotifyAccountState;
}> {
  const call = await spotifyApiFetch('/me/player/currently-playing', account, {}, 0, householdId);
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
  options?: { contextUri?: string; deviceId?: string; householdId?: string },
): Promise<{ message: string; updatedAccount: SpotifyAccountState }> {
  const householdId = options?.householdId || 'default-home';
  const deviceQuery = options?.deviceId
    ? `?device_id=${encodeURIComponent(options.deviceId)}`
    : '';

  if (action === 'play') {
    const payload = options?.contextUri
      ? options.contextUri.startsWith('spotify:track:')
        ? { uris: [options.contextUri] }
        : { context_uri: options.contextUri }
      : undefined;
    const call = await spotifyApiFetch(
      `/me/player/play${deviceQuery}`,
      account,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: payload ? JSON.stringify(payload) : undefined,
      },
      0,
      householdId,
    );
    return { message: 'Playing via Spotify Premium', updatedAccount: call.updatedAccount };
  }
  if (action === 'pause') {
    const call = await spotifyApiFetch(
      `/me/player/pause${deviceQuery}`,
      account,
      { method: 'PUT' },
      0,
      householdId,
    );
    return { message: 'Paused Spotify playback', updatedAccount: call.updatedAccount };
  }
  if (action === 'next') {
    const call = await spotifyApiFetch(
      `/me/player/next${deviceQuery}`,
      account,
      { method: 'POST' },
      0,
      householdId,
    );
    return { message: 'Skipped to next track', updatedAccount: call.updatedAccount };
  }
  const call = await spotifyApiFetch(
    `/me/player/previous${deviceQuery}`,
    account,
    { method: 'POST' },
    0,
    householdId,
  );
  return { message: 'Skipped to previous track', updatedAccount: call.updatedAccount };
}
