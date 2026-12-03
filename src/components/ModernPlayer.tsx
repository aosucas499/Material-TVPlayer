import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
  ListVideo,
  Maximize,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  Settings2,
  SlidersHorizontal,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  isExoPlayerAvailable,
  nativeExoPlayer,
  type ExoErrorEvent,
  type ExoPlayingEvent,
  type ExoStateEvent,
  type ExoStatsEvent,
  type ExoTracksEvent,
  type ExoVideoSizeEvent,
} from '../services/nativeExoPlayer';
import type {
  ActivePlayback,
  StreamTelemetry,
  StreamTrackItem,
  TvhChannel,
  TvhEpgEvent,
} from '../types/tvh';

interface ModernPlayerProps {
  playback: ActivePlayback;
  channels: TvhChannel[];
  nowPlayingMap: Map<string, TvhEpgEvent>;
  isMinimized: boolean;
  onToggleMinimize: () => void;
  onClose: () => void;
  onSelectChannel: (channel: TvhChannel, overrideProfile?: string) => void;
  onSwitchProfile: (profileName: string) => void;
}

type AspectMode = 'contain' | 'cover' | 'fill';
type PlayerTab = 'none' | 'tracks' | 'settings' | 'channels' | 'sleep';

const TVH_STREAM_PROFILES = [
  { id: 'pass', label: 'Directo (pass)' },
  { id: 'webtv-h264-aac-mpegts', label: 'WebTV H.264 + AAC (MPEG-TS)' },
  { id: 'webtv-h264-aac-matroska', label: 'WebTV H.264 + AAC (Matroska)' },
  { id: 'matroska', label: 'Matroska (MKV)' },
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
  playback,
  channels,
  nowPlayingMap,
  isMinimized,
  onToggleMinimize,
  onClose,
  onSelectChannel,
  onSwitchProfile,
}) => {
  const useNativeExo = isExoPlayerAvailable();

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const hudTimerRef = useRef<number | null>(null);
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
  const [showHud, setShowHud] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [activePopover, setActivePopover] = useState<PlayerTab>('none');
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);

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

  const currentEvent = playback.channelUuid ? nowPlayingMap.get(playback.channelUuid) : undefined;

  const scheduleHudHide = useCallback(() => {
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    setShowHud(true);
    if (activePopover === 'none') {
      hudTimerRef.current = window.setTimeout(() => {
        setShowHud(false);
      }, 3600);
    }
  }, [activePopover]);

  useEffect(() => {
    scheduleHudHide();
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, [playback.streamUrl, scheduleHudHide]);

  // Sync native ExoPlayer PlayerView bounds with the WebView video stage
  const syncNativeBounds = useCallback(() => {
    if (!useNativeExo) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const visible =
      rect.width > 1 &&
      rect.height > 1 &&
      rect.bottom > 0 &&
      rect.top < window.innerHeight;
    nativeExoPlayer
      .setBounds({
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        visible,
      })
      .catch(() => {});
  }, [useNativeExo]);

  useEffect(() => {
    if (!useNativeExo) return;
    const el = stageRef.current;
    if (!el) return;

    syncNativeBounds();
    const raf = window.requestAnimationFrame(syncNativeBounds);
    const settleTimer = window.setTimeout(syncNativeBounds, 150);

    const observer = new ResizeObserver(syncNativeBounds);
    observer.observe(el);

    window.addEventListener('scroll', syncNativeBounds, { passive: true, capture: true });
    window.addEventListener('resize', syncNativeBounds);
    window.addEventListener('orientationchange', syncNativeBounds);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      observer.disconnect();
      window.removeEventListener('scroll', syncNativeBounds, { capture: true });
      window.removeEventListener('resize', syncNativeBounds);
      window.removeEventListener('orientationchange', syncNativeBounds);
    };
  }, [useNativeExo, isMinimized, isFullscreen, playback.streamUrl, syncNativeBounds]);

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
        setIsBuffering(false);
        setIsPlaying(false);
        setErrorMsg(
          data.message ||
            'ExoPlayer no pudo abrir el stream. Verifica que TVHeadend esté accesible o prueba otro perfil.'
        );
      });

      for (const h of [h1, h2, h3, h4, h5, h6]) {
        if (h) handles.push(h);
      }

      if (!disposed) {
        try {
          await nativeExoPlayer.play({
            url: playback.streamUrl,
            username: playback.username,
            password: playback.password,
            mimeHint: playback.mimeHint || 'mpegts',
            volume,
            isMuted,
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
    // Intentionally excludes volume/isMuted so changing volume does not restart stream
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useNativeExo, playback.streamUrl, playback.username, playback.password, playback.mimeHint]);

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

    const url = playback.streamUrl;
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
  }, [useNativeExo, playback.streamUrl, playback.mimeHint, playback.isLive]);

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
      const quality = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null;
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

  useEffect(() => {
    const onFsChange = () => {
      const domFs = Boolean(document.fullscreenElement);
      setIsFullscreen(domFs);
      if (useNativeExo) {
        nativeExoPlayer.setFullscreen(domFs).catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [useNativeExo]);

  const togglePlay = () => {
    if (useNativeExo) {
      const nextPaused = isPlaying;
      nativeExoPlayer.setPaused(nextPaused).catch(() => {});
      setIsPlaying(!nextPaused);
      scheduleHudHide();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    scheduleHudHide();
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
    if (isMinimized) {
      onToggleMinimize();
      return;
    }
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
    } else {
      setShowHud((prev) => {
        const next = !prev;
        if (next) scheduleHudHide();
        return next;
      });
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!isFullscreen) {
      setIsFullscreen(true);
      if (useNativeExo) {
        nativeExoPlayer.setFullscreen(true).catch(() => {});
      }
      await el.requestFullscreen().catch(() => {});
    } else {
      setIsFullscreen(false);
      if (useNativeExo) {
        nativeExoPlayer.setFullscreen(false).catch(() => {});
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    }
  };

  const togglePiP = async () => {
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
  };

  const zapChannel = (direction: -1 | 1) => {
    if (channels.length === 0 || currentChannelIndex === -1) return;
    const nextIdx = (currentChannelIndex + direction + channels.length) % channels.length;
    onSelectChannel(channels[nextIdx]);
  };

  const copyStreamUrl = async () => {
    const textToCopy = playback.rawStreamUrl || playback.streamUrl;
    await navigator.clipboard.writeText(textToCopy).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 1800);
  };

  const openExternalVlc = () => {
    const target = playback.rawStreamUrl || playback.streamUrl;
    const isAndroid = /android/i.test(navigator.userAgent);
    if (isAndroid) {
      const stripped = target.replace(/^https?:\/\//i, '');
      const scheme = target.startsWith('https') ? 'https' : 'http';
      window.location.href = `intent://${stripped}#Intent;scheme=${scheme};type=video/*;package=org.videolan.vlc;end`;
    } else {
      copyStreamUrl();
    }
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

  const videoFitClass =
    aspectMode === 'cover'
      ? 'object-cover'
      : aspectMode === 'fill'
      ? 'object-fill'
      : 'object-contain';

  const handleClosePlayer = () => {
    if (useNativeExo) {
      nativeExoPlayer.setFullscreen(false).catch(() => {});
      nativeExoPlayer.stop().catch(() => {});
    }
    onClose();
  };

  // Minimized Corner Dock
  if (isMinimized) {
    return (
      <div
        ref={containerRef}
        className={`fixed bottom-20 right-3 md:bottom-5 md:right-5 z-50 w-72 sm:w-80 rounded-2xl overflow-hidden border border-white/10 shadow-2xl transition-transform ${
          useNativeExo ? 'bg-transparent' : 'bg-slate-950'
        }`}
      >
        <div
          ref={stageRef}
          className={`relative aspect-video cursor-pointer ${
            useNativeExo ? 'bg-transparent' : 'bg-black'
          }`}
          onClick={onToggleMinimize}
        >
          {!useNativeExo && (
            <video
              ref={videoRef}
              playsInline
              className={`w-full h-full ${videoFitClass}`}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="w-11 h-11 rounded-full bg-white/20 backdrop-blur-md text-white flex items-center justify-center hover:bg-white/30"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleClosePlayer();
            }}
            aria-label="Cerrar reproductor"
            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div
          onClick={onToggleMinimize}
          className="px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer bg-[#171A21] text-slate-100"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">{playback.title}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {currentEvent?.title || playback.subtitle || 'En reproducción'}
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            className="shrink-0 w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHudHide}
      className={`relative w-full overflow-hidden select-none ${
        isFullscreen
          ? 'fixed inset-0 z-50 rounded-none border-0'
          : 'rounded-2xl border border-slate-200/10 shadow-2xl'
      } ${useNativeExo ? 'bg-transparent' : 'bg-black'}`}
    >
      <div
        ref={stageRef}
        className={`relative w-full flex items-center justify-center cursor-pointer ${
          isFullscreen ? 'h-full' : 'aspect-video max-h-[78vh]'
        } ${useNativeExo ? 'bg-transparent' : 'bg-black'}`}
        onClick={handleVideoSurfaceClick}
      >
        {!useNativeExo && (
          <video
            ref={videoRef}
            playsInline
            className={`w-full h-full ${videoFitClass}`}
          />
        )}

        {/* Buffering Spinner */}
        {isBuffering && !errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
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
                {telemetry.bitrateKbps > 0 ? `${(telemetry.bitrateKbps / 1000).toFixed(2)} Mbps` : '—'}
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
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 backdrop-blur-sm p-6"
          >
            <div className="max-w-md w-full rounded-2xl bg-[#171A21] border border-white/10 p-5 text-slate-100 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  No se pudo reproducir el flujo
                </h3>
                <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">{errorMsg}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {playback.kind === 'channel' && (
                  <>
                    <button
                      type="button"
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
                )}
                <button
                  type="button"
                  onClick={openExternalVlc}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir en VLC / Externo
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

        {/* Top Control Bar Scrim */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 top-0 z-20 p-3 sm:p-4 bg-gradient-to-b from-black/85 via-black/40 to-transparent transition-opacity duration-200 ${
            showHud || activePopover !== 'none' ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {playback.channelNumber !== undefined && (
                <span className="font-mono text-sm font-semibold text-[var(--m3-accent)] tabular-nums shrink-0">
                  {String(playback.channelNumber).padStart(2, '0')}
                </span>
              )}
              <div className="min-w-0">
                <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate">
                  {playback.title}
                </h2>
                <p className="text-xs text-slate-300 truncate">
                  {currentEvent ? currentEvent.title : playback.subtitle || 'Transmisión en curso'}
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
                onClick={() => setShowStats((s) => !s)}
                title="Estadísticas del stream"
                aria-label="Estadísticas del stream"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  showStats ? 'bg-white/25 text-white' : 'text-slate-200 hover:bg-white/15'
                }`}
              >
                <Activity className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onToggleMinimize}
                title="Mini reproductor"
                aria-label="Minimizar reproductor"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
              >
                <Minimize className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleClosePlayer}
                title="Cerrar reproductor"
                aria-label="Cerrar reproductor"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Control Bar Scrim */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 p-3 sm:p-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
            showHud || activePopover !== 'none' ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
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
                type="button"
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

              <div className="hidden sm:flex items-center gap-1.5 ml-1">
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
                  className="w-20 accent-[var(--m3-accent)] h-1 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5">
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
                onClick={() => setActivePopover((p) => (p === 'tracks' ? 'none' : 'tracks'))}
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
                onClick={() => setActivePopover((p) => (p === 'sleep' ? 'none' : 'sleep'))}
                title="Temporizador de apagado"
                aria-label="Temporizador de apagado"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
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
                title={`Relación de aspecto: ${aspectMode}`}
                aria-label="Cambiar ajuste de pantalla"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {!useNativeExo &&
                typeof document !== 'undefined' &&
                document.pictureInPictureEnabled && (
                  <button
                    type="button"
                    onClick={togglePiP}
                    title="Picture-in-Picture"
                    aria-label="Modo ventana flotante"
                    className="min-w-[40px] min-h-[40px] rounded-xl text-slate-200 hover:bg-white/15 flex items-center justify-center"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="min-w-[44px] min-h-[44px] rounded-xl text-white hover:bg-white/15 flex items-center justify-center"
              >
                <Maximize className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Popover Panels inside Player */}
        {activePopover !== 'none' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-20 right-3 sm:right-4 z-30 w-72 max-h-72 overflow-y-auto rounded-2xl bg-[#171A21]/95 backdrop-blur-xl border border-white/15 p-3 text-slate-100 shadow-2xl"
          >
            {activePopover === 'channels' && (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-400 px-2 pb-1">
                  Cambio rápido de canal
                </p>
                {channels.slice(0, 60).map((ch) => (
                  <button
                    key={ch.uuid}
                    type="button"
                    onClick={() => {
                      onSelectChannel(ch);
                      setActivePopover('none');
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-xs transition-colors ${
                      ch.uuid === playback.channelUuid
                        ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                        : 'hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <span className="font-mono tabular-nums opacity-80 w-7">
                      {ch.number}
                    </span>
                    <span className="truncate flex-1">{ch.name}</span>
                  </button>
                ))}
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
                    <p className="text-slate-400">Sin subtítulos disponibles en este stream</p>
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
                    <p className="font-semibold text-slate-400 mb-1.5">Perfil TVHeadend</p>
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
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copiada' : 'URL'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
