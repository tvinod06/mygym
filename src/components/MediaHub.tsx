import { useState, type FormEvent } from 'react';
import { MEDIA_PRESETS } from '../data/program';
import type { MediaConfigState, SavedMediaPlaylist, SpotifyAccountState } from '../lib/cloudSync';
import {
  fetchSpotifyUserAndPlaylists,
  getCurrentlyPlayingTrack,
  getLoopbackOriginUrl,
  getSpotifyDevices,
  getSpotifyRedirectUri,
  isUsingDisallowedLocalhost,
  PLAYLIST_CACHE_TTL_MS,
  sendSpotifyPlaybackCommand,
  SpotifyApiError,
  startSpotifyPKCELogin,
  type SpotifyDevice,
} from '../lib/spotifyAuth';
import { parseCustomMediaUrl } from '../lib/workoutEngine';
import type { MediaAppKey } from '../types/gym';

interface MediaHubProps {
  activeApp: MediaAppKey;
  onSelectApp: (app: MediaAppKey) => void;
  mediaConfig: MediaConfigState;
  onUpdateMediaConfig: (updater: (prev: MediaConfigState) => MediaConfigState) => void;
  minimized: boolean;
  onSetMinimized: (minimized: boolean) => void;
}

export function MediaHub({
  mediaConfig,
  onUpdateMediaConfig,
  minimized,
  onSetMinimized,
}: MediaHubProps) {
  const [embedActive, setEmbedActive] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const [showSpotifySetup, setShowSpotifySetup] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState(mediaConfig.spotify?.clientId ?? '');
  const [spotifyStatus, setSpotifyStatus] = useState<string | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);

  const appPreset = MEDIA_PRESETS.spotify;
  const spotifyAccount: SpotifyAccountState | undefined = mediaConfig.spotify;
  const spotifyConnected = Boolean(spotifyAccount?.accessToken && spotifyAccount?.displayName);
  const onDisallowedLocalhost = isUsingDisallowedLocalhost();
  const redirectUri = getSpotifyRedirectUri();

  const savedForSpotify = (mediaConfig.savedLibrary ?? []).filter(
    (item) => item.app === 'spotify',
  );
  const spotifyUserPlaylists = spotifyConnected ? spotifyAccount?.playlists ?? [] : [];

  const combinedQueue: Array<
    SavedMediaPlaylist | { title: string; sub: string; embedUrl: string; thumb: string; uri?: string }
  > = [...spotifyUserPlaylists, ...savedForSpotify, ...appPreset.queue];

  const queueItem = combinedQueue[selectedQueueIdx] ?? combinedQueue[0];
  const customOverride = mediaConfig.customMusicEmbeds?.spotify;

  const effectiveEmbedUrl = customOverride?.url || queueItem?.embedUrl || appPreset.embedUrl;
  const effectiveTitle = customOverride?.label || queueItem?.title || appPreset.title;
  const effectiveSub = queueItem?.sub || appPreset.sub;

  const handleSpotifyError = (err: unknown) => {
    if (err instanceof SpotifyApiError) {
      if (err.code === 'quota_exceeded') {
        onUpdateMediaConfig((prev) => ({
          ...prev,
          spotify: prev.spotify ? { ...prev.spotify, quotaExceeded: true } : undefined,
        }));
      } else if (err.code === 'reauth_required') {
        onUpdateMediaConfig((prev) => ({
          ...prev,
          spotify: prev.spotify?.clientId
            ? { clientId: prev.spotify.clientId }
            : undefined,
        }));
        setShowSpotifySetup(true);
      }
      setSpotifyStatus(err.message);
      return;
    }
    setSpotifyStatus(err instanceof Error ? err.message : 'Spotify request failed');
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMediaUrl(urlInput);
    if (!parsed.app || !parsed.embedUrl) {
      setUrlError('Paste a valid open.spotify.com playlist, album, or track link');
      return;
    }
    const newEntry: SavedMediaPlaylist = {
      id: `spotify-${Date.now()}`,
      app: 'spotify',
      title: parsed.label,
      sub: 'Spotify · Saved in Cloud',
      embedUrl: parsed.embedUrl,
      thumb: '/images/juice-2.jpg',
    };
    onUpdateMediaConfig((prev) => ({
      ...prev,
      customMusicEmbeds: {
        ...prev.customMusicEmbeds,
        spotify: { url: parsed.embedUrl!, label: parsed.label },
      },
      savedLibrary: [
        newEntry,
        ...(prev.savedLibrary ?? []).filter((x) => x.embedUrl !== parsed.embedUrl),
      ].slice(0, 12),
    }));
    setSelectedQueueIdx(0);
    setEmbedActive(true);
    setIsPlaying(true);
    setUrlInput('');
    setUrlError('');
  };

  const handleConnectSpotify = async (e: FormEvent) => {
    e.preventDefault();
    if (onDisallowedLocalhost) {
      setSpotifyStatus(
        'Spotify forbids "localhost" in Redirect URIs. Click "Switch localhost → 127.0.0.1" first.',
      );
      return;
    }
    const cid = clientIdDraft.trim();
    if (!cid) {
      setSpotifyStatus('Enter your Spotify App Client ID first.');
      return;
    }
    onUpdateMediaConfig((prev) => ({
      ...prev,
      spotify: { ...(prev.spotify ?? {}), clientId: cid, quotaExceeded: false },
    }));
    try {
      await startSpotifyPKCELogin(cid);
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const handleDisconnectSpotify = () => {
    onUpdateMediaConfig((prev) => ({
      ...prev,
      spotify: prev.spotify?.clientId ? { clientId: prev.spotify.clientId } : undefined,
    }));
    setDevices([]);
    setNowPlaying(null);
    setSpotifyStatus('Spotify disconnected and tokens cleared.');
  };

  const handleSyncSpotifyPlaylists = async () => {
    if (!spotifyAccount) return;
    if (
      spotifyAccount.playlistsCachedAt &&
      Date.now() - spotifyAccount.playlistsCachedAt < PLAYLIST_CACHE_TTL_MS
    ) {
      setSpotifyStatus('Playlists up to date (cached to preserve Personal quota).');
      return;
    }
    try {
      const info = await fetchSpotifyUserAndPlaylists(spotifyAccount);
      onUpdateMediaConfig((prev) => ({ ...prev, spotify: info.updatedAccount }));
      setSpotifyStatus(`Synced ${info.playlists.length} playlists for ${info.displayName}.`);
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const handleLoadDevicesAndTrack = async () => {
    if (!spotifyAccount) return;
    try {
      const devCall = await getSpotifyDevices(spotifyAccount);
      setDevices(devCall.devices);
      const activeDev = devCall.devices.find((d) => d.is_active) ?? devCall.devices[0];
      if (activeDev?.id) setSelectedDeviceId(activeDev.id);

      const curCall = await getCurrentlyPlayingTrack(devCall.updatedAccount);
      onUpdateMediaConfig((prev) => ({ ...prev, spotify: curCall.updatedAccount }));
      setNowPlaying(curCall.trackLabel);
      setSpotifyStatus(
        devCall.devices.length > 0
          ? `Found ${devCall.devices.length} Spotify device(s)`
          : 'No active Spotify Connect device yet — open Spotify on your TV or phone once.',
      );
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const handlePlayback = async (
    action: 'play' | 'pause' | 'next' | 'previous',
    contextUri?: string,
  ) => {
    if (!spotifyAccount) return;
    try {
      const res = await sendSpotifyPlaybackCommand(spotifyAccount, action, {
        contextUri,
        deviceId: selectedDeviceId || undefined,
      });
      onUpdateMediaConfig((prev) => ({ ...prev, spotify: res.updatedAccount }));
      setSpotifyStatus(res.message);
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const selectQueueIndex = (nextIdx: number) => {
    const safeLen = Math.max(1, combinedQueue.length);
    const wrapped = (nextIdx + safeLen) % safeLen;
    const item = combinedQueue[wrapped];
    setSelectedQueueIdx(wrapped);
    if (item) {
      onUpdateMediaConfig((prev) => ({
        ...prev,
        customMusicEmbeds: {
          ...prev.customMusicEmbeds,
          spotify: { url: item.embedUrl, label: item.title },
        },
      }));
    }
    setEmbedActive(true);
    setIsPlaying(true);
  };

  const handleDockPrev = () => {
    if (spotifyConnected) {
      void handlePlayback('previous');
    } else {
      selectQueueIndex(selectedQueueIdx - 1);
    }
  };

  const handleDockNext = () => {
    if (spotifyConnected) {
      void handlePlayback('next');
    } else {
      selectQueueIndex(selectedQueueIdx + 1);
    }
  };

  const handleDockPlayPause = () => {
    const nextState = !isPlaying;
    setIsPlaying(nextState);
    if (spotifyConnected) {
      void handlePlayback(
        nextState ? 'play' : 'pause',
        nextState && queueItem && 'uri' in queueItem ? queueItem.uri : undefined,
      );
    } else {
      setEmbedActive(nextState || true);
    }
  };

  return (
    <aside
      className={`music-float-shell ${minimized ? 'minimized' : 'expanded'}`}
      aria-label="Floating Music Player"
    >
      {/* Keep Spotify embed mounted cleanly even when minimized */}
      <div className={minimized ? 'music-drawer is-hidden' : 'music-drawer'}>
        <div className="panel-header">
          <span className="spotify-brand-chip">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" fill="#1db954" />
              <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="panel-title">Spotify Entertainment</span>
          </span>

          <div className="music-drawer-head-actions">
            <button
              type="button"
              className="nav-step-btn"
              onClick={() => setShowSpotifySetup((s) => !s)}
            >
              {spotifyConnected ? spotifyAccount?.displayName : 'Link Spotify'}
            </button>
            <button
              type="button"
              className="nav-step-btn"
              onClick={() => onSetMinimized(true)}
            >
              Minimise —
            </button>
          </div>
        </div>

        {showSpotifySetup && (
          <form className="spotify-connect-box" onSubmit={handleConnectSpotify}>
            <span className="partner-sub">
              <strong>Spotify Personal App (PKCE):</strong> Add this Redirect URI in{' '}
              <a
                href="https://developer.spotify.com/dashboard"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--btn-blue)' }}
              >
                developer.spotify.com/dashboard
              </a>
              :
            </span>
            <code className="spotify-redirect-code">{redirectUri}</code>

            {onDisallowedLocalhost && (
              <button
                type="button"
                className="nav-step-btn"
                onClick={() => window.location.assign(getLoopbackOriginUrl())}
              >
                Switch localhost → 127.0.0.1
              </button>
            )}

            <div className="media-url-form">
              <input
                className="media-url-input"
                value={clientIdDraft}
                onChange={(e) => setClientIdDraft(e.target.value)}
                placeholder="Paste Spotify Client ID..."
                aria-label="Spotify Client ID"
              />
              <button type="submit" className="nav-step-btn">
                Authorize
              </button>
            </div>

            {spotifyConnected && (
              <div className="media-actions-row">
                <button
                  type="button"
                  className="nav-step-btn"
                  onClick={() => void handleSyncSpotifyPlaylists()}
                >
                  Refresh Playlists
                </button>
                <button
                  type="button"
                  className="nav-step-btn"
                  onClick={() => void handleLoadDevicesAndTrack()}
                >
                  Devices
                </button>
                <button
                  type="button"
                  className="nav-step-btn"
                  onClick={handleDisconnectSpotify}
                >
                  Disconnect
                </button>
              </div>
            )}
          </form>
        )}

        <div className="media-thumb-wrap">
          {embedActive && effectiveEmbedUrl && (
            <iframe
              key={effectiveEmbedUrl}
              src={effectiveEmbedUrl}
              title={effectiveTitle}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
            />
          )}
        </div>

        {devices.length > 0 && (
          <div className="media-actions-row" style={{ flexWrap: 'wrap' }}>
            {devices.slice(0, 3).map((d) => (
              <button
                key={d.id || d.name}
                type="button"
                className={`nav-step-btn ${selectedDeviceId === d.id ? 'active-pill' : ''}`}
                onClick={() => setSelectedDeviceId(d.id || '')}
              >
                {d.name}
              </button>
            ))}
          </div>
        )}

        {spotifyStatus && <span className="music-status-line">{spotifyStatus}</span>}

        <form className="media-url-form" onSubmit={handleUrlSubmit}>
          <input
            className="media-url-input"
            type="url"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (urlError) setUrlError('');
            }}
            placeholder="Paste open.spotify.com playlist/track URL..."
            aria-label="Custom Spotify URL"
          />
          <button type="submit" className="nav-step-btn">
            Save
          </button>
        </form>
        {urlError && <span className="music-error-line">{urlError}</span>}

        <div className="media-queue-compact">
          {combinedQueue.slice(0, 3).map((item, idx) => (
            <button
              key={`${item.title}-${idx}`}
              type="button"
              className={`queue-chip ${idx === selectedQueueIdx ? 'active' : ''}`}
              onClick={() => selectQueueIndex(idx)}
            >
              {item.title}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom-Right Floating Corner Dock (Minimized shows ONLY Prev, Play/Pause, Next, Expand) */}
      <div className={`music-dock ${minimized ? 'minimized' : ''}`}>
        {!minimized && (
          <>
            <div className="track-disc" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            </div>
            <div className="track-info">
              <span className="track-title">{nowPlaying || effectiveTitle}</span>
              <span className="track-artist">{effectiveSub}</span>
            </div>
          </>
        )}

        <div className="dock-controls">
          <button
            className="dock-btn dock-prev"
            type="button"
            onClick={handleDockPrev}
            aria-label="Previous track"
            title="Previous"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <rect x="5" y="5" width="2.5" height="14" rx="1" />
              <polygon points="19 5 9 12 19 19 19 5" />
            </svg>
          </button>

          <button
            className="dock-btn dock-play"
            type="button"
            onClick={handleDockPlayPause}
            aria-label={isPlaying ? 'Pause music' : 'Play music'}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
            )}
          </button>

          <button
            className="dock-btn dock-next"
            type="button"
            onClick={handleDockNext}
            aria-label="Next track"
            title="Next"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <rect x="16.5" y="5" width="2.5" height="14" rx="1" />
              <polygon points="5 5 15 12 5 19 5 5" />
            </svg>
          </button>

          <button
            className="dock-btn dock-toggle"
            type="button"
            onClick={() => onSetMinimized(!minimized)}
            aria-label={minimized ? 'Expand entertainment player' : 'Minimise entertainment player'}
            title={minimized ? 'Expand' : 'Minimise'}
          >
            {minimized ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="18 15 12 9 6 15" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
