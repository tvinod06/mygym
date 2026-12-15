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
}

export function MediaHub({ mediaConfig, onUpdateMediaConfig }: MediaHubProps) {
  const [embedActive, setEmbedActive] = useState(true);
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
  const effectiveThumb = queueItem?.thumb || appPreset.thumb;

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

  return (
    <div className="media-hub">
      <div className="panel-header">
        <span className="spotify-brand-chip">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" fill="#1db954" />
            <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#111111" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#111111" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#111111" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span className="panel-title" style={{ color: 'var(--ink-primary)' }}>
            Music · Spotify
          </span>
        </span>
        <span className="panel-meta">
          {spotifyConnected ? `Linked: ${spotifyAccount?.displayName}` : 'Inline & Connect'}
        </span>
      </div>

      {/* Spotify Personal App OAuth Setup Drawer */}
      {showSpotifySetup && (
        <form className="spotify-connect-box" onSubmit={handleConnectSpotify}>
          <span className="partner-sub">
            <strong>Spotify Personal App Setup (PKCE):</strong> Open{' '}
            <a
              href="https://developer.spotify.com/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent-green)' }}
            >
              developer.spotify.com/dashboard
            </a>
            , select your app (verify <strong>Personal</strong> tier; owner needs Premium, up to 5 users in User Management), and add this exact Redirect URI under Settings:
          </span>
          <code className="spotify-redirect-code">{redirectUri}</code>

          {onDisallowedLocalhost && (
            <button
              type="button"
              className="mini-pill-btn active-pill"
              onClick={() => window.location.assign(getLoopbackOriginUrl())}
            >
              Switch localhost → 127.0.0.1 (Required by Spotify)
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
            <button type="submit" className="mini-pill-btn active-pill">
              Authorize
            </button>
          </div>

          <div className="media-actions-row">
            {spotifyConnected && (
              <>
                <button
                  type="button"
                  className="mini-pill-btn"
                  onClick={() => void handleSyncSpotifyPlaylists()}
                >
                  Refresh Playlists
                </button>
                <button
                  type="button"
                  className="mini-pill-btn"
                  onClick={handleDisconnectSpotify}
                >
                  Disconnect
                </button>
              </>
            )}
            <a
              href="https://developer.spotify.com/business/apply"
              target="_blank"
              rel="noopener noreferrer"
              className="partner-sub"
              style={{ marginLeft: 'auto', textDecoration: 'underline' }}
            >
              Commercial / Higher Quota?
            </a>
          </div>
        </form>
      )}

      <div className="media-player-card">
        <div className="media-thumb-wrap">
          {embedActive && effectiveEmbedUrl ? (
            <iframe
              key={effectiveEmbedUrl}
              src={effectiveEmbedUrl}
              title={effectiveTitle}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <>
              <img src={effectiveThumb} alt="Spotify stream preview" />
              <button
                className="media-play-btn"
                onClick={() => setEmbedActive(true)}
                aria-label="Play Spotify inline"
              >
                <span className="media-play-inner">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="7,5 19,12 7,19" />
                  </svg>
                </span>
              </button>
            </>
          )}
        </div>

        <div className="media-info">
          <div className="media-title-row">
            <span className="media-title">{effectiveTitle}</span>
            <span className="spotify-brand-chip">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" fill="#1db954" />
                <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#111111" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#111111" strokeWidth="1.7" strokeLinecap="round" />
                <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#111111" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <span>Spotify</span>
            </span>
          </div>
          <span className="media-sub">
            {nowPlaying ? `Playing: ${nowPlaying}` : effectiveSub}
          </span>

          <div className="media-actions-row" style={{ flexWrap: 'wrap' }}>
            <button className="media-launch-link" onClick={() => setEmbedActive((v) => !v)}>
              {embedActive ? 'Artwork' : 'Play Inline'}
            </button>
            <button
              className="media-launch-link"
              onClick={() => setShowSpotifySetup((s) => !s)}
            >
              {spotifyConnected ? `Account: ${spotifyAccount?.displayName}` : 'Link Spotify Account'}
            </button>
            {spotifyConnected && (
              <>
                <button
                  className="media-launch-link"
                  onClick={() => void handleLoadDevicesAndTrack()}
                >
                  Devices
                </button>
                <button
                  className="media-launch-link"
                  onClick={() => void handlePlayback('previous')}
                  aria-label="Spotify previous track"
                >
                  Prev
                </button>
                <button
                  className="media-launch-link"
                  onClick={() =>
                    void handlePlayback(
                      'play',
                      queueItem && 'uri' in queueItem ? queueItem.uri : undefined,
                    )
                  }
                  aria-label="Spotify play on device"
                >
                  Play
                </button>
                <button
                  className="media-launch-link"
                  onClick={() => void handlePlayback('pause')}
                  aria-label="Spotify pause"
                >
                  Pause
                </button>
                <button
                  className="media-launch-link"
                  onClick={() => void handlePlayback('next')}
                  aria-label="Spotify next track"
                >
                  Next
                </button>
              </>
            )}
          </div>

          {devices.length > 0 && (
            <div className="media-actions-row" style={{ flexWrap: 'wrap' }}>
              {devices.slice(0, 3).map((d) => (
                <button
                  key={d.id || d.name}
                  className={`mini-pill-btn ${selectedDeviceId === d.id ? 'active-pill' : ''}`}
                  onClick={() => setSelectedDeviceId(d.id || '')}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}

          {spotifyStatus && (
            <span style={{ fontSize: 11, color: 'var(--accent-gold)', lineHeight: 1.35 }}>
              {spotifyStatus}
            </span>
          )}
        </div>
      </div>

      <form className="media-url-form" onSubmit={handleUrlSubmit}>
        <input
          className="media-url-input"
          type="url"
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value);
            if (urlError) setUrlError('');
          }}
          placeholder="Paste open.spotify.com playlist/track link..."
          aria-label="Custom Spotify URL"
        />
        <button type="submit" className="mini-pill-btn">
          Save
        </button>
      </form>
      {urlError && <span style={{ fontSize: 11, color: 'var(--accent-rose)' }}>{urlError}</span>}

      <div className="media-queue">
        {combinedQueue.slice(0, 4).map((item, idx) => (
          <button
            key={`${item.title}-${idx}`}
            className="queue-item"
            onClick={() => {
              setSelectedQueueIdx(idx);
              onUpdateMediaConfig((prev) => ({
                ...prev,
                customMusicEmbeds: {
                  ...prev.customMusicEmbeds,
                  spotify: { url: item.embedUrl, label: item.title },
                },
              }));
              setEmbedActive(true);
            }}
          >
            <img src={item.thumb} alt={item.title} />
            <div className="queue-text">
              <span className="queue-name">{item.title}</span>
              <span className="queue-app">{item.sub}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
