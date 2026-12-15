import { useState, type FormEvent } from 'react';
import { MEDIA_PRESETS } from '../data/program';
import { parseCustomMediaUrl } from '../lib/workoutEngine';
import type { MediaAppKey } from '../types/gym';

interface MediaHubProps {
  activeApp: MediaAppKey;
  onSelectApp: (app: MediaAppKey) => void;
  customMusicEmbeds: Partial<Record<'ytmusic' | 'spotify', { url: string; label: string }>>;
  onSaveCustomMusic: (app: 'ytmusic' | 'spotify', url: string, label: string) => void;
}

export function MediaHub({
  activeApp,
  onSelectApp,
  customMusicEmbeds,
  onSaveCustomMusic,
}: MediaHubProps) {
  const [embedActive, setEmbedActive] = useState(true);
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');

  const appPreset = MEDIA_PRESETS[activeApp];
  const isComingSoon = appPreset.comingSoon;
  const queueItem = appPreset.queue[selectedQueueIdx] ?? appPreset.queue[0];

  const customOverride =
    activeApp === 'ytmusic' || activeApp === 'spotify'
      ? customMusicEmbeds[activeApp]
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
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMediaUrl(urlInput);
    if (!parsed.app || !parsed.embedUrl) {
      setUrlError('Paste a valid YouTube Music or Spotify link');
      return;
    }
    onSaveCustomMusic(parsed.app, parsed.embedUrl, parsed.label);
    onSelectApp(parsed.app);
    setEmbedActive(true);
    setUrlInput('');
    setUrlError('');
  };

  return (
    <div className="media-hub">
      <div className="panel-header">
        <span className="panel-title">Music &amp; Entertainment</span>
        <span className="panel-meta">
          {isComingSoon ? `${appPreset.label} · Coming Soon` : `${appPreset.label} Inline`}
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
                {embedActive ? 'Show Artwork' : 'Play Inline'}
              </button>
              <a
                className="media-launch-link"
                href={appPreset.launchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Connect / Sign in ({appPreset.label})
              </a>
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
              placeholder="Paste YT Music or Spotify playlist link..."
              aria-label="Custom YT Music or Spotify URL"
            />
            <button type="submit" className="mini-pill-btn">
              Play
            </button>
          </form>
          {urlError && <span style={{ fontSize: 11, color: 'var(--accent-rose)' }}>{urlError}</span>}

          <div className="media-queue">
            {appPreset.queue.map((item, idx) => (
              <button
                key={item.title}
                className="queue-item"
                onClick={() => {
                  setSelectedQueueIdx(idx);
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
