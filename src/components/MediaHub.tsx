import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MEDIA_PRESETS } from '../data/program';
import type { MediaConfigState, SavedMediaPlaylist, SpotifyAccountState } from '../lib/cloudSync';
import {
  clearSpotifySessionSecrets,
  disconnectSpotifySession,
  fetchSpotifyBackendStatus,
  fetchSpotifyUserAndPlaylists,
  getCurrentlyPlayingTrack,
  getLoopbackOriginUrl,
  getSpotifyDevices,
  getSpotifyRedirectUri,
  hasSpotifySession,
  hasSpotifyStreamingScope,
  isUsingDisallowedLocalhost,
  PLAYLIST_CACHE_TTL_MS,
  sendSpotifyPlaybackCommand,
  SpotifyApiError,
  startSpotifyPKCELogin,
  type SpotifyBackendStatus,
  type SpotifyDevice,
} from '../lib/spotifyAuth';
import {
  getActiveSdkDeviceId,
  getActiveSdkPlayer,
  initializeSpotifyWebPlayer,
  loadSpotifyEmbedIframeApi,
  teardownSpotifyWebPlayer,
  type SpotifyEmbedController,
  type SpotifySdkTrackState,
} from '../lib/spotifyPlayer';
import { parseCustomMediaUrl } from '../lib/workoutEngine';
import type { MediaAppKey } from '../types/gym';

interface MediaHubProps {
  householdId: string;
  activeApp: MediaAppKey;
  onSelectApp: (app: MediaAppKey) => void;
  mediaConfig: MediaConfigState;
  onUpdateMediaConfig: (updater: (prev: MediaConfigState) => MediaConfigState) => void;
  spotifyBackendStatus: SpotifyBackendStatus | null;
  onSpotifyBackendStatusChange: (next: SpotifyBackendStatus | null) => void;
  onSpotifyPlayingChange: (playing: boolean) => void;
  minimized: boolean;
  onSetMinimized: (minimized: boolean) => void;
}

export function MediaHub({
  householdId,
  mediaConfig,
  onUpdateMediaConfig,
  spotifyBackendStatus,
  onSpotifyBackendStatusChange,
  onSpotifyPlayingChange,
  minimized,
  onSetMinimized,
}: MediaHubProps) {
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const [showSpotifySetup, setShowSpotifySetup] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState('');
  const [spotifyStatus, setSpotifyStatus] = useState<string | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const [remotePlaying, setRemotePlaying] = useState(false);
  const [volumePct, setVolumePct] = useState(85);

  const [sdkDeviceId, setSdkDeviceId] = useState<string | null>(() => getActiveSdkDeviceId());
  const [sdkTrack, setSdkTrack] = useState<SpotifySdkTrackState>({
    isPlaying: false,
    trackTitle: '',
    artistName: '',
    albumArtUrl: null,
    hasTrackLoaded: false,
  });
  const [embedPlaying, setEmbedPlaying] = useState(false);

  const embedHostRef = useRef<HTMLDivElement>(null);
  const embedControllerRef = useRef<SpotifyEmbedController | null>(null);
  const latestUriRef = useRef<string>('');

  const appPreset = MEDIA_PRESETS.spotify;
  const spotifyAccount: SpotifyAccountState | undefined = mediaConfig.spotify;
  const backendClientSaved = Boolean(spotifyBackendStatus?.hasClientId);
  const sessionLinked = Boolean(hasSpotifySession() || spotifyBackendStatus?.linked);
  const hasStreaming = Boolean(
    hasSpotifyStreamingScope(spotifyAccount) || spotifyBackendStatus?.hasStreamingScope,
  );
  const premiumWebReady = Boolean(sessionLinked && hasStreaming);
  const onDisallowedLocalhost = isUsingDisallowedLocalhost();
  const redirectUri = getSpotifyRedirectUri();

  const savedForSpotify = (mediaConfig.savedLibrary ?? []).filter(
    (item) => item.app === 'spotify',
  );
  const spotifyUserPlaylists =
    sessionLinked && spotifyAccount?.displayName ? spotifyAccount?.playlists ?? [] : [];

  const combinedQueue: Array<
    SavedMediaPlaylist | { title: string; sub: string; embedUrl: string; thumb: string; uri?: string }
  > = [...spotifyUserPlaylists, ...savedForSpotify, ...appPreset.queue];

  const queueItem = combinedQueue[selectedQueueIdx] ?? combinedQueue[0];
  const customOverride = mediaConfig.customMusicEmbeds?.spotify;

  const effectiveEmbedUrl = customOverride?.url || queueItem?.embedUrl || appPreset.embedUrl;
  const effectiveUri =
    (queueItem && 'uri' in queueItem ? queueItem.uri : undefined) ||
    parseCustomMediaUrl(effectiveEmbedUrl.replace('/embed/', '/')).uri ||
    'spotify:playlist:37i9dQZF1DX76Wlfdnj7AP';
  const effectiveTitle = customOverride?.label || queueItem?.title || appPreset.title;
  latestUriRef.current = effectiveUri;

  // Initialize Spotify Web Playback SDK when authenticated with `streaming` scope
  useEffect(() => {
    if (!premiumWebReady) {
      teardownSpotifyWebPlayer();
      setSdkDeviceId(null);
      return;
    }

    let cancelled = false;
    void initializeSpotifyWebPlayer({
      householdId,
      onReady: (devId) => {
        if (cancelled) return;
        setSdkDeviceId(devId);
        setSelectedDeviceId((prev) => prev || devId);
        setSpotifyStatus('Spotify Premium Audio ready on MyGym TV.');
      },
      onStateChanged: (st) => {
        if (cancelled) return;
        setSdkTrack(st);
        setRemotePlaying(st.isPlaying);
        setNowPlaying(`${st.trackTitle} · ${st.artistName}`);
      },
      onError: (kind, msg) => {
        if (cancelled) return;
        setSpotifyStatus(msg);
        if (kind === 'auth') {
          setShowSpotifySetup(true);
        }
      },
    }).catch((err) => {
      if (!cancelled) {
        setSpotifyStatus(err instanceof Error ? err.message : 'Spotify audio init failed.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [householdId, premiumWebReady]);

  // Mount interactive Spotify Embed IFrame API controller cleanly inside an unmanaged child
  useEffect(() => {
    if (premiumWebReady) {
      embedControllerRef.current?.destroy();
      embedControllerRef.current = null;
      if (embedHostRef.current) embedHostRef.current.replaceChildren();
      return;
    }
    const hostEl = embedHostRef.current;
    if (!hostEl) return;

    // If controller is already mounted, just load the new URI without recreating DOM
    if (embedControllerRef.current) {
      embedControllerRef.current.loadUri(effectiveUri);
      return;
    }

    let mounted = true;
    void loadSpotifyEmbedIframeApi().then((IFrameAPI) => {
      if (!mounted || !embedHostRef.current) return;
      const unmanagedTarget = document.createElement('div');
      embedHostRef.current.replaceChildren(unmanagedTarget);
      IFrameAPI.createController(
        unmanagedTarget,
        { uri: latestUriRef.current, width: '100%', height: 152 },
        (controller) => {
          if (!mounted) {
            controller.destroy();
            return;
          }
          controller.addListener?.('playback_update', (evt) => {
            if (!mounted) return;
            const paused = evt?.data?.isPaused;
            if (typeof paused === 'boolean') {
              setEmbedPlaying(!paused);
            }
          });
          embedControllerRef.current = controller;
        },
      );
    });

    return () => {
      mounted = false;
      if (embedControllerRef.current) {
        embedControllerRef.current.destroy();
        embedControllerRef.current = null;
      }
      if (embedHostRef.current) {
        embedHostRef.current.replaceChildren();
      }
    };
  }, [premiumWebReady]);

  // Switch guest embed URI without tearing down the controller
  useEffect(() => {
    if (!premiumWebReady && embedControllerRef.current) {
      embedControllerRef.current.loadUri(effectiveUri);
    }
  }, [effectiveUri, premiumWebReady]);

  const handleSpotifyError = (err: unknown) => {
    if (err instanceof SpotifyApiError) {
      if (err.code === 'quota_exceeded') {
        onUpdateMediaConfig((prev) => ({
          ...prev,
          spotify: prev.spotify ? { ...prev.spotify, quotaExceeded: true } : undefined,
        }));
      } else if (err.code === 'reauth_required') {
        clearSpotifySessionSecrets();
        onUpdateMediaConfig((prev) => ({
          ...prev,
          spotify: undefined,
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
    if (!parsed.app || !parsed.embedUrl || !parsed.uri) {
      setUrlError('Paste a valid open.spotify.com playlist, album, or track link');
      return;
    }
    const newEntry: SavedMediaPlaylist = {
      id: `spotify-${Date.now()}`,
      app: 'spotify',
      title: parsed.label,
      sub: 'Spotify · Saved in Cloud',
      embedUrl: parsed.embedUrl,
      uri: parsed.uri,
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
    setUrlInput('');
    setUrlError('');
    if (premiumWebReady) {
      void startPlaybackWithUri(parsed.uri);
    } else if (embedControllerRef.current) {
      embedControllerRef.current.loadUri(parsed.uri);
      embedControllerRef.current.play();
      setEmbedPlaying(true);
    }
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
    setClientIdDraft('');
    try {
      await startSpotifyPKCELogin(cid || undefined, householdId);
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const handleDisconnectSpotify = async (clearClientId = false) => {
    const nextStatus = await disconnectSpotifySession(householdId, clearClientId);
    onSpotifyBackendStatusChange(nextStatus);
    teardownSpotifyWebPlayer();
    setSdkDeviceId(null);
    setRemotePlaying(false);
    setEmbedPlaying(false);
    setSdkTrack({
      isPlaying: false,
      trackTitle: '',
      artistName: '',
      albumArtUrl: null,
      hasTrackLoaded: false,
    });
    onUpdateMediaConfig((prev) => ({
      ...prev,
      spotify: undefined,
    }));
    setDevices([]);
    setNowPlaying(null);
    setSpotifyStatus(
      clearClientId
        ? 'Signed out and removed saved Spotify App ID.'
        : 'Spotify signed out (App Client ID kept saved in backend for quick TV sign-in).',
    );
  };

  const handleSyncSpotifyPlaylists = async () => {
    if (!spotifyAccount || !sessionLinked) return;
    if (
      spotifyAccount.playlistsCachedAt &&
      Date.now() - spotifyAccount.playlistsCachedAt < PLAYLIST_CACHE_TTL_MS
    ) {
      setSpotifyStatus('Playlists up to date (cached).');
      return;
    }
    try {
      const info = await fetchSpotifyUserAndPlaylists(spotifyAccount, householdId);
      onUpdateMediaConfig((prev) => ({ ...prev, spotify: info.updatedAccount }));
      const nextStatus = await fetchSpotifyBackendStatus(householdId);
      onSpotifyBackendStatusChange(nextStatus);
      setSpotifyStatus(`Synced ${info.playlists.length} playlists for ${info.displayName}.`);
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const handleLoadDevicesAndTrack = async () => {
    if (!spotifyAccount || !sessionLinked) return;
    try {
      const devCall = await getSpotifyDevices(spotifyAccount, householdId);
      setDevices(devCall.devices);
      const preferred =
        devCall.devices.find((d) => d.id === sdkDeviceId) ??
        devCall.devices.find((d) => d.is_active) ??
        devCall.devices[0];
      if (preferred?.id) setSelectedDeviceId(preferred.id);

      const curCall = await getCurrentlyPlayingTrack(devCall.updatedAccount, householdId);
      onUpdateMediaConfig((prev) => ({ ...prev, spotify: curCall.updatedAccount }));
      setRemotePlaying(curCall.isPlaying);
      if (curCall.trackLabel) setNowPlaying(curCall.trackLabel);
      setSpotifyStatus(
        devCall.devices.length > 0
          ? `Found ${devCall.devices.length} Spotify device(s).`
          : 'MyGym TV audio player is warming up — tap Play to start.',
      );
    } catch (err) {
      handleSpotifyError(err);
    }
  };

  const startPlaybackWithUri = async (contextUri?: string) => {
    const player = getActiveSdkPlayer();
    if (player) {
      await player.activateElement();
    }
    const targetDevice = selectedDeviceId || sdkDeviceId || undefined;
    if (!spotifyAccount || !sessionLinked) return;
    try {
      const res = await sendSpotifyPlaybackCommand(spotifyAccount, 'play', {
        contextUri: contextUri || effectiveUri,
        deviceId: targetDevice,
        householdId,
      });
      setRemotePlaying(true);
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
      const uri =
        ('uri' in item && item.uri) ||
        parseCustomMediaUrl(item.embedUrl.replace('/embed/', '/')).uri ||
        effectiveUri;
      if (premiumWebReady) {
        void startPlaybackWithUri(uri);
      } else if (embedControllerRef.current) {
        embedControllerRef.current.loadUri(uri);
        embedControllerRef.current.play();
        setEmbedPlaying(true);
      }
    }
  };

  const handleDockPlayPause = () => {
    const player = getActiveSdkPlayer();
    if (premiumWebReady && player) {
      void player.activateElement().then(async () => {
        if (sdkTrack.hasTrackLoaded) {
          await player.togglePlay();
        } else {
          await startPlaybackWithUri(effectiveUri);
        }
      });
      return;
    }
    if (embedControllerRef.current) {
      embedControllerRef.current.togglePlay();
      setEmbedPlaying((p) => !p);
    }
  };

  const handleDockPrev = () => {
    const player = getActiveSdkPlayer();
    if (premiumWebReady && player && sdkTrack.hasTrackLoaded) {
      void player.previousTrack();
      return;
    }
    if (sessionLinked && spotifyAccount) {
      void sendSpotifyPlaybackCommand(spotifyAccount, 'previous', {
        deviceId: selectedDeviceId || sdkDeviceId || undefined,
        householdId,
      }).catch(handleSpotifyError);
      return;
    }
    selectQueueIndex(selectedQueueIdx - 1);
  };

  const handleDockNext = () => {
    const player = getActiveSdkPlayer();
    if (premiumWebReady && player && sdkTrack.hasTrackLoaded) {
      void player.nextTrack();
      return;
    }
    if (sessionLinked && spotifyAccount) {
      void sendSpotifyPlaybackCommand(spotifyAccount, 'next', {
        deviceId: selectedDeviceId || sdkDeviceId || undefined,
        householdId,
      }).catch(handleSpotifyError);
      return;
    }
    selectQueueIndex(selectedQueueIdx + 1);
  };

  const handleVolumeChange = (nextPct: number) => {
    setVolumePct(nextPct);
    const player = getActiveSdkPlayer();
    if (player) {
      void player.setVolume(nextPct / 100);
    }
  };

  const activeIsPlaying = premiumWebReady
    ? sdkTrack.hasTrackLoaded
      ? sdkTrack.isPlaying
      : remotePlaying
    : embedPlaying;

  useEffect(() => {
    onSpotifyPlayingChange(activeIsPlaying);
  }, [activeIsPlaying, onSpotifyPlayingChange]);
  const dockTitle =
    (sdkTrack.hasTrackLoaded && sdkTrack.trackTitle) || nowPlaying || effectiveTitle;
  const dockSub =
    (sdkTrack.hasTrackLoaded && sdkTrack.artistName) ||
    (premiumWebReady
      ? 'Spotify Premium · MyGym TV'
      : sessionLinked
        ? 'Needs streaming re-auth'
        : 'Preview · Link Spotify for full songs');

  return (
    <aside
      className={`music-float-shell ${minimized ? 'minimized' : 'expanded'}`}
      aria-label="Floating Music Player"
    >
      <div className={minimized ? 'music-drawer is-hidden' : 'music-drawer'}>
        <div className="panel-header">
          <span className="spotify-brand-chip">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" fill="#1db954" />
              <path d="M7.5 9.8C10.5 8.8 14 9 16.5 10.4" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M8.3 12.6C10.7 11.9 13.6 12.1 15.6 13.2" stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M9.2 15.2C11 14.7 13.1 14.8 14.7 15.7" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <span className="panel-title">Spotify Audio</span>
          </span>

          <div className="music-drawer-head-actions">
            <button
              type="button"
              className="nav-step-btn"
              onClick={() => setShowSpotifySetup((s) => !s)}
            >
              {sessionLinked && spotifyAccount?.displayName
                ? spotifyAccount.displayName
                : 'Link Spotify'}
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

        {/* Upgrade Banner if user logged in previously without `streaming` permission */}
        {sessionLinked && !hasStreaming && (
          <div className="spotify-connect-box">
            <span className="partner-sub">
              Re-authorize once to grant <strong>streaming</strong> permission for full Spotify Premium audio on this TV.
            </span>
            <button
              type="button"
              className="nav-step-btn active-pill"
              onClick={() => void startSpotifyPKCELogin(undefined, householdId)}
            >
              Enable Full Spotify Premium Audio
            </button>
          </div>
        )}

        {showSpotifySetup && (
          <form className="spotify-connect-box" onSubmit={handleConnectSpotify}>
            <span className="partner-sub">
              <strong>Spotify Cloud Sync:</strong>{' '}
              {backendClientSaved
                ? 'App Client ID & Spotify session are persisted in backend so TV browsers stay logged in automatically.'
                : 'Enter your Spotify App Client ID once; tokens stay private in backend Durable Object SQLite (never exposed on TV UI). Add this Redirect URI in '}
              {!backendClientSaved && (
                <>
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--btn-blue)' }}
                  >
                    Spotify Dashboard
                  </a>
                  :
                </>
              )}
            </span>
            {backendClientSaved && (
              <span className="spotify-tier-badge">Client ID Saved in Cloud ✓</span>
            )}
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
                type="password"
                autoComplete="off"
                value={clientIdDraft}
                onChange={(e) => setClientIdDraft(e.target.value)}
                placeholder={
                  backendClientSaved
                    ? 'Client ID saved (enter only to change)'
                    : 'Enter Spotify Client ID (saved privately)'
                }
                aria-label="Spotify Client ID"
              />
              <button type="submit" className="nav-step-btn active-pill">
                {sessionLinked ? 'Re-Auth' : backendClientSaved ? 'Sign In' : 'Save & Sign In'}
              </button>
            </div>

            {(sessionLinked || backendClientSaved) && (
              <div className="media-actions-row">
                {sessionLinked && (
                  <>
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
                      onClick={() => void handleDisconnectSpotify(false)}
                    >
                      Sign Out
                    </button>
                  </>
                )}
                {backendClientSaved && (
                  <button
                    type="button"
                    className="nav-step-btn"
                    onClick={() => void handleDisconnectSpotify(true)}
                  >
                    Reset App ID
                  </button>
                )}
              </div>
            )}
          </form>
        )}

        {/* Premium Live Web Playback SDK Card OR Guest Embed Controller */}
        {premiumWebReady ? (
          <div className="spotify-premium-card">
            <img
              className="spotify-art"
              src={sdkTrack.albumArtUrl || queueItem?.thumb || '/images/juice-2.jpg'}
              alt={dockTitle}
            />
            <div className="spotify-premium-meta">
              <span className="spotify-tier-badge">
                {sdkDeviceId ? 'Premium · Live TV Audio' : 'Connecting TV Player...'}
              </span>
              <strong className="spotify-track-headline">{dockTitle}</strong>
              <span className="partner-sub">{dockSub}</span>
              <div className="spotify-vol-row">
                <span className="partner-sub">Vol {volumePct}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={volumePct}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Spotify playback volume"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="media-thumb-wrap" ref={embedHostRef} />
        )}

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
            Load
          </button>
        </form>
        {urlError && <span className="music-error-line">{urlError}</span>}

        <div className="media-queue-compact">
          {combinedQueue.slice(0, 4).map((item, idx) => (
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
              <span className="track-title">{dockTitle}</span>
              <span className="track-artist">{dockSub}</span>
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
            aria-label={activeIsPlaying ? 'Pause music' : 'Play music'}
            title={activeIsPlaying ? 'Pause' : 'Play'}
          >
            {activeIsPlaying ? (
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
