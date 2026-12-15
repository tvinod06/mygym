import { useState, type FormEvent } from 'react';
import { MEDIA_PRESETS } from '../data/program';
import { parseCustomMediaUrl } from '../lib/workoutEngine';
import type { MediaAppKey } from '../types/gym';

interface MediaHubProps {
  activeApp: MediaAppKey;
  onSelectApp: (app: MediaAppKey) => void;
  customYouTubeEmbed: { url: string; label: string } | null;
  onSaveCustomYouTube: (url: string, label: string) => void;
}

export function MediaHub({
  activeApp,
  onSelectApp,
  customYouTubeEmbed,
  onSaveCustomYouTube,
}: MediaHubProps) {
  const [embedActive, setEmbedActive] = useState(false);
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');

  const appPreset = MEDIA_PRESETS[activeApp];
  const isComingSoon = appPreset.comingSoon;
  const queueItem = appPreset.queue[selectedQueueIdx] ?? appPreset.queue[0];

  const effectiveEmbedUrl =
    activeApp === 'youtube'
      ? customYouTubeEmbed?.url || queueItem?.embedUrl || appPreset.embedUrl
      : '';
  const effectiveTitle =
    activeApp === 'youtube'
      ? customYouTubeEmbed?.label || queueItem?.title || appPreset.title
      : appPreset.title;
  const effectiveSub = queueItem?.sub || appPreset.sub;
  const effectiveThumb = queueItem?.thumb || appPreset.thumb;

  const handleSelectTile = (app: MediaAppKey) => {
    onSelectApp(app);
    setSelectedQueueIdx(0);
    setEmbedActive(false);
    setUrlError('');
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMediaUrl(urlInput);
    if (!parsed.app || !parsed.embedUrl) {
      setUrlError('Paste a valid YouTube or youtu.be link');
      return;
    }
    onSaveCustomYouTube(parsed.embedUrl, parsed.label);
    onSelectApp('youtube');
    setEmbedActive(true);
    setUrlInput('');
    setUrlError('');
  };

  return (
    <div className="media-hub">
      <div className="panel-header">
        <span className="panel-title">Media &amp; Entertainment</span>
        <span className="panel-meta">
          {isComingSoon ? `${appPreset.label} · Coming Soon` : 'YouTube Ready'}
        </span>
      </div>

      <div className="app-tiles" role="group" aria-label="Streaming Apps">
        <button
          className={`app-tile ${activeApp === 'youtube' ? 'active' : ''}`}
          onClick={() => handleSelectTile('youtube')}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <rect x="2" y="5" width="20" height="14" rx="4" fill="#d93250" />
            <polygon points="10,9 16,12 10,15" fill="#ffffff" />
          </svg>
          <span>YouTube</span>
        </button>

        <button
          className={`app-tile coming-soon ${activeApp === 'ytmusic' ? 'active' : ''}`}
          onClick={() => handleSelectTile('ytmusic')}
        >
          <span className="soon-badge">Soon</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" fill="#d93250" />
            <circle cx="12" cy="12" r="5" stroke="#ffffff" strokeWidth="1.4" />
            <polygon points="10.5,9.5 15,12 10.5,14.5" fill="#ffffff" />
          </svg>
          <span>YT Music</span>
        </button>

        <button
          className={`app-tile coming-soon ${activeApp === 'spotify' ? 'active' : ''}`}
          onClick={() => handleSelectTile('spotify')}
        >
          <span className="soon-badge">Soon</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" fill="#d63039" />
            <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span>Spotify</span>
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
                    Use YouTube tab for music &amp; videos now
                  </span>
                </div>
              ) : (
                <button
                  className="media-play-btn"
                  onClick={() => setEmbedActive(true)}
                  aria-label="Play YouTube inline"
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
                {embedActive ? 'Show Preview' : 'Play Inline'}
              </button>
              <a
                className="media-launch-link"
                href={appPreset.launchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open YouTube
              </a>
            </div>
          ) : (
            <div className="media-actions-row">
              <button className="media-launch-link" onClick={() => handleSelectTile('youtube')}>
                Switch to YouTube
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
              placeholder="Paste any YouTube video or playlist link..."
              aria-label="Custom YouTube URL"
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
