import { useState, type FormEvent } from 'react';
import { MEDIA_PRESETS } from '../data/program';
import type { MediaConfigState, SavedMediaPlaylist, SpotifyAccountState } from '../lib/cloudSync';
import {
  getSpotifyRedirectUri,
  playSpotifyPlaylistOnDevice,
  startSpotifyPKCELogin,
} from '../lib/spotifyAuth';
import { parseCustomMediaUrl } from '../lib/workoutEngine';
import type { MediaAppKey } from '../types/gym';

interface MediaHubProps {
  activeApp: MediaAppKey;
  onSelectApp: (app: MediaAppKey) => void;
  mediaConfig: MediaConfigState;
  onUpdateMediaConfig: (updater: (prev: MediaConfigState) => MediaConfigState) => void;
}

export function MediaHub({
  activeApp,
  onSelectApp,
  mediaConfig,
  onUpdateMediaConfig,
}: MediaHubProps) {
  const [embedActive, setEmbedActive] = useState(true);
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const [showSpotifySetup, setShowSpotifySetup] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState(mediaConfig.spotify?.clientId ?? '');
  const [spotifyStatus, setSpotifyStatus] = useState<string | null>(null);

  const appPreset = MEDIA_PRESETS[activeApp];
  const isComingSoon = appPreset.comingSoon;
  const spotifyAccount: SpotifyAccountState | undefined = mediaConfig.spotify;
  const spotifyConnected = Boolean(spotifyAccount?.accessToken && spotifyAccount?.displayName);

  const savedForApp = (mediaConfig.savedLibrary ?? []).filter((item) => item.app === activeApp);
  const spotifyUserPlaylists =
    activeApp === 'spotify' && spotifyConnected ? spotifyAccount?.playlists ?? [] : [];

  const combinedQueue: Array<SavedMediaPlaylist | { title: string; sub: string; embedUrl: string; thumb: string; uri?: string }> = [
    ...spotifyUserPlaylists,
    ...savedForApp,
    ...appPreset.queue,
  ];

  const queueItem = combinedQueue[selectedQueueIdx] ?? combinedQueue[0];
  const customOverride =
    activeApp === 'ytmusic' || activeApp === 'spotify'
      ? mediaConfig.customMusicEmbeds?.[activeApp]
      : undefined;

  const effectiveEmbedUrl = !isComingSoon
    ? customOverride?.url || queueItem?.embedUrl || appPreset.embedUrl
    : '';
  const effectiveTitle = !isComingSoon
    ? customOverride?.label || queueItem?.title || appPreset.title
    : appPreset.title;
  const effectiveSub = queueItem?.sub || appPreset.sub;
  const effectiveThumb = queueItem?.thumb || appPreset.thumb;

  const handleSelectTile = (app: MediaAppKey) => {
    onSelectApp(app);
    setSelectedQueueIdx(0);
    setEmbedActive(!MEDIA_PRESETS[app].comingSoon);
    setUrlError('');
    setSpotifyStatus(null);
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMediaUrl(urlInput);
    if (!parsed.app || !parsed.embedUrl) {
      setUrlError('Paste a valid YT Music or Spotify playlist/track link');
      return;
    }
    const targetApp = parsed.app;
    const newEntry: SavedMediaPlaylist = {
      id: `${targetApp}-${Date.now()}`,
      app: targetApp,
      title: parsed.label,
      sub: targetApp === 'spotify' ? 'Spotify · Saved in Cloud' : 'YT Music · Saved in Cloud',
      embedUrl: parsed.embedUrl,
      thumb: targetApp === 'spotify' ? '/images/juice-2.jpg' : '/images/juice-4.jpg',
    };
    onUpdateMediaConfig((prev) => ({
      ...prev,
      customMusicEmbeds: {
        ...prev.customMusicEmbeds,
        [targetApp]: { url: parsed.embedUrl!, label: parsed.label },
      },
      savedLibrary: [
        newEntry,
        ...(prev.savedLibrary ?? []).filter((x) => x.embedUrl !== parsed.embedUrl),
      ].slice(0, 12),
    }));
    onSelectApp(targetApp);
    setSelectedQueueIdx(0);
    setEmbedActive(true);
    setUrlInput('');
    setUrlError('');
  };

  const handleConnectSpotify = async (e: FormEvent) => {
    e.preventDefault();
    const cid = clientIdDraft.trim();
    if (!cid) {
      setSpotifyStatus('Enter your Spotify Client ID first.');
      return;
    }
    onUpdateMediaConfig((prev) => ({
      ...prev,
      spotify: { ...(prev.spotify ?? {}), clientId: cid },
    }));
    try {
      await startSpotifyPKCELogin(cid);
    } catch (err) {
      setSpotifyStatus(err instanceof Error ? err.message : 'Unable to start Spotify OAuth');
    }
  };

  const handleDisconnectSpotify = () => {
    onUpdateMediaConfig((prev) => ({
      ...prev,
      spotify: prev.spotify?.clientId ? { clientId: prev.spotify.clientId } : undefined,
    }));
    setSpotifyStatus('Spotify disconnected');
  };

  const handlePlayOnSpotifyDevice = async (uri?: string) => {
    if (!spotifyAccount?.accessToken || !uri) return;
    const res = await playSpotifyPlaylistOnDevice(spotifyAccount.accessToken, uri);
    setSpotifyStatus(res.message);
  };

  return (
    <div className="media-hub">
      <div className="panel-header">
        <span className="panel-title">Music &amp; Entertainment</span>
        <span className="panel-meta">
          {isComingSoon
            ? `${appPreset.label} · Coming Soon`
            : activeApp === 'spotify' && spotifyConnected
              ? `Spotify · ${spotifyAccount?.displayName}`
              : `${appPreset.label} Inline`}
        </span>
      </div>

      <div className="app-tiles" role="group" aria-label="Streaming Apps">
        <button
          className={`app-tile ${activeApp === 'ytmusic' ? 'active' : ''}`}
          onClick={() => handleSelectTile('ytmusic')}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" fill="#d93250" />
            <circle cx="12" cy="12" r="5" stroke="#ffffff" strokeWidth="1.4" />
            <polygon points="10.5,9.5 15,12 10.5,14.5" fill="#ffffff" />
          </svg>
          <span>YT Music</span>
        </button>

        <button
          className={`app-tile ${activeApp === 'spotify' ? 'active' : ''}`}
          onClick={() => handleSelectTile('spotify')}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" fill="#d63039" />
            <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span>Spotify</span>
        </button>

        <button
          className={`app-tile coming-soon ${activeApp === 'youtube' ? 'active' : ''}`}
          onClick={() => handleSelectTile('youtube')}
        >
          <span className="soon-badge">Soon</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <rect x="2" y="5" width="20" height="14" rx="4" fill="#d93250" />
            <polygon points="10,9 16,12 10,15" fill="#ffffff" />
          </svg>
          <span>YouTube</span>
        </button>

        <button
          className={`app-tile coming-soon ${activeApp === 'netflix' ? 'active' : ''}`}
          onClick={() => handleSelectTile('netflix')}
        >
          <span className="soon-badge">Soon</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M7 4H10L14 15V4H17V20H14L10 9V20H7V4Z" fill="#e50914" />
          </svg>
          <span>Netflix</span>
        </button>
      </div>

      {/* Spotify OAuth Connection Drawer */}
      {activeApp === 'spotify' && showSpotifySetup && (
        <form className="spotify-connect-box" onSubmit={handleConnectSpotify}>
          <span className="partner-sub">
            Browser security isolates logins from other tabs. Connect via Spotify OAuth using your Spotify App Client ID (Redirect URI: <code>{getSpotifyRedirectUri()}</code>):
          </span>
          <div className="media-url-form">
            <input
              className="media-url-input"
              value={clientIdDraft}
              onChange={(e) => setClientIdDraft(e.target.value)}
              placeholder="Spotify App Client ID..."
              aria-label="Spotify Client ID"
            />
            <button type="submit" className="mini-pill-btn active-pill">
              Link
            </button>
          </div>
          {spotifyConnected && (
            <button type="button" className="mini-pill-btn" onClick={handleDisconnectSpotify}>
              Disconnect ({spotifyAccount?.displayName})
            </button>
          )}
        </form>
      )}

      <div className="media-player-card">
        <div className="media-thumb-wrap">
          {!isComingSoon && embedActive && effectiveEmbedUrl ? (
            <iframe
              key={effectiveEmbedUrl}
              src={effectiveEmbedUrl}
              title={effectiveTitle}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <>
              <img src={effectiveThumb} alt={`${appPreset.label} stream preview`} />
              {isComingSoon ? (
                <div className="coming-soon-overlay">
                  <span className="coming-soon-pill">Coming Soon</span>
                  <span className="coming-soon-hint">
                    Use YT Music or Spotify tabs for inline audio now
                  </span>
                </div>
              ) : (
                <button
                  className="media-play-btn"
                  onClick={() => setEmbedActive(true)}
                  aria-label={`Play ${appPreset.label} inline`}
                >
                  <span className="media-play-inner">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="7,5 19,12 7,19" />
                    </svg>
                  </span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="media-info">
          <div className="media-title-row">
            <span className="media-title">{effectiveTitle}</span>
          </div>
          <span className="media-sub">{effectiveSub}</span>
          {!isComingSoon ? (
            <div className="media-actions-row">
              <button className="media-launch-link" onClick={() => setEmbedActive((v) => !v)}>
                {embedActive ? 'Artwork' : 'Play Inline'}
              </button>
              {activeApp === 'spotify' ? (
                <>
                  <button
                    className="media-launch-link"
                    onClick={() => setShowSpotifySetup((s) => !s)}
                  >
                    {spotifyConnected ? `Linked: ${spotifyAccount?.displayName}` : 'Link Spotify Account'}
                  </button>
                  {spotifyConnected && queueItem && 'uri' in queueItem && queueItem.uri && (
                    <button
                      className="media-launch-link"
                      onClick={() => void handlePlayOnSpotifyDevice(queueItem.uri)}
                    >
                      Play on Device
                    </button>
                  )}
                </>
              ) : (
                <a
                  className="media-launch-link"
                  href={appPreset.launchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Browse YT Music
                </a>
              )}
            </div>
          ) : (
            <div className="media-actions-row">
              <button className="media-launch-link" onClick={() => handleSelectTile('ytmusic')}>
                Switch to YT Music
              </button>
              <button className="media-launch-link" onClick={() => handleSelectTile('spotify')}>
                Switch to Spotify
              </button>
            </div>
          )}
          {spotifyStatus && (
            <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>{spotifyStatus}</span>
          )}
        </div>
      </div>

      {!isComingSoon && (
        <>
          <form className="media-url-form" onSubmit={handleUrlSubmit}>
            <input
              className="media-url-input"
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (urlError) setUrlError('');
              }}
              placeholder="Paste YT Music or Spotify link (saved to cloud)..."
              aria-label="Custom YT Music or Spotify URL"
            />
            <button type="submit" className="mini-pill-btn">
              Save
            </button>
          </form>
          {urlError && <span style={{ fontSize: 11, color: 'var(--accent-rose)' }}>{urlError}</span>}

          <div className="media-queue">
            {combinedQueue.slice(0, 3).map((item, idx) => (
              <button
                key={`${item.title}-${idx}`}
                className="queue-item"
                onClick={() => {
                  setSelectedQueueIdx(idx);
                  onUpdateMediaConfig((prev) => ({
                    ...prev,
                    customMusicEmbeds: {
                      ...prev.customMusicEmbeds,
                      [activeApp]: { url: item.embedUrl, label: item.title },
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
        </>
      )}
    </div>
  );
}
