import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  Activity,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Headphones,
  ListVideo,
  Maximize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings2,
  SlidersHorizontal,
  Subtitles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ChannelLogo } from './ChannelLogo';
import {
  isExoPlayerAvailable,
  nativeExoPlayer,
  type ExoErrorEvent,
  type ExoPipEvent,
  type ExoPlayingEvent,
  type ExoRemoteKeyEvent,
  type ExoStateEvent,
  type ExoStatsEvent,
  type ExoSystemActionEvent,
  type ExoTracksEvent,
  type ExoVideoSizeEvent,
} from '../services/nativeExoPlayer';
import type {
  ActivePlayback,
  StreamTelemetry,
  StreamTrackItem,
  TvhChannel,
  TvhEpgEvent,
  TvhServerProfile,
} from '../types/tvh';

export type PlayerMode = 'fullscreen' | 'audio';

interface ModernPlayerProps {
  profile: TvhServerProfile | null;
  playback: ActivePlayback;
  playerMode: PlayerMode;
  allowBackgroundAudio: boolean;
  channels: TvhChannel[];
  nowPlayingMap: Map<string, TvhEpgEvent>;
  isTvMode?: boolean;
  onHudVisibilityChange?: (open: boolean) => void;
  onSetMode: (mode: PlayerMode) => void;
  onToggleBackgroundAudio: () => void;
  onClose: () => void;
  onSelectChannel: (channel: TvhChannel, overrideProfile?: string) => void;
  onSwitchProfile: (profileName: string) => void;
}

type AspectMode = 'contain' | 'cover' | 'fill';
type PlayerTab = 'none' | 'tracks' | 'settings' | 'channels' | 'sleep';

const TVH_STREAM_PROFILES = [
  { id: 'matroska', label: 'Matroska (MKV · Predeterminado)' },
  { id: 'webtv-h264-aac-matroska', label: 'WebTV H.264 + AAC (Matroska)' },
  { id: 'webtv-h264-aac-mpegts', label: 'WebTV H.264 + AAC (MPEG-TS)' },
  { id: 'pass', label: 'Directo (pass)' },
  { id: 'htsp', label: 'HTSP' },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ModernPlayer: React.FC<ModernPlayerProps> = ({
  profile,
  playback,
  playerMode,
  allowBackgroundAudio,
  channels,
  nowPlayingMap,
  isTvMode = false,
  onHudVisibilityChange,
  onSetMode,
  onToggleBackgroundAudio,
  onClose,
  onSelectChannel,
  onSwitchProfile,
}) => {
  const useNativeExo = isExoPlayerAvailable();

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const zapBannerTimerRef = useRef<number | null>(null);
  const digitTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectMode>('contain');
  const [showHud, setShowHud] = useState(false);
  const [isInSystemPip, setIsInSystemPip] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [activePopover, setActivePopover] = useState<PlayerTab>('none');
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);
  const [zapBanner, setZapBanner] = useState<{
    number?: number;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [digitBuffer, setDigitBuffer] = useState('');
  const [orientationMode, setOrientationMode] = useState<'landscape' | 'portrait'>('landscape');
  const [brightness, setBrightness] = useState<number | null>(null);
  const [showMobileBrightness, setShowMobileBrightness] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const triedAutoFallbackRef = useRef(false);
  const [retryState, setRetryState] = useState<{
    urlOverride?: string;
    rawUrlOverride?: string;
    forceCompatible: boolean;
    attempt: number;
  }>({ forceCompatible: false, attempt: 0 });

  const activeStreamUrl = retryState.urlOverride ?? playback.streamUrl;
  const activeRawStreamUrl = retryState.rawUrlOverride ?? playback.rawStreamUrl;

  const [telemetry, setTelemetry] = useState<StreamTelemetry>({
    engine: useNativeExo ? 'exoplayer' : 'idle',
    width: 0,
    height: 0,
    bitrateKbps: 0,
    bufferSeconds: 0,
    droppedFrames: 0,
    audioTracks: [],
    subtitleTracks: [],
    qualityLevels: [],
  });

  const currentChannelIndex = useMemo(() => {
    if (!playback.channelUuid) return -1;
    return channels.findIndex((c) => c.uuid === playback.channelUuid);
  }, [channels, playback.channelUuid]);

  const currentChannelObj = useMemo<TvhChannel>(() => {
    const found = playback.channelUuid
      ? channels.find((c) => c.uuid === playback.channelUuid)
      : undefined;
    if (found) return found;
    return {
      uuid: playback.channelUuid || playback.id,
      name: playback.title,
      number: playback.channelNumber ?? 0,
      icon: playback.iconUrl,
    };
  }, [channels, playback]);

  const currentEvent = playback.channelUuid
    ? nowPlayingMap.get(playback.channelUuid)
    : undefined;

  const scheduleHudHide = useCallback(() => {
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    setShowHud(true);
    if (activePopover === 'none') {
      hudTimerRef.current = window.setTimeout(
        () => {
          setShowHud(false);
        },
        isTvMode ? 5500 : 3200
      );
    }
  }, [activePopover, isTvMode]);

  const showZapBannerForChannel = useCallback(
    (ch: TvhChannel) => {
      if (zapBannerTimerRef.current) window.clearTimeout(zapBannerTimerRef.current);
      const ev = nowPlayingMap.get(ch.uuid);
      setZapBanner({
        number: ch.number,
        title: ch.name,
        subtitle: ev?.title || ch.groupTitle || 'Emisión en directo',
      });
      zapBannerTimerRef.current = window.setTimeout(() => {
        setZapBanner(null);
      }, 2400);
    },
    [nowPlayingMap]
  );

  // Notify parent when player HUD, popover, or error modal is open so TV D-Pad switches between zapping and UI navigation
  useEffect(() => {
    const uiOpen =
      playerMode === 'fullscreen' &&
      (showHud || activePopover !== 'none' || Boolean(errorMsg));
    onHudVisibilityChange?.(uiOpen);
  }, [playerMode, showHud, activePopover, errorMsg, onHudVisibilityChange]);

  // Move focus onto Play/Pause button when HUD appears in TV mode
  useEffect(() => {
    if (!isTvMode || playerMode !== 'fullscreen' || !showHud || activePopover !== 'none' || errorMsg) {
      return;
    }
    const timer = window.setTimeout(() => {
      playBtnRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isTvMode, playerMode, showHud, activePopover, errorMsg]);

  // Keep controls hidden initially on channel open per user preference (tap screen to reveal)
  useEffect(() => {
    setShowHud(false);
    setActivePopover('none');
    triedAutoFallbackRef.current = false;
    setRetryState({ forceCompatible: false, attempt: 0 });
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (zapBannerTimerRef.current) window.clearTimeout(zapBannerTimerRef.current);
      if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
    };
  }, [playback.id, playback.streamUrl]);

  // Sync native ExoPlayer fullscreen, orientation, brightness, audio-only mode & PiP
  useEffect(() => {
    if (!useNativeExo) return;
    const isAudioMode = playerMode === 'audio';
    nativeExoPlayer
      .setFullscreen(!isAudioMode && !isInSystemPip, orientationMode)
      .catch(() => {});
    nativeExoPlayer.setAudioOnlyMode(isAudioMode, allowBackgroundAudio).catch(() => {});
    nativeExoPlayer.setPipAllowed(!isAudioMode).catch(() => {});
    nativeExoPlayer
      .setScreenBrightness(!isAudioMode && !isInSystemPip && brightness !== null ? brightness : -1)
      .catch(() => {});
  }, [useNativeExo, playerMode, allowBackgroundAudio, isInSystemPip, orientationMode, brightness]);

  // Keep screen awake on web browsers via Screen Wake Lock API during fullscreen video playback
  useEffect(() => {
    if (useNativeExo || typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    const shouldLock = playerMode === 'fullscreen' && isPlaying;

    const releaseLock = () => {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };

    const requestLock = async () => {
      if (!shouldLock || !nav.wakeLock || document.visibilityState !== 'visible') return;
      try {
        releaseLock();
        wakeLockRef.current = await nav.wakeLock.request('screen');
      } catch {
        // WakeLock may be blocked by browser policy or battery saver
      }
    };

    if (shouldLock) {
      requestLock();
    } else {
      releaseLock();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && shouldLock) {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      releaseLock();
    };
  }, [useNativeExo, playerMode, isPlaying]);

  useEffect(() => {
    if (!useNativeExo) return;
    const subtitle = currentEvent?.title || playback.subtitle || 'Emisión en directo';
    nativeExoPlayer.setChannelMeta(playback.title, subtitle).catch(() => {});
  }, [useNativeExo, playback.title, playback.subtitle, currentEvent?.title]);

  // Sync native ExoPlayer PlayerView bounds with the fullscreen stage
  const syncNativeBounds = useCallback(() => {
    if (!useNativeExo || playerMode !== 'fullscreen' || isInSystemPip) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const visible = rect.width > 1 && rect.height > 1;
    nativeExoPlayer
      .setBounds({
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        visible,
      })
      .catch(() => {});
  }, [useNativeExo, playerMode, isInSystemPip]);

  useEffect(() => {
    if (!useNativeExo || playerMode !== 'fullscreen') return;
    const el = stageRef.current;
    if (!el) return;

    syncNativeBounds();
    const raf = window.requestAnimationFrame(syncNativeBounds);
    const settleTimer = window.setTimeout(syncNativeBounds, 120);

    const observer = new ResizeObserver(syncNativeBounds);
    observer.observe(el);

    window.addEventListener('resize', syncNativeBounds);
    window.addEventListener('orientationchange', syncNativeBounds);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      observer.disconnect();
      window.removeEventListener('resize', syncNativeBounds);
      window.removeEventListener('orientationchange', syncNativeBounds);
    };
  }, [useNativeExo, playerMode, playback.streamUrl, syncNativeBounds]);

  // Stop native ExoPlayer on unmount
  useEffect(() => {
    if (!useNativeExo) return;
    return () => {
      nativeExoPlayer.setFullscreen(false).catch(() => {});
      nativeExoPlayer.stop().catch(() => {});
    };
  }, [useNativeExo]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepMinutes === null) {
      setSleepRemaining(null);
      return;
    }
    setSleepRemaining(sleepMinutes * 60);
    const interval = window.setInterval(() => {
      setSleepRemaining((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(interval);
          if (useNativeExo) {
            nativeExoPlayer.stop().catch(() => {});
          } else {
            videoRef.current?.pause();
          }
          setSleepMinutes(null);
          onClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [sleepMinutes, onClose, useNativeExo]);

  // Native Android Media3 ExoPlayer engine
  useEffect(() => {
    if (!useNativeExo) return;
    let disposed = false;
    const handles: { remove: () => Promise<void> | void }[] = [];

    setErrorMsg(null);
    setIsBuffering(true);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setTelemetry({
      engine: 'exoplayer',
      width: 0,
      height: 0,
      bitrateKbps: 0,
      bufferSeconds: 0,
      droppedFrames: 0,
      audioTracks: [],
      subtitleTracks: [],
      qualityLevels: [],
    });

    (async () => {
      const h1 = await nativeExoPlayer.addListener<ExoStateEvent>('stateChanged', (data) => {
        if (disposed) return;
        setIsBuffering(data.state === 'buffering');
        setIsPlaying(Boolean(data.isPlaying));
        if (data.durationSec > 0) setDuration(data.durationSec);
      });
      const h2 = await nativeExoPlayer.addListener<ExoPlayingEvent>('playingChanged', (data) => {
        if (disposed) return;
        setIsPlaying(Boolean(data.isPlaying));
        if (data.isPlaying) setIsBuffering(false);
      });
      const h3 = await nativeExoPlayer.addListener<ExoVideoSizeEvent>('videoSize', (data) => {
        if (disposed) return;
        setTelemetry((prev) => ({
          ...prev,
          width: data.width || prev.width,
          height: data.height || prev.height,
        }));
      });
      const h4 = await nativeExoPlayer.addListener<ExoTracksEvent>('tracksChanged', (data) => {
        if (disposed) return;
        setTelemetry((prev) => ({
          ...prev,
          audioTracks: data.audioTracks || [],
          subtitleTracks: data.subtitleTracks || [],
        }));
      });
      const h5 = await nativeExoPlayer.addListener<ExoStatsEvent>('stats', (data) => {
        if (disposed) return;
        if (typeof data.currentTimeSec === 'number') setCurrentTime(data.currentTimeSec);
        if (typeof data.durationSec === 'number' && data.durationSec > 0) {
          setDuration(data.durationSec);
        }
        setTelemetry((prev) => ({
          ...prev,
          engine: 'exoplayer',
          width: data.width || prev.width,
          height: data.height || prev.height,
          bitrateKbps: data.bitrateKbps ?? prev.bitrateKbps,
          bufferSeconds: data.bufferSeconds ?? prev.bufferSeconds,
          droppedFrames: data.droppedFrames ?? prev.droppedFrames,
          videoCodec: data.videoCodec || prev.videoCodec,
          audioCodec: data.audioCodec || prev.audioCodec,
        }));
      });
      const h6 = await nativeExoPlayer.addListener<ExoErrorEvent>('playerError', (data) => {
        if (disposed) return;
        if (
          !triedAutoFallbackRef.current &&
          playback.fallbackStreamUrl &&
          playback.fallbackStreamUrl !== activeStreamUrl
        ) {
          triedAutoFallbackRef.current = true;
          setRetryState((prev) => ({
            urlOverride: playback.fallbackStreamUrl,
            rawUrlOverride: playback.fallbackRawStreamUrl,
            forceCompatible: true,
            attempt: prev.attempt + 1,
          }));
          return;
        }
        setIsBuffering(false);
        setIsPlaying(false);
        setErrorMsg(
          data.message ||
            'ExoPlayer no pudo abrir el stream. Verifica que TVHeadend esté accesible o prueba otro perfil.'
        );
      });
      const h7 = await nativeExoPlayer.addListener<ExoPipEvent>('pipChanged', (data) => {
        if (disposed) return;
        setIsInSystemPip(Boolean(data.inPip));
        if (data.inPip) {
          setShowHud(false);
          setActivePopover('none');
        }
      });
      const h8 = await nativeExoPlayer.addListener<ExoSystemActionEvent>('systemAction', (data) => {
        if (disposed) return;
        if (data.action === 'stop') {
          onClose();
        } else if (data.action === 'backToAudio') {
          setActivePopover('none');
          onSetMode('audio');
        } else if (data.action === 'play') {
          setIsPlaying(true);
        } else if (data.action === 'pause') {
          setIsPlaying(false);
        }
      });

      for (const h of [h1, h2, h3, h4, h5, h6, h7, h8]) {
        if (h) handles.push(h);
      }

      if (!disposed) {
        try {
          await nativeExoPlayer.play({
            url: activeStreamUrl,
            username: playback.username,
            password: playback.password,
            mimeHint: playback.mimeHint || 'mpegts',
            volume,
            isMuted,
            forceCompatible: retryState.forceCompatible,
          });
          syncNativeBounds();
        } catch (err) {
          if (!disposed) {
            setIsBuffering(false);
            setErrorMsg(
              err instanceof Error ? err.message : 'No se pudo iniciar ExoPlayer.'
            );
          }
        }
      }
    })();

    return () => {
      disposed = true;
      for (const h of handles) {
        Promise.resolve(h.remove()).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    useNativeExo,
    activeStreamUrl,
    retryState.attempt,
    retryState.forceCompatible,
    playback.username,
    playback.password,
    playback.mimeHint,
  ]);

  // Attach web streaming engine when not running on native Android ExoPlayer
  useEffect(() => {
    if (useNativeExo) return;
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.pause();
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch {
        // Ignore teardown errors
      }
      mpegtsRef.current = null;
    }
    video.removeAttribute('src');
    video.load();

    setErrorMsg(null);
    setIsBuffering(true);
    setCurrentTime(0);
    setDuration(0);

    const url = activeStreamUrl;
    const isHls = playback.mimeHint === 'hls' || /\.m3u8(\?|$)/i.test(url);
    const isMpegTs = playback.mimeHint === 'mpegts' || /\.ts(\?|$)/i.test(url);

    let activeEngine: StreamTelemetry['engine'] = 'native';

    if (isHls && Hls.isSupported()) {
      activeEngine = 'hls.js';
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: playback.isLive,
        backBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        hls.subtitleTrack = -1;
        hls.subtitleDisplay = false;
        const levels = hls.levels.map((lvl, idx) => ({
          id: idx,
          label: lvl.height ? `${lvl.height}p` : `Nivel ${idx + 1}`,
          height: lvl.height || 0,
          bitrate: Math.round((lvl.bitrate || 0) / 1000),
          active: hls.currentLevel === idx,
        }));
        setTelemetry((prev) => ({
          ...prev,
          engine: 'hls.js',
          qualityLevels: levels,
        }));
        video.play().catch(() => {});
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        const tracks = hls.audioTracks.map((t, idx) => ({
          id: idx,
          label: t.name || t.lang || `Audio ${idx + 1}`,
          lang: t.lang || '',
          active: hls.audioTrack === idx,
        }));
        setTelemetry((prev) => ({ ...prev, audioTracks: tracks }));
      });

      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
        if (hls.subtitleTrack !== -1 && !hls.subtitleDisplay) {
          hls.subtitleTrack = -1;
        }
        const subs = hls.subtitleTracks.map((t, idx) => ({
          id: idx,
          label: t.name || t.lang || `Subtítulo ${idx + 1}`,
          lang: t.lang || '',
          active: hls.subtitleTrack === idx,
        }));
        setTelemetry((prev) => ({ ...prev, subtitleTracks: subs }));
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels[data.level];
        setTelemetry((prev) => ({
          ...prev,
          bitrateKbps: lvl ? Math.round(lvl.bitrate / 1000) : prev.bitrateKbps,
          qualityLevels: prev.qualityLevels.map((q) => ({
            ...q,
            active: hls.autoLevelEnabled ? false : q.id === data.level,
          })),
        }));
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            setErrorMsg('No se pudo recibir el flujo HLS. Verifica la conexión o el perfil de streaming.');
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            setErrorMsg('Error fatal al decodificar el stream HLS.');
          }
          setIsBuffering(false);
        }
      });
    } else if (isMpegTs && mpegts.isSupported()) {
      activeEngine = 'mpegts.js';
      const player = mpegts.createPlayer(
        {
          type: 'mpegts',
          isLive: playback.isLive,
          url,
        },
        {
          enableWorker: true,
          liveBufferLatencyChasing: playback.isLive,
          liveBufferLatencyMaxLatency: 3.5,
          liveBufferLatencyMinRemain: 0.6,
        }
      );
      mpegtsRef.current = player;
      player.attachMediaElement(video);
      player.load();
      Promise.resolve(player.play()).catch(() => {});

      player.on(mpegts.Events.STATISTICS_INFO, (stats: { speed?: number }) => {
        setTelemetry((prev) => ({
          ...prev,
          engine: 'mpegts.js',
          bitrateKbps: stats?.speed ? Math.round(stats.speed * 8) : prev.bitrateKbps,
        }));
      });

      player.on(mpegts.Events.ERROR, (errType: string, errDetail: string) => {
        if (errType === mpegts.ErrorTypes.NETWORK_ERROR) {
          try {
            player.pause();
            player.unload();
            player.detachMediaElement();
            player.destroy();
          } catch {
            // ignore teardown
          }
          mpegtsRef.current = null;
          setTelemetry((prev) => ({ ...prev, engine: 'native' }));
          video.src = url;
          video.play().catch(() => {
            setIsBuffering(false);
            setErrorMsg(
              `No se pudo abrir el flujo MPEG-TS directo (${errDetail}). Cambia al perfil "webtv-h264-aac-matroska" o ábrelo en VLC.`
            );
          });
          return;
        }
        setIsBuffering(false);
        setErrorMsg(
          `El navegador no pudo decodificar este flujo MPEG-TS (${errType}: ${errDetail}). Prueba cambiar el perfil de TVHeadend a "webtv-h264-aac-matroska" o abrirlo en VLC.`
        );
      });
    } else {
      activeEngine = 'native';
      video.src = url;
      video.play().catch(() => {});
    }

    setTelemetry((prev) => ({ ...prev, engine: activeEngine }));

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (mpegtsRef.current) {
        try {
          mpegtsRef.current.pause();
          mpegtsRef.current.unload();
          mpegtsRef.current.detachMediaElement();
          mpegtsRef.current.destroy();
        } catch {
          // ignore
        }
        mpegtsRef.current = null;
      }
    };
  }, [useNativeExo, activeStreamUrl, retryState.attempt, playback.mimeHint, playback.isLive]);

  // Sync volume, playback rate, and aspect ratio across web and ExoPlayer
  useEffect(() => {
    if (useNativeExo) {
      nativeExoPlayer.setVolume(volume, isMuted).catch(() => {});
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    video.volume = isMuted ? 0 : volume;
  }, [useNativeExo, volume, isMuted]);

  useEffect(() => {
    if (useNativeExo) {
      nativeExoPlayer.setPlaybackRate(playbackRate).catch(() => {});
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [useNativeExo, playbackRate]);

  useEffect(() => {
    if (useNativeExo) {
      nativeExoPlayer.setAspectMode(aspectMode).catch(() => {});
    }
  }, [useNativeExo, aspectMode]);

  useEffect(() => {
    if (useNativeExo) return;
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => setIsPlaying(false);
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime || 0);
      if (Number.isFinite(video.duration)) setDuration(video.duration);
    };
    const onError = () => {
      if (
        !triedAutoFallbackRef.current &&
        playback.fallbackStreamUrl &&
        playback.fallbackStreamUrl !== activeStreamUrl
      ) {
        triedAutoFallbackRef.current = true;
        setRetryState((prev) => ({
          urlOverride: playback.fallbackStreamUrl,
          rawUrlOverride: playback.fallbackRawStreamUrl,
          forceCompatible: true,
          attempt: prev.attempt + 1,
        }));
        return;
      }
      setIsBuffering(false);
      setErrorMsg(
        'Este formato de vídeo/audio no es compatible con el decodificador nativo del navegador. Cambia al perfil transcodificado WebTV H.264/AAC o ábrelo en VLC.'
      );
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('error', onError);

    const statsInterval = window.setInterval(() => {
      let bufferSeconds = 0;
      if (video.buffered.length > 0) {
        bufferSeconds = Math.max(
          0,
          video.buffered.end(video.buffered.length - 1) - video.currentTime
        );
      }
      const quality =
        typeof video.getVideoPlaybackQuality === 'function'
          ? video.getVideoPlaybackQuality()
          : null;
      setTelemetry((prev) => ({
        ...prev,
        width: video.videoWidth || prev.width,
        height: video.videoHeight || prev.height,
        bufferSeconds: Number(bufferSeconds.toFixed(1)),
        droppedFrames: quality ? quality.droppedVideoFrames : prev.droppedFrames,
      }));
    }, 1000);

    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('error', onError);
      window.clearInterval(statsInterval);
    };
  }, [useNativeExo]);

  const togglePlay = () => {
    if (useNativeExo) {
      const nextPaused = isPlaying;
      nativeExoPlayer.setPaused(nextPaused).catch(() => {});
      setIsPlaying(!nextPaused);
      if (playerMode === 'fullscreen') scheduleHudHide();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    if (playerMode === 'fullscreen') scheduleHudHide();
  };

  const seekBy = (delta: number) => {
    if (useNativeExo) {
      const maxDur = duration > 0 ? duration : currentTime + Math.max(0, delta);
      const nextSec = Math.max(0, Math.min(maxDur, currentTime + delta));
      nativeExoPlayer.seekTo(nextSec).catch(() => {});
      setCurrentTime(nextSec);
      setSeekFeedback(delta > 0 ? `+${delta}s` : `${delta}s`);
      window.setTimeout(() => setSeekFeedback(null), 650);
      scheduleHudHide();
      return;
    }
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta));
    setSeekFeedback(delta > 0 ? `+${delta}s` : `${delta}s`);
    window.setTimeout(() => setSeekFeedback(null), 650);
    scheduleHudHide();
  };

  const handleVideoSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const side = relX < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();

    if (
      lastTapRef.current &&
      now - lastTapRef.current.time < 280 &&
      lastTapRef.current.side === side &&
      !playback.isLive
    ) {
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { time: now, side };
    if (activePopover !== 'none') {
      setActivePopover('none');
      scheduleHudHide();
    } else {
      setShowHud((prev) => {
        const next = !prev;
        if (next) scheduleHudHide();
        else if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
        return next;
      });
    }
  };

  const triggerPiP = async () => {
    if (useNativeExo) {
      await nativeExoPlayer.enterPip().catch(() => {});
      return;
    }
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => {});
    } else {
      await video.requestPictureInPicture().catch(() => {});
    }
  };

  const cycleAspect = () => {
    setAspectMode((prev) => (prev === 'contain' ? 'cover' : prev === 'cover' ? 'fill' : 'contain'));
    scheduleHudHide();
  };

  const toggleOrientation = async () => {
    const nextMode: 'landscape' | 'portrait' =
      orientationMode === 'landscape' ? 'portrait' : 'landscape';
    setOrientationMode(nextMode);
    scheduleHudHide();
    if (useNativeExo) {
      await nativeExoPlayer.setOrientation(nextMode).catch(() => {});
      return;
    }
    try {
      if (containerRef.current && !document.fullscreenElement) {
        await containerRef.current.requestFullscreen?.();
      }
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (o: 'landscape' | 'portrait') => Promise<void>;
      };
      await orient?.lock?.(nextMode);
    } catch {
      // Browser orientation lock requires fullscreen/gesture on supported devices
    }
  };

  const enterWebFullscreen = async () => {
    if (useNativeExo || !containerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore unsupported fullscreen errors
    }
    scheduleHudHide();
  };

  const zapChannel = (direction: -1 | 1) => {
    if (channels.length === 0 || currentChannelIndex === -1) return;
    const nextIdx = (currentChannelIndex + direction + channels.length) % channels.length;
    const target = channels[nextIdx];
    showZapBannerForChannel(target);
    onSelectChannel(target);
  };

  const copyStreamUrl = async () => {
    const textToCopy = activeRawStreamUrl || activeStreamUrl;
    await navigator.clipboard.writeText(textToCopy).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 1800);
  };

  const openExternalVlc = async () => {
    const target = activeRawStreamUrl || activeStreamUrl;
    if (useNativeExo) {
      try {
        await nativeExoPlayer.openExternalVideo(target, playback.title);
        return;
      } catch {
        // Fallback to URL copy if no external player activity exists
      }
    }
    const isAndroid = /android/i.test(navigator.userAgent);
    if (isAndroid) {
      const stripped = target.replace(/^https?:\/\//i, '');
      const scheme = target.startsWith('https') ? 'https' : 'http';
      window.location.href = `intent://${stripped}#Intent;scheme=${scheme};type=video/*;end`;
    } else {
      await copyStreamUrl();
    }
  };

  const handleRetryCompatible = () => {
    setErrorMsg(null);
    setIsBuffering(true);
    const hasDistinctFallback =
      Boolean(playback.fallbackStreamUrl) && playback.fallbackStreamUrl !== playback.streamUrl;
    const currentlyPrimary = activeStreamUrl === playback.streamUrl;
    const nextUrl =
      hasDistinctFallback && currentlyPrimary ? playback.fallbackStreamUrl : playback.streamUrl;
    const nextRaw =
      hasDistinctFallback && currentlyPrimary
        ? playback.fallbackRawStreamUrl
        : playback.rawStreamUrl;
    setRetryState((prev) => ({
      urlOverride: nextUrl,
      rawUrlOverride: nextRaw,
      forceCompatible: true,
      attempt: prev.attempt + 1,
    }));
  };

  const setHlsQuality = (levelId: number) => {
    if (!hlsRef.current) return;
    hlsRef.current.currentLevel = levelId;
    setTelemetry((prev) => ({
      ...prev,
      qualityLevels: prev.qualityLevels.map((q) => ({ ...q, active: q.id === levelId })),
    }));
  };

  const setAudioTrack = (track: StreamTrackItem) => {
    if (useNativeExo && track.groupIndex !== undefined && track.trackIndex !== undefined) {
      nativeExoPlayer.selectAudioTrack(track.groupIndex, track.trackIndex).catch(() => {});
      setTelemetry((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.map((t) => ({ ...t, active: t.id === track.id })),
      }));
      return;
    }
    if (hlsRef.current) {
      hlsRef.current.audioTrack = track.id;
      setTelemetry((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.map((t) => ({ ...t, active: t.id === track.id })),
      }));
    }
  };

  const setSubtitleTrack = (track: StreamTrackItem | null) => {
    if (useNativeExo) {
      nativeExoPlayer
        .selectSubtitleTrack(track?.groupIndex ?? -1, track?.trackIndex ?? -1)
        .catch(() => {});
      setTelemetry((prev) => ({
        ...prev,
        subtitleTracks: prev.subtitleTracks.map((t) => ({
          ...t,
          active: track ? t.id === track.id : false,
        })),
      }));
      return;
    }
    if (hlsRef.current) {
      hlsRef.current.subtitleDisplay = Boolean(track);
      hlsRef.current.subtitleTrack = track ? track.id : -1;
      setTelemetry((prev) => ({
        ...prev,
        subtitleTracks: prev.subtitleTracks.map((t) => ({
          ...t,
          active: track ? t.id === track.id : false,
        })),
      }));
    }
  };

  const handleClosePlayer = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (useNativeExo) {
      nativeExoPlayer.setFullscreen(false).catch(() => {});
      nativeExoPlayer.stop().catch(() => {});
    }
    onClose();
  };

  const tvActionsRef = useRef({
    togglePlay,
    seekBy,
    zapChannel,
    scheduleHudHide,
    handleClosePlayer,
    showZapBannerForChannel,
    onSelectChannel,
    onSetMode,
    isPlaying,
    isLive: playback.isLive,
    isChannel: playback.kind === 'channel',
    hasMultipleChannels: channels.length > 1,
    channels,
    showHud,
    activePopover,
    errorMsg,
    isTvMode,
  });

  tvActionsRef.current = {
    togglePlay,
    seekBy,
    zapChannel,
    scheduleHudHide,
    handleClosePlayer,
    showZapBannerForChannel,
    onSelectChannel,
    onSetMode,
    isPlaying,
    isLive: playback.isLive,
    isChannel: playback.kind === 'channel',
    hasMultipleChannels: channels.length > 1,
    channels,
    showHud,
    activePopover,
    errorMsg,
    isTvMode,
  };

  // Hardware Android TV remote keys forwarded from native layer
  useEffect(() => {
    if (!useNativeExo || playerMode !== 'fullscreen') return;
    let active = true;
    let handle: { remove: () => Promise<void> | void } | null = null;

    nativeExoPlayer
      .addListener<ExoRemoteKeyEvent>('remoteKey', (data) => {
        if (!active) return;
        const ctx = tvActionsRef.current;
        switch (data.action) {
          case 'channelUp':
            if (ctx.isChannel && ctx.hasMultipleChannels) ctx.zapChannel(1);
            break;
          case 'channelDown':
            if (ctx.isChannel && ctx.hasMultipleChannels) ctx.zapChannel(-1);
            break;
          case 'playPause':
            ctx.togglePlay();
            break;
          case 'play':
            if (!ctx.isPlaying) ctx.togglePlay();
            break;
          case 'pause':
            if (ctx.isPlaying) ctx.togglePlay();
            break;
          case 'stop':
            ctx.handleClosePlayer();
            break;
          case 'fastForward':
            if (!ctx.isLive) ctx.seekBy(10);
            break;
          case 'rewind':
            if (!ctx.isLive) ctx.seekBy(-10);
            break;
          case 'info':
          case 'menu':
            if (ctx.showHud && ctx.activePopover === 'none') {
              setShowHud(false);
            } else {
              ctx.scheduleHudHide();
            }
            break;
          case 'back':
            if (ctx.errorMsg) {
              ctx.handleClosePlayer();
            } else if (ctx.activePopover !== 'none') {
              setActivePopover('none');
              ctx.scheduleHudHide();
            } else if (ctx.showHud) {
              setShowHud(false);
            }
            break;
          default:
            break;
        }
      })
      .then((h) => {
        handle = h;
      });

    return () => {
      active = false;
      if (handle) Promise.resolve(handle.remove()).catch(() => {});
    };
  }, [useNativeExo, playerMode]);

  // WebView D-Pad zapping, seeking, numeric channel tuning, and Escape handling in fullscreen
  useEffect(() => {
    if (playerMode !== 'fullscreen') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const ctx = tvActionsRef.current;

      if (ctx.errorMsg) {
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.handleClosePlayer();
        }
        return;
      }

      const uiOpen = ctx.showHud || ctx.activePopover !== 'none';

      if (e.key === 'Escape') {
        e.preventDefault();
        if (ctx.activePopover !== 'none') {
          setActivePopover('none');
          ctx.scheduleHudHide();
        } else if (ctx.showHud) {
          setShowHud(false);
        } else if (ctx.isTvMode) {
          ctx.handleClosePlayer();
        } else {
          ctx.onSetMode('audio');
        }
        return;
      }

      if (uiOpen) {
        if (
          ctx.isTvMode &&
          ctx.activePopover === 'none' &&
          (e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight' ||
            e.key === 'Enter' ||
            e.key === 'NumpadEnter')
        ) {
          ctx.scheduleHudHide();
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (ctx.isChannel && ctx.hasMultipleChannels) ctx.zapChannel(1);
        else ctx.scheduleHudHide();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (ctx.isChannel && ctx.hasMultipleChannels) ctx.zapChannel(-1);
        else ctx.scheduleHudHide();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!ctx.isLive) ctx.seekBy(-10);
        else ctx.scheduleHudHide();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!ctx.isLive) ctx.seekBy(10);
        else ctx.scheduleHudHide();
        return;
      }
      if (e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === ' ') {
        e.preventDefault();
        ctx.scheduleHudHide();
        return;
      }
      if (ctx.isChannel && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setDigitBuffer((prev) => {
          const next = (prev + e.key).slice(0, 4);
          if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
          digitTimerRef.current = window.setTimeout(() => {
            const match = tvActionsRef.current.channels.find(
              (c) => String(c.number) === next
            );
            if (match) {
              tvActionsRef.current.showZapBannerForChannel(match);
              tvActionsRef.current.onSelectChannel(match);
            }
            setDigitBuffer('');
          }, 950);
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerMode]);

  useEffect(() => {
    if (!isTvMode || playerMode !== 'fullscreen') return;
    if (!errorMsg && activePopover === 'none') return;
    const timer = window.setTimeout(() => {
      const modals = document.querySelectorAll<HTMLElement>('[data-tv-modal="true"]');
      const activeModal = modals[modals.length - 1];
      if (!activeModal) return;
      const preferred =
        activeModal.querySelector<HTMLElement>('[data-tv-autofocus="true"]') ||
        activeModal.querySelector<HTMLElement>('button:not([disabled])');
      preferred?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [isTvMode, playerMode, activePopover, errorMsg]);

  const videoFitClass =
    aspectMode === 'cover'
      ? 'object-cover'
      : aspectMode === 'fill'
      ? 'object-fill'
      : 'object-contain';

  const isAudioOnly = playerMode === 'audio';

  return (
    <>
      {/* Fullscreen Video Layer OR Hidden Web Audio Container */}
      <div
        ref={containerRef}
        className={
          isAudioOnly
            ? 'sr-only w-0 h-0 overflow-hidden pointer-events-none'
            : `fixed inset-0 z-50 overflow-hidden select-none ${
                useNativeExo ? 'bg-transparent' : 'bg-black'
              }`
        }
      >
        <div
          ref={stageRef}
          className={`relative w-full h-full flex items-center justify-center cursor-pointer ${
            useNativeExo ? 'bg-transparent' : 'bg-black'
          }`}
          onClick={handleVideoSurfaceClick}
        >
          {!useNativeExo && (
            <video
              ref={videoRef}
              playsInline
              style={
                brightness !== null
                  ? { filter: `brightness(${Math.max(0.25, Math.min(1.2, brightness * 1.15))})` }
                  : undefined
              }
              className={`w-full h-full ${videoFitClass}`}
            />
          )}

          {!isInSystemPip && !isAudioOnly && (
            <>
              {/* Buffering Spinner */}
              {isBuffering && !errorMsg && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                  <div className="w-12 h-12 rounded-full border-2 border-white/20 border-t-[var(--m3-accent)] animate-spin" />
                </div>
              )}

              {/* Double-tap Seek Toast */}
              {seekFeedback && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="px-4 py-2 rounded-xl bg-black/75 text-white font-mono text-sm font-semibold tabular-nums">
                    {seekFeedback}
                  </span>
                </div>
              )}

              {/* TV Numeric Channel Buffer OSD */}
              {digitBuffer && (
                <div className="pointer-events-none absolute top-[4vh] right-[4vw] z-20 rounded-2xl bg-black/85 border border-white/15 px-5 py-3 text-right shadow-2xl">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Sintonizar canal</p>
                  <p className="font-mono text-2xl font-bold text-[var(--m3-accent)] tabular-nums">
                    {digitBuffer}
                  </p>
                </div>
              )}

              {/* Brief Channel Zap Banner OSD */}
              {zapBanner && !showHud && activePopover === 'none' && !errorMsg && (
                <div className="pointer-events-none absolute bottom-[5vh] left-[4vw] z-20 max-w-md rounded-2xl bg-black/85 backdrop-blur-md border border-white/15 px-4 py-3 text-white shadow-2xl flex items-center gap-3">
                  {zapBanner.number !== undefined && (
                    <span className="font-mono text-xl font-bold text-[var(--m3-accent)] tabular-nums shrink-0">
                      {String(zapBanner.number).padStart(2, '0')}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold truncate">{zapBanner.title}</p>
                    {zapBanner.subtitle && (
                      <p className="text-xs text-slate-300 truncate">{zapBanner.subtitle}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Technical OSD Telemetry */}
              {showStats && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-16 left-4 z-20 rounded-xl bg-black/80 backdrop-blur-md border border-white/10 p-3 text-[11px] font-mono text-slate-200 space-y-1 tabular-nums"
                >
                  <div className="flex items-center justify-between gap-4 text-slate-400">
                    <span>Motor</span>
                    <span className="text-white">
                      {telemetry.engine === 'exoplayer' ? 'ExoPlayer (Media3)' : telemetry.engine}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 text-slate-400">
                    <span>Resolución</span>
                    <span className="text-white">
                      {telemetry.width > 0 ? `${telemetry.width}×${telemetry.height}` : 'Detectando'}
                    </span>
                  </div>
                  {(telemetry.videoCodec || telemetry.audioCodec) && (
                    <div className="flex items-center justify-between gap-4 text-slate-400">
                      <span>Códecs</span>
                      <span className="text-white">
                        {[
                          telemetry.videoCodec?.replace('video/', ''),
                          telemetry.audioCodec?.replace('audio/', ''),
                        ]
                          .filter(Boolean)
                          .join(' / ')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-4 text-slate-400">
                    <span>Bitrate</span>
                    <span className="text-white">
                      {telemetry.bitrateKbps > 0
                        ? `${(telemetry.bitrateKbps / 1000).toFixed(2)} Mbps`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 text-slate-400">
                    <span>Buffer</span>
                    <span className="text-white">{telemetry.bufferSeconds} s</span>
                  </div>
                  <div className="flex items-center justify-between gap-4 text-slate-400">
                    <span>Frames perdidos</span>
                    <span className="text-white">{telemetry.droppedFrames}</span>
                  </div>
                </div>
              )}

              {/* Stream Error & Recovery Overlay */}
              {errorMsg && (
                <div
                  data-tv-modal="true"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 backdrop-blur-sm p-6"
                >
                  <div className="max-w-md w-full rounded-2xl bg-[#171A21] border border-white/10 p-5 text-slate-100 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-white">
                          No se pudo reproducir el flujo
                        </h3>
                        <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">{errorMsg}</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleClosePlayer}
                        aria-label="Cerrar reproductor"
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 text-white flex items-center justify-center shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {playback.kind === 'channel' ? (
                        <>
                          <button
                            type="button"
                            data-tv-autofocus="true"
                            onClick={() => onSwitchProfile('webtv-h264-aac-matroska')}
                            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] hover:opacity-90 transition-opacity whitespace-nowrap"
                          >
                            Usar perfil Matroska Web
                          </button>
                          <button
                            type="button"
                            onClick={() => onSwitchProfile('webtv-h264-aac-mpegts')}
                            className="px-4 py-2.5 rounded-xl text-xs font-medium bg-white/10 text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                          >
                            Perfil H.264/AAC
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-tv-autofocus="true"
                          onClick={handleRetryCompatible}
                          className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] hover:opacity-90 transition-opacity flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Reintentar compatible
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openExternalVlc}
                        className="px-4 py-2.5 rounded-xl text-xs font-medium bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Abrir en VLC
                      </button>
                      <button
                        type="button"
                        onClick={copyStreamUrl}
                        className="px-4 py-2.5 rounded-xl text-xs font-medium bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedUrl ? 'URL copiada' : 'Copiar URL'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Auto-Hiding Top Bar Scrim */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 top-0 z-20 pb-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
                  isTvMode
                    ? 'px-[4vw] pt-[3vh]'
                    : 'px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))]'
                } ${
                  showHud || activePopover !== 'none'
                    ? 'opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ChannelLogo profile={profile} channel={currentChannelObj} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {playback.channelNumber !== undefined && (
                          <span className="font-mono text-xs font-semibold text-[var(--m3-accent)] tabular-nums shrink-0">
                            {String(playback.channelNumber).padStart(2, '0')}
                          </span>
                        )}
                        <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate">
                          {playback.title}
                        </h2>
                      </div>
                      <p className="text-xs text-slate-300 truncate">
                        {currentEvent
                          ? currentEvent.title
                          : playback.subtitle || 'Transmisión en curso'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {sleepRemaining !== null && (
                      <span className="font-mono text-xs text-amber-300 tabular-nums mr-1">
                        {formatDuration(sleepRemaining)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSetMode('audio');
                        setActivePopover('none');
                      }}
                      title="Volver a la app"
                      aria-label="Volver a la app"
                      className="min-h-[44px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Volver</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleOrientation}
                      title={
                        orientationMode === 'landscape'
                          ? 'Cambiar a vertical'
                          : 'Cambiar a horizontal'
                      }
                      aria-label="Girar orientación de pantalla"
                      className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <RotateCw className="w-4 h-4" />
                      <span className="hidden sm:inline">Girar</span>
                    </button>
                    {!useNativeExo && (
                      <button
                        type="button"
                        onClick={enterWebFullscreen}
                        title="Pantalla completa del navegador"
                        aria-label="Pantalla completa del navegador"
                        className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    )}
                    {(useNativeExo ||
                      (typeof document !== 'undefined' && document.pictureInPictureEnabled)) && (
                      <button
                        type="button"
                        onClick={triggerPiP}
                        title="Ventana flotante (PiP)"
                        aria-label="Activar Picture-in-Picture"
                        className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
                      >
                        <PictureInPicture2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowStats((s) => !s)}
                      title="Estadísticas del stream"
                      aria-label="Estadísticas del stream"
                      className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                        showStats ? 'bg-white/25 text-white' : 'text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <Activity className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleClosePlayer}
                      title="Cerrar reproductor"
                      aria-label="Cerrar reproductor"
                      className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Auto-Hiding Bottom Bar Scrim */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 z-20 pt-5 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
                  isTvMode
                    ? 'px-[4vw] pb-[3vh]'
                    : 'px-4 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
                } ${
                  showHud || activePopover !== 'none'
                    ? 'opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                {/* Mobile Portrait Expandable Brightness Strip */}
                {showMobileBrightness && (
                  <div className="sm:hidden mb-3 px-3 py-2 rounded-xl bg-black/70 border border-white/10 flex items-center gap-2.5">
                    <Sun className="w-4 h-4 text-amber-300 shrink-0" />
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={brightness ?? 0.8}
                      onChange={(e) => {
                        setBrightness(Number(e.target.value));
                        scheduleHudHide();
                      }}
                      aria-label="Brillo de pantalla"
                      className="flex-1 accent-[var(--m3-accent)] h-1.5 cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-slate-200 tabular-nums w-9 text-right shrink-0">
                      {brightness === null ? 'Auto' : `${Math.round(brightness * 100)}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBrightness(null);
                        scheduleHudHide();
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                        brightness === null
                          ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                          : 'bg-white/10 text-slate-200'
                      }`}
                    >
                      Auto
                    </button>
                  </div>
                )}

                {/* Timeline / Progress */}
                <div className="mb-2.5 flex items-center gap-3">
                  {playback.isLive ? (
                    <div className="flex items-center gap-2 text-xs text-slate-200 w-full">
                      <span className="inline-flex items-center gap-1.5 font-medium text-white shrink-0">
                        <Radio className="w-3.5 h-3.5 text-rose-400" />
                        En directo
                      </span>
                      {currentEvent && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <div className="flex-1 h-1.5 rounded-full bg-white/20 overflow-hidden">
                            <div
                              className="h-full bg-[var(--m3-accent)] transition-all"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.max(
                                    0,
                                    ((Date.now() / 1000 - currentEvent.start) /
                                      Math.max(1, currentEvent.stop - currentEvent.start)) *
                                      100
                                  )
                                )}%`,
                              }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
                            {new Date(currentEvent.stop * 1000).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 w-full">
                      <span className="font-mono text-[11px] text-slate-200 tabular-nums">
                        {formatDuration(currentTime)}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={duration || 100}
                        value={currentTime}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (useNativeExo) {
                            nativeExoPlayer.seekTo(val).catch(() => {});
                          } else if (videoRef.current) {
                            videoRef.current.currentTime = val;
                          }
                          setCurrentTime(val);
                        }}
                        aria-label="Progreso de reproducción"
                        className="flex-1 accent-[var(--m3-accent)] h-1.5 cursor-pointer"
                      />
                      <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                        {formatDuration(duration)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Controls Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 sm:gap-1.5">
                    <button
                      ref={playBtnRef}
                      type="button"
                      data-tv-autofocus="true"
                      onClick={togglePlay}
                      aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
                    >
                      {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                    </button>

                    {playback.kind === 'channel' && channels.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => zapChannel(-1)}
                          title="Canal anterior"
                          aria-label="Canal anterior"
                          className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => zapChannel(1)}
                          title="Canal siguiente"
                          aria-label="Canal siguiente"
                          className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
                        >
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </>
                    )}

                    {!playback.isLive && (
                      <>
                        <button
                          type="button"
                          onClick={() => seekBy(-10)}
                          aria-label="Retroceder 10 segundos"
                          className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => seekBy(10)}
                          aria-label="Avanzar 10 segundos"
                          className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
                        >
                          <RotateCw className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <div className="hidden md:flex items-center gap-1.5 ml-1">
                      <button
                        type="button"
                        onClick={() => setIsMuted((m) => !m)}
                        aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                        className="min-w-[40px] min-h-[40px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => {
                          setVolume(Number(e.target.value));
                          setIsMuted(false);
                        }}
                        aria-label="Volumen"
                        className="w-16 lg:w-20 accent-[var(--m3-accent)] h-1 cursor-pointer"
                      />
                    </div>

                    {/* Landscape / Desktop Inline Brightness Control */}
                    <div className="hidden sm:flex items-center gap-1.5 ml-1 pl-2 border-l border-white/15">
                      <button
                        type="button"
                        onClick={() => {
                          setBrightness((prev) => (prev === null ? 0.9 : null));
                          scheduleHudHide();
                        }}
                        title={
                          brightness === null
                            ? 'Brillo automático (pulsa para fijar)'
                            : 'Restaurar brillo automático'
                        }
                        aria-label="Brillo automático o manual"
                        className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${
                          brightness !== null
                            ? 'text-amber-300 bg-white/15'
                            : 'text-slate-200 hover:bg-white/15'
                        }`}
                      >
                        <Sun className="w-4 h-4" />
                      </button>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={brightness ?? 0.8}
                        onChange={(e) => {
                          setBrightness(Number(e.target.value));
                          scheduleHudHide();
                        }}
                        aria-label="Brillo de pantalla"
                        className="w-16 lg:w-24 accent-[var(--m3-accent)] h-1 cursor-pointer"
                      />
                      <span className="font-mono text-[11px] text-slate-300 tabular-nums w-9 shrink-0">
                        {brightness === null ? 'Auto' : `${Math.round(brightness * 100)}%`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileBrightness((s) => !s);
                        scheduleHudHide();
                      }}
                      title="Ajustar brillo"
                      aria-label="Ajustar brillo"
                      className={`sm:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                        showMobileBrightness || brightness !== null
                          ? 'bg-white/20 text-amber-300'
                          : 'text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <Sun className="w-4 h-4" />
                    </button>

                    {channels.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setActivePopover((p) => (p === 'channels' ? 'none' : 'channels'))
                        }
                        title="Zapping rápido"
                        aria-label="Abrir lista rápida de canales"
                        className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                          activePopover === 'channels'
                            ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                            : 'text-slate-200 hover:bg-white/15'
                        }`}
                      >
                        <ListVideo className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setActivePopover((p) => (p === 'tracks' ? 'none' : 'tracks'))
                      }
                      title="Audio y subtítulos"
                      aria-label="Pistas de audio y subtítulos"
                      className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                        activePopover === 'tracks'
                          ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                          : 'text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <Subtitles className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setActivePopover((p) => (p === 'sleep' ? 'none' : 'sleep'))
                      }
                      title="Temporizador de apagado"
                      aria-label="Temporizador de apagado"
                      className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                        activePopover === 'sleep' || sleepMinutes !== null
                          ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                          : 'text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <Moon className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setActivePopover((p) => (p === 'settings' ? 'none' : 'settings'))
                      }
                      title="Perfil y calidad"
                      aria-label="Ajustes de reproducción"
                      className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                        activePopover === 'settings'
                          ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                          : 'text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <Settings2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={cycleAspect}
                      title={`Ajuste: ${aspectMode}`}
                      aria-label="Cambiar ajuste de pantalla"
                      className="min-w-[44px] min-h-[44px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Popover Panels inside Fullscreen Player */}
              {activePopover !== 'none' && (
                <div
                  data-tv-modal="true"
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute bottom-24 right-3 sm:right-5 z-30 max-h-96 overflow-y-auto rounded-2xl bg-[#171A21]/95 backdrop-blur-xl border border-white/15 p-3 text-slate-100 shadow-2xl ${
                    activePopover === 'channels' ? 'w-80 sm:w-96' : 'w-72'
                  }`}
                >
                  {activePopover === 'channels' && (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-slate-400 px-2 pb-1">
                        Canales y emisión actual
                      </p>
                      {channels.map((ch) => {
                        const chNow = nowPlayingMap.get(ch.uuid);
                        const isSelected = ch.uuid === playback.channelUuid;
                        return (
                          <button
                            key={ch.uuid}
                            type="button"
                            onClick={() => {
                              onSelectChannel(ch);
                              setActivePopover('none');
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-xs transition-colors ${
                              isSelected
                                ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                : 'hover:bg-white/10 text-slate-200'
                            }`}
                          >
                            <ChannelLogo profile={profile} channel={ch} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono tabular-nums opacity-80 shrink-0">
                                  {ch.number}
                                </span>
                                <span aria-hidden="true" className="opacity-50">·</span>
                                <span className="truncate font-semibold">{ch.name}</span>
                              </div>
                              <p
                                className={`text-[11px] truncate ${
                                  isSelected ? 'opacity-90' : 'text-slate-400'
                                }`}
                              >
                                {chNow ? `Ahora: ${chNow.title}` : ch.groupTitle || 'Emisión en directo'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activePopover === 'tracks' && (
                    <div className="space-y-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-400 mb-1.5">Pistas de audio</p>
                        {telemetry.audioTracks.length === 0 ? (
                          <p className="text-slate-400">Pista principal del flujo</p>
                        ) : (
                          <div className="space-y-1">
                            {telemetry.audioTracks.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setAudioTrack(t)}
                                className={`w-full text-left px-2.5 py-2.5 rounded-xl ${
                                  t.active
                                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                    : 'hover:bg-white/10'
                                }`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <p className="font-semibold text-slate-400 mb-1.5">Subtítulos</p>
                        {telemetry.subtitleTracks.length === 0 ? (
                          <p className="text-slate-400">
                            Sin subtítulos disponibles en este stream
                          </p>
                        ) : (
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setSubtitleTrack(null)}
                              className={`w-full text-left px-2.5 py-2.5 rounded-xl ${
                                telemetry.subtitleTracks.every((s) => !s.active)
                                  ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                  : 'hover:bg-white/10'
                              }`}
                            >
                              Desactivados
                            </button>
                            {telemetry.subtitleTracks.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setSubtitleTrack(t)}
                                className={`w-full text-left px-2.5 py-2.5 rounded-xl ${
                                  t.active
                                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                    : 'hover:bg-white/10'
                                }`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {activePopover === 'sleep' && (
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-slate-400 px-1 pb-1">
                        Temporizador de apagado
                      </p>
                      {[null, 15, 30, 45, 60, 90].map((mins) => (
                        <button
                          key={String(mins)}
                          type="button"
                          onClick={() => {
                            setSleepMinutes(mins);
                            setActivePopover('none');
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-xl ${
                            sleepMinutes === mins
                              ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                              : 'hover:bg-white/10'
                          }`}
                        >
                          {mins === null ? 'Desactivado' : `${mins} minutos`}
                        </button>
                      ))}
                    </div>
                  )}

                  {activePopover === 'settings' && (
                    <div className="space-y-3 text-xs">
                      {playback.kind === 'channel' && (
                        <div>
                          <p className="font-semibold text-slate-400 mb-1.5">
                            Perfil TVHeadend
                          </p>
                          <div className="space-y-1">
                            {TVH_STREAM_PROFILES.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  onSwitchProfile(p.id);
                                  setActivePopover('none');
                                }}
                                className={`w-full text-left px-2.5 py-2 rounded-xl ${
                                  playback.profileUsed === p.id
                                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                    : 'hover:bg-white/10'
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {telemetry.qualityLevels.length > 0 && (
                        <div>
                          <p className="font-semibold text-slate-400 mb-1.5">Calidad HLS</p>
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setHlsQuality(-1)}
                              className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10"
                            >
                              Automática
                            </button>
                            {telemetry.qualityLevels.map((q) => (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => setHlsQuality(q.id)}
                                className={`w-full text-left px-2.5 py-2 rounded-xl flex justify-between ${
                                  q.active
                                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                    : 'hover:bg-white/10'
                                }`}
                              >
                                <span>{q.label}</span>
                                <span className="font-mono tabular-nums opacity-75">
                                  {q.bitrate} kbps
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {!playback.isLive && (
                        <div>
                          <p className="font-semibold text-slate-400 mb-1.5">Velocidad</p>
                          <div className="grid grid-cols-4 gap-1">
                            {[0.75, 1, 1.25, 1.5].map((rate) => (
                              <button
                                key={rate}
                                type="button"
                                onClick={() => setPlaybackRate(rate)}
                                className={`py-1.5 rounded-lg font-mono tabular-nums ${
                                  playbackRate === rate
                                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                                    : 'bg-white/10 hover:bg-white/15'
                                }`}
                              >
                                {rate}x
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="pt-1 border-t border-white/10 flex gap-2">
                        <button
                          type="button"
                          onClick={openExternalVlc}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          VLC
                        </button>
                        <button
                          type="button"
                          onClick={copyStreamUrl}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center gap-1.5"
                        >
                          {copiedUrl ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedUrl ? 'Copiada' : 'URL'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Compact Bottom Audio Bar */}
      {isAudioOnly && (
        <div className="fixed bottom-[68px] md:bottom-4 inset-x-3 md:left-auto md:right-5 md:w-[460px] z-40 rounded-2xl border border-slate-200 dark:border-white/15 bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl shadow-2xl px-3 py-2 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSetMode('fullscreen')}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <ChannelLogo profile={profile} channel={currentChannelObj} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-xs font-semibold text-slate-900 dark:text-white truncate">
                {playback.title}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {errorMsg
                  ? 'Error de audio · Toca para revisar'
                  : currentEvent?.title ||
                    (allowBackgroundAudio
                      ? 'Audio · Segundo plano activo'
                      : 'Solo audio')}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleBackgroundAudio}
              title={
                allowBackgroundAudio
                  ? 'Segundo plano activado'
                  : 'Permitir audio en segundo plano'
              }
              aria-label="Alternar audio en segundo plano"
              className={`min-h-[38px] px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
                allowBackgroundAudio
                  ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]'
                  : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/15'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>2º plano</span>
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pausar audio' : 'Reproducir audio'}
              className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 text-slate-900 dark:text-white flex items-center justify-center transition-colors"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => onSetMode('fullscreen')}
              title="Volver a pantalla completa"
              aria-label="Ver vídeo en pantalla completa"
              className="min-w-[38px] min-h-[38px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <Maximize2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleClosePlayer}
              title="Detener reproducción"
              aria-label="Cerrar modo audio"
              className="min-w-[38px] min-h-[38px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
