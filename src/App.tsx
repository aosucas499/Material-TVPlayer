import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Download,
  Film,
  Server,
  Settings,
  Tv,
  WifiOff,
} from 'lucide-react';
import { ChannelListView } from './components/ChannelListView';
import { DvrRecordingsView } from './components/DvrRecordingsView';
import { EpgGuideView } from './components/EpgGuideView';
import { ModernPlayer, type PlayerMode } from './components/ModernPlayer';
import { ServerSettingsModal } from './components/ServerSettingsModal';
import { ServerStatusView } from './components/ServerStatusView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useTvDpadNavigation, useTvEnvironment } from './hooks/useTvNavigation';
import {
  isExoPlayerAvailable,
  nativeExoPlayer,
  type ExoRemoteKeyEvent,
} from './services/nativeExoPlayer';
import { fetchM3uFromUrl, parseM3uPlaylist } from './services/m3uParser';
import {
  buildChannelIconUrl,
  buildChannelStreamUrl,
  buildDvrStreamUrl,
  cancelDvrEntry,
  fetchAutoRecs,
  fetchChannels,
  fetchChannelTags,
  fetchDvrEntries,
  fetchEpgGrid,
  fetchServerInfo,
  fetchServerStatus,
  removeDvrEntry,
  scheduleManualRecording,
  scheduleRecordingByEvent,
  stopDvrEntry,
} from './services/tvhClient';
import type {
  AccentPalette,
  ActivePlayback,
  ExitBehavior,
  HardwareAccelMode,
  PlayerEngine,
  ThemeMode,
  TvhAutoRec,
  TvhChannel,
  TvhChannelTag,
  TvhConnectionStatus,
  TvhDvrEntry,
  TvhEpgEvent,
  TvhInputStatus,
  TvhServerInfo,
  TvhServerProfile,
} from './types/tvh';

type NavTab = 'channels' | 'epg' | 'dvr' | 'status' | 'settings';

const STORAGE_PROFILES_KEY = 'telotv_profiles_v1';
const STORAGE_ACTIVE_ID_KEY = 'telotv_active_profile_v1';
const STORAGE_FAVORITES_KEY = 'telotv_favorites_v1';
const STORAGE_THEME_KEY = 'telotv_theme_v1';
const STORAGE_ACCENT_KEY = 'telotv_accent_v1';

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const [activeTab, setActiveTab] = useState<NavTab>('channels');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });
  const [accent, setAccent] = useState<AccentPalette>(() => {
    const saved = localStorage.getItem(STORAGE_ACCENT_KEY);
    if (saved === 'indigo' || saved === 'amber' || saved === 'crimson') return saved;
    return 'teal';
  });

  const [profiles, setProfiles] = useState<TvhServerProfile[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
      return raw ? (JSON.parse(raw) as TvhServerProfile[]) : [];
    } catch {
      return [];
    }
  });

  const [activeProfileId, setActiveProfileId] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
  });

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId]
  );

  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_FAVORITES_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  const [channels, setChannels] = useState<TvhChannel[]>([]);
  const [tags, setTags] = useState<TvhChannelTag[]>([]);
  const [epgEvents, setEpgEvents] = useState<TvhEpgEvent[]>([]);
  const [dvrUpcoming, setDvrUpcoming] = useState<TvhDvrEntry[]>([]);
  const [dvrFinished, setDvrFinished] = useState<TvhDvrEntry[]>([]);
  const [dvrFailed, setDvrFailed] = useState<TvhDvrEntry[]>([]);
  const [autorecs, setAutorecs] = useState<TvhAutoRec[]>([]);
  const [serverInfo, setServerInfo] = useState<TvhServerInfo | null>(null);
  const [inputsStatus, setInputsStatus] = useState<TvhInputStatus[]>([]);
  const [connectionsStatus, setConnectionsStatus] = useState<TvhConnectionStatus[]>([]);

  const [isLoadingData, setIsLoadingData] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [playback, setPlayback] = useState<ActivePlayback | null>(null);
  const [playerMode, setPlayerMode] = useState<PlayerMode>('fullscreen');
  const [allowBackgroundAudio, setAllowBackgroundAudio] = useState(true);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [epgModalOpen, setEpgModalOpen] = useState(false);
  const [dvrModalOpen, setDvrModalOpen] = useState(false);
  const [playerUiOpen, setPlayerUiOpen] = useState(false);

  const { isTvMode, nativeIsTv, tvPreference, setTvPreference } = useTvEnvironment();

  const [bufferMs, setBufferMsState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('telotv_buffer_ms_v1');
      if (saved !== null) {
        const n = Number(saved);
        if (n === 0 || n === 1500 || n === 3000 || n === 5000) return n;
      }
    } catch {}
    return 0;
  });

  const [hardwareAcceleration, setHwAccelState] = useState<HardwareAccelMode>(() => {
    try {
      const saved = localStorage.getItem('telotv_hw_accel_v1');
      if (saved === 'automatic' || saved === 'enabled' || saved === 'disabled') return saved;
    } catch {}
    return 'automatic';
  });

  const [playerEngine, setPlayerEngineState] = useState<PlayerEngine>(() => {
    try {
      const saved = localStorage.getItem('telotv_player_engine_v1');
      if (saved === 'exoplayer' || saved === 'vlc') return saved;
      if (saved === 'web') {
        return isExoPlayerAvailable() ? 'exoplayer' : 'web';
      }
    } catch {}
    return isExoPlayerAvailable() ? 'exoplayer' : 'web';
  });

  const [exitBehavior, setExitBehaviorState] = useState<ExitBehavior>(() => {
    try {
      const saved = localStorage.getItem('telotv_exit_behavior_v1');
      if (saved === 'pip' || saved === 'background' || saved === 'stop') return saved;
    } catch {}
    return 'pip';
  });

  const setBufferMs = (ms: number) => {
    setBufferMsState(ms);
    try { localStorage.setItem('telotv_buffer_ms_v1', String(ms)); } catch {}
  };

  const setHardwareAcceleration = (val: HardwareAccelMode) => {
    setHwAccelState(val);
    try { localStorage.setItem('telotv_hw_accel_v1', val); } catch {}
  };

  const setPlayerEngine = (engine: PlayerEngine) => {
    setPlayerEngineState(engine);
    try { localStorage.setItem('telotv_player_engine_v1', engine); } catch {}
  };

  const setExitBehavior = (behavior: ExitBehavior) => {
    setExitBehaviorState(behavior);
    try { localStorage.setItem('telotv_exit_behavior_v1', behavior); } catch {}
  };

  useEffect(() => {
    try {
      if (nativeIsTv && !localStorage.getItem('telotv_exit_behavior_v1')) {
        setExitBehaviorState('stop');
      }
    } catch {}
  }, [nativeIsTv]);

  useEffect(() => {
    if (isExoPlayerAvailable()) {
      nativeExoPlayer.setExitBehavior(exitBehavior).catch(() => {});
    }
  }, [exitBehavior]);

  const isNativeExoFullscreen = Boolean(
    playback && playerMode === 'fullscreen' && isExoPlayerAvailable()
  );

  useTvDpadNavigation({
    enabled: isTvMode,
    suspendArrows: Boolean(playback && playerMode === 'fullscreen' && !playerUiOpen),
  });

  useEffect(() => {
    if (!isExoPlayerAvailable()) return;
    const overlayOpen = Boolean(
      showConnectModal ||
        epgModalOpen ||
        dvrModalOpen ||
        (playback && playerMode === 'fullscreen' && playerUiOpen)
    );
    nativeExoPlayer.setUiOverlayOpen(overlayOpen).catch(() => {});
  }, [showConnectModal, epgModalOpen, dvrModalOpen, playback, playerMode, playerUiOpen]);

  useEffect(() => {
    if (!isExoPlayerAvailable()) return;
    let active = true;
    let handle: { remove: () => Promise<void> | void } | null = null;

    nativeExoPlayer
      .addListener<ExoRemoteKeyEvent>('remoteKey', (data) => {
        if (!active) return;
        if (data.action === 'guide') {
          if (playback && playerMode === 'fullscreen') {
            nativeExoPlayer.setFullscreen(false).catch(() => {});
            nativeExoPlayer.stop().catch(() => {});
            setPlayback(null);
            setPlayerMode('fullscreen');
          }
          setShowConnectModal(false);
          setActiveTab('epg');
        } else if (data.action === 'back' && showConnectModal) {
          setShowConnectModal(false);
        }
      })
      .then((h) => {
        handle = h;
      });

    return () => {
      active = false;
      if (handle) Promise.resolve(handle.remove()).catch(() => {});
    };
  }, [playback, playerMode, showConnectModal]);

  useEffect(() => {
    if (!showConnectModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowConnectModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showConnectModal]);

  // Apply Material You theme & accent to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-accent', accent);
    localStorage.setItem(STORAGE_THEME_KEY, theme);
    localStorage.setItem(STORAGE_ACCENT_KEY, accent);
    if (isExoPlayerAvailable()) {
      nativeExoPlayer.setThemeBackdrop(theme === 'dark' ? '#0F1115' : '#F8FAFC').catch(() => {});
    }
  }, [theme, accent]);

  useEffect(() => {
    const root = document.documentElement;
    if (isNativeExoFullscreen) {
      root.classList.add('exo-native-active');
    } else {
      root.classList.remove('exo-native-active');
    }
    return () => {
      root.classList.remove('exo-native-active');
    };
  }, [isNativeExoFullscreen]);

  const loadServerData = useCallback(async (profile: TvhServerProfile) => {
    setIsLoadingData(true);
    setConnectionError(null);
    try {
      if (profile.mode === 'm3u' && profile.m3uUrl) {
        const parsed = await fetchM3uFromUrl(profile.m3uUrl);
        setChannels(parsed.channels);
        setTags(parsed.tags);
        setEpgEvents([]);
        setServerInfo(null);
        return;
      }

      const [info, chList, tagList, epgList] = await Promise.all([
        fetchServerInfo(profile),
        fetchChannels(profile),
        fetchChannelTags(profile),
        fetchEpgGrid(profile, 1500).catch(() => []),
      ]);
      setServerInfo(info);
      setChannels(chList);
      setTags(tagList);
      setEpgEvents(epgList);

      // Fetch DVR and status asynchronously
      Promise.all([
        fetchDvrEntries(profile, 'upcoming').catch(() => []),
        fetchDvrEntries(profile, 'finished').catch(() => []),
        fetchDvrEntries(profile, 'failed').catch(() => []),
        fetchAutoRecs(profile).catch(() => []),
        fetchServerStatus(profile).catch(() => ({ inputs: [], connections: [] })),
      ]).then(([up, fin, fail, auto, st]) => {
        setDvrUpcoming(up);
        setDvrFinished(fin);
        setDvrFailed(fail);
        setAutorecs(auto);
        setInputsStatus(st.inputs);
        setConnectionsStatus(st.connections);
      });
    } catch (err) {
      setConnectionError(
        err instanceof Error ? err.message : 'No se pudo cargar la programación del servidor.'
      );
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (activeProfile) {
      loadServerData(activeProfile);
    }
  }, [activeProfile, loadServerData]);

  // Now & Next EPG lookup maps
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [isRefreshingEpg, setIsRefreshingEpg] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshEpg = useCallback(async () => {
    if (!activeProfile || activeProfile.mode === 'm3u') return;
    setIsRefreshingEpg(true);
    try {
      const epgList = await fetchEpgGrid(activeProfile, 1500);
      setEpgEvents(epgList);
      setNowSec(Math.floor(Date.now() / 1000));
    } catch {
      // Keep existing EPG data if manual refresh fails
    } finally {
      setIsRefreshingEpg(false);
    }
  }, [activeProfile]);

  const { nowPlayingMap, nextPlayingMap } = useMemo(() => {
    const nowMap = new Map<string, TvhEpgEvent>();
    const nextMap = new Map<string, TvhEpgEvent>();

    for (const ev of epgEvents) {
      if (ev.stop <= nowSec) continue;
      if (ev.start <= nowSec && ev.stop > nowSec) {
        const existingNow = nowMap.get(ev.channelUuid);
        if (!existingNow || ev.start > existingNow.start) {
          nowMap.set(ev.channelUuid, ev);
        }
      } else if (ev.start > nowSec) {
        const existingNext = nextMap.get(ev.channelUuid);
        if (!existingNext || ev.start < existingNext.start) {
          nextMap.set(ev.channelUuid, ev);
        }
      }
    }
    return { nowPlayingMap: nowMap, nextPlayingMap: nextMap };
  }, [epgEvents, nowSec]);

  const handleSaveProfile = (profile: TvhServerProfile) => {
    setProfiles((prev) => {
      const idx = prev.findIndex((p) => p.id === profile.id);
      const next = idx >= 0 ? prev.map((p) => (p.id === profile.id ? profile : p)) : [...prev, profile];
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(next));
      return next;
    });
    setActiveProfileId(profile.id);
    localStorage.setItem(STORAGE_ACTIVE_ID_KEY, profile.id);
  };

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    localStorage.setItem(STORAGE_ACTIVE_ID_KEY, id);
  };

  const handleDeleteProfile = (id: string) => {
    setProfiles((prev) => {
      const next = prev.filter((p) => p.id !== id);
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(next));
      if (activeProfileId === id) {
        const fallback = next[0]?.id || null;
        setActiveProfileId(fallback);
        if (fallback) localStorage.setItem(STORAGE_ACTIVE_ID_KEY, fallback);
        else localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
      }
      return next;
    });
  };

  const handleToggleFavorite = (channelUuid: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(channelUuid)) next.delete(channelUuid);
      else next.add(channelUuid);
      localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(Array.from(next)));
      return next;
    });
  };

  const handlePlayChannel = (channel: TvhChannel, overrideProfile?: string) => {
    if (channel.directStreamUrl) {
      const lower = channel.directStreamUrl.toLowerCase();
      setPlayback({
        kind: 'channel',
        id: channel.uuid,
        channelUuid: channel.uuid,
        channelNumber: channel.number,
        title: channel.name,
        subtitle: channel.groupTitle,
        iconUrl: channel.icon_public_url || channel.icon,
        streamUrl: channel.directStreamUrl,
        rawStreamUrl: channel.directStreamUrl,
        mimeHint: lower.includes('.m3u8') ? 'hls' : lower.includes('.ts') ? 'mpegts' : 'native',
        isLive: true,
      });
      setPlayerMode('fullscreen');
      return;
    }

    if (!activeProfile) return;
    const { playUrl, rawUrl, mimeHint, usedProfile } = buildChannelStreamUrl(
      activeProfile,
      channel,
      overrideProfile
    );
    setPlayback({
      kind: 'channel',
      id: channel.uuid,
      channelUuid: channel.uuid,
      channelNumber: channel.number,
      title: channel.name,
      iconUrl: buildChannelIconUrl(activeProfile, channel.icon_public_url || channel.icon),
      streamUrl: playUrl,
      rawStreamUrl: rawUrl,
      username: activeProfile.username,
      password: activeProfile.password,
      mimeHint,
      isLive: true,
      profileUsed: usedProfile,
    });
    setPlayerMode('fullscreen');
  };

  const handleSwitchPlayerProfile = (profileName: string) => {
    if (!playback?.channelUuid) return;
    const ch = channels.find((c) => c.uuid === playback.channelUuid);
    if (ch) handlePlayChannel(ch, profileName);
  };

  const handlePlayRecording = (entry: TvhDvrEntry) => {
    if (!activeProfile) return;
    const { playUrl, rawUrl, fallbackPlayUrl, fallbackRawUrl } = buildDvrStreamUrl(
      activeProfile,
      entry
    );
    const title =
      entry.disp_title ||
      (typeof entry.title === 'string'
        ? entry.title
        : Object.values(entry.title || {})[0] || 'Grabación');
    const matchedChannel = channels.find((c) => c.uuid === entry.channel);
    const iconUrl = buildChannelIconUrl(
      activeProfile,
      entry.channel_icon || matchedChannel?.icon_public_url || matchedChannel?.icon
    );
    const fileHint = (entry.filename || entry.url || '').toLowerCase();
    const mimeHint = fileHint.endsWith('.ts') || fileHint.endsWith('.m2ts') ? 'mpegts' : 'native';

    setPlayback({
      kind: 'recording',
      id: entry.uuid,
      dvrUuid: entry.uuid,
      channelUuid: matchedChannel?.uuid,
      channelNumber: matchedChannel?.number,
      title,
      subtitle: entry.channelname,
      iconUrl,
      streamUrl: playUrl,
      rawStreamUrl: rawUrl,
      fallbackStreamUrl: fallbackPlayUrl,
      fallbackRawStreamUrl: fallbackRawUrl,
      username: activeProfile.username,
      password: activeProfile.password,
      mimeHint,
      isLive: false,
    });
    setPlayerMode('fullscreen');
  };

  const handlePlayRecordingExternal = async (
    entry: TvhDvrEntry
  ): Promise<'opened' | 'copied'> => {
    if (!activeProfile) return 'copied';
    const { rawUrl } = buildDvrStreamUrl(activeProfile, entry);
    const title =
      entry.disp_title ||
      (typeof entry.title === 'string'
        ? entry.title
        : Object.values(entry.title || {})[0] || 'Grabación');

    if (isExoPlayerAvailable()) {
      await nativeExoPlayer.openExternalVideo(rawUrl, title);
      return 'opened';
    }
    if (/android/i.test(navigator.userAgent)) {
      const stripped = rawUrl.replace(/^https?:\/\//i, '');
      const scheme = rawUrl.startsWith('https') ? 'https' : 'http';
      window.location.href = `intent://${stripped}#Intent;scheme=${scheme};type=video/*;end`;
      return 'opened';
    }
    await navigator.clipboard.writeText(rawUrl).catch(() => {});
    return 'copied';
  };

  const handleTestPublicStream = (url: string, title: string) => {
    const lower = url.toLowerCase();
    setPlayback({
      kind: 'custom',
      id: `test-${Date.now()}`,
      title,
      subtitle: 'Reproducción de prueba',
      streamUrl: url,
      rawStreamUrl: url,
      mimeHint: lower.includes('.m3u8') ? 'hls' : lower.includes('.ts') ? 'mpegts' : 'native',
      isLive: lower.includes('.m3u8'),
    });
    setPlayerMode('fullscreen');
  };

  const handleUploadM3uFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseM3uPlaylist(text);
    setChannels(parsed.channels);
    setTags(parsed.tags);
    setConnectionError(null);
  };

  const [isRefreshingDvr, setIsRefreshingDvr] = useState(false);

  const refreshDvr = async () => {
    if (!activeProfile || activeProfile.mode === 'm3u') return;
    setIsRefreshingDvr(true);
    try {
      const [up, fin, fail, auto] = await Promise.all([
        fetchDvrEntries(activeProfile, 'upcoming').catch(() => []),
        fetchDvrEntries(activeProfile, 'finished').catch(() => []),
        fetchDvrEntries(activeProfile, 'failed').catch(() => []),
        fetchAutoRecs(activeProfile).catch(() => []),
      ]);
      setDvrUpcoming(up);
      setDvrFinished(fin);
      setDvrFailed(fail);
      setAutorecs(auto);
    } finally {
      setIsRefreshingDvr(false);
    }
  };

  const refreshStatus = async () => {
    if (!activeProfile) return;
    const [info, st] = await Promise.all([
      fetchServerInfo(activeProfile).catch(() => null),
      fetchServerStatus(activeProfile).catch(() => ({ inputs: [], connections: [] })),
    ]);
    if (info) setServerInfo(info);
    setInputsStatus(st.inputs);
    setConnectionsStatus(st.connections);
  };

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'channels', label: 'Canales', icon: <Tv className="w-5 h-5" /> },
    { id: 'epg', label: 'Guía EPG', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'dvr', label: 'Grabaciones', icon: <Film className="w-5 h-5" /> },
    { id: 'status', label: 'Estado', icon: <Activity className="w-5 h-5" /> },
    { id: 'settings', label: 'Ajustes', icon: <Settings className="w-5 h-5" /> },
  ];

  const handleTabChange = (nextTab: NavTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'dvr' && activeProfile && activeProfile.mode !== 'm3u') {
      refreshDvr();
    }
  };

  return (
    <div
      className={`h-dvh w-full max-w-full overflow-hidden text-slate-900 dark:text-slate-100 ${
        isTvMode && !isNativeExoFullscreen ? 'tv-safe-shell flex gap-6' : 'flex flex-col'
      } ${
        isNativeExoFullscreen ? 'bg-transparent' : 'bg-slate-50 dark:bg-[#0F1115]'
      }`}
    >
      {/* Android TV 10-foot Left Sidebar Rail */}
      {isTvMode && (
        <aside
          aria-label="Navegación principal"
          className={`w-60 shrink-0 rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#14171E]/95 p-4 flex flex-col justify-between gap-4 h-full ${
            isNativeExoFullscreen ? 'hidden' : ''
          }`}
        >
          <div className="space-y-4">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleTabChange('channels');
              }}
              className="block px-3 py-1 font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
            >
              TeloTV
            </a>
            <nav className="flex flex-col gap-1.5">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-tv-autofocus={isActive ? 'true' : undefined}
                    onClick={() => handleTabChange(item.id)}
                    className={`min-h-[48px] px-4 rounded-2xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => setShowConnectModal(true)}
            className="min-h-[48px] px-4 rounded-2xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-900 dark:text-white text-sm font-semibold flex items-center gap-3 whitespace-nowrap"
          >
            <Server className="w-4 h-4 shrink-0 text-[var(--m3-accent)]" />
            <span className="truncate">{activeProfile ? activeProfile.name : 'Conectar'}</span>
          </button>
        </aside>
      )}

      {/* Three-Zone Fixed Top Bar (Desktop / Mobile) */}
      {!isTvMode && (
        <header
          className={`shrink-0 z-30 border-b border-slate-200 dark:border-white/10 pt-[env(safe-area-inset-top)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 ${
            isNativeExoFullscreen
              ? 'hidden'
              : 'bg-white/90 dark:bg-[#0F1115]/90 backdrop-blur-xl'
          }`}
        >
          <div className="h-14 flex items-center justify-between gap-4 md:gap-8">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleTabChange('channels');
              }}
              className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              TeloTV
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabChange(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    activeTab === item.id
                      ? 'text-slate-900 dark:text-white border-[var(--m3-accent)] font-semibold'
                      : 'border-transparent hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="flex items-center gap-2 shrink-0 min-w-0">
              {isInstallable && !isInstalled ? (
                <button
                  type="button"
                  onClick={install}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Instalar App
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowConnectModal(true)}
                  className="min-h-[38px] max-w-[180px] sm:max-w-[240px] px-3.5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Server className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeProfile ? activeProfile.name : 'Conectar'}</span>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main Scrollable Content Region */}
      <main
        className={
          isTvMode
            ? 'flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain py-1'
            : 'flex-1 min-w-0 min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y'
        }
      >
        <div
          className={
            isTvMode
              ? 'space-y-6 pb-4'
              : `w-full max-w-7xl mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 py-4 md:py-5 space-y-6 ${
                  playback && playerMode === 'audio' ? 'pb-24 md:pb-24' : 'pb-6 md:pb-8'
                }`
          }
        >
        {connectionError && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-600 dark:text-rose-300">
            <span className="min-w-0 break-words">{connectionError}</span>
            <button
              type="button"
              onClick={() => setShowConnectModal(true)}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold shrink-0 self-start sm:self-auto"
            >
              Revisar conexión
            </button>
          </div>
        )}

        {/* Active Player (Fullscreen or Compact Audio Bar) */}
        {playback && (
          <ModernPlayer
            profile={activeProfile}
            playback={playback}
            playerMode={playerMode}
            allowBackgroundAudio={allowBackgroundAudio}
            channels={channels}
            nowPlayingMap={nowPlayingMap}
            isTvMode={isTvMode}
            bufferMs={bufferMs}
            hardwareAcceleration={hardwareAcceleration}
            playerEngine={playerEngine}
            exitBehavior={exitBehavior}
            onChangePlayerEngine={setPlayerEngine}
            onHudVisibilityChange={setPlayerUiOpen}
            onSetMode={setPlayerMode}
            onToggleBackgroundAudio={() => setAllowBackgroundAudio((b) => !b)}
            onClose={() => {
              setPlayback(null);
              setPlayerMode('fullscreen');
            }}
            onSelectChannel={handlePlayChannel}
            onSwitchProfile={handleSwitchPlayerProfile}
          />
        )}

        <div className={isNativeExoFullscreen ? 'opacity-0 pointer-events-none' : 'min-w-0 max-w-full'}>
        {activeTab === 'channels' && (
          <ChannelListView
            profile={activeProfile}
            channels={channels}
            tags={tags}
            nowPlayingMap={nowPlayingMap}
            nextPlayingMap={nextPlayingMap}
            favorites={favorites}
            activeChannelUuid={playback?.channelUuid}
            isLoading={isLoadingData}
            onPlayChannel={handlePlayChannel}
            onToggleFavorite={handleToggleFavorite}
            onOpenConnect={() => setShowConnectModal(true)}
            onTestPublicStream={handleTestPublicStream}
            onUploadM3uFile={handleUploadM3uFile}
          />
        )}

        {activeTab === 'epg' && (
          <EpgGuideView
            profile={activeProfile}
            channels={channels}
            events={epgEvents}
            isLoading={isLoadingData || isRefreshingEpg}
            onRefreshEpg={activeProfile?.mode !== 'm3u' ? refreshEpg : undefined}
            onPlayChannel={handlePlayChannel}
            onModalOpenChange={setEpgModalOpen}
            onRecordEvent={async (eventId) => {
              if (!activeProfile) throw new Error('Conecta un servidor TVHeadend primero.');
              await scheduleRecordingByEvent(activeProfile, eventId);
              refreshDvr();
            }}
          />
        )}

        {activeTab === 'dvr' && (
          <DvrRecordingsView
            profile={activeProfile}
            upcoming={dvrUpcoming}
            finished={dvrFinished}
            failed={dvrFailed}
            autorecs={autorecs}
            channels={channels}
            isLoading={isLoadingData || isRefreshingDvr}
            onRefresh={refreshDvr}
            onPlayRecording={handlePlayRecording}
            onPlayExternal={handlePlayRecordingExternal}
            onModalOpenChange={setDvrModalOpen}
            onStopEntry={async (uuid) => {
              if (!activeProfile) return;
              await stopDvrEntry(activeProfile, uuid);
              await refreshDvr();
            }}
            onCancelEntry={async (uuid) => {
              if (!activeProfile) return;
              await cancelDvrEntry(activeProfile, uuid);
              await refreshDvr();
            }}
            onRemoveEntry={async (uuid) => {
              if (!activeProfile) return;
              await removeDvrEntry(activeProfile, uuid);
              await refreshDvr();
            }}
            onCreateManual={async (payload) => {
              if (!activeProfile) return;
              await scheduleManualRecording(activeProfile, payload);
              await refreshDvr();
            }}
          />
        )}

        {activeTab === 'status' && (
          <ServerStatusView
            serverInfo={serverInfo}
            inputs={inputsStatus}
            connections={connectionsStatus}
            isLoading={isLoadingData}
            onRefresh={refreshStatus}
          />
        )}

        {activeTab === 'settings' && (
          <ServerSettingsModal
            profiles={profiles}
            activeProfileId={activeProfileId}
            theme={theme}
            accent={accent}
            tvPreference={tvPreference}
            nativeIsTv={nativeIsTv}
            bufferMs={bufferMs}
            hardwareAcceleration={hardwareAcceleration}
            playerEngine={playerEngine}
            exitBehavior={exitBehavior}
            onChangeTheme={setTheme}
            onChangeAccent={setAccent}
            onChangeTvPreference={setTvPreference}
            onChangeBufferMs={setBufferMs}
            onChangeHardwareAcceleration={setHardwareAcceleration}
            onChangePlayerEngine={setPlayerEngine}
            onChangeExitBehavior={setExitBehavior}
            onSaveProfile={handleSaveProfile}
            onSelectProfile={handleSelectProfile}
            onDeleteProfile={handleDeleteProfile}
          />
        )}
        </div>
        </div>
      </main>

      {/* Mobile Anchored Bottom Navigation Bar */}
      {!isTvMode && !isNativeExoFullscreen && (
        <nav className="md:hidden shrink-0 z-40 bg-white/95 dark:bg-[#13161D]/95 backdrop-blur-xl border-t border-slate-200 dark:border-white/10 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
          <div className="h-14 grid grid-cols-5 items-center">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabChange(item.id)}
                  className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    isActive
                      ? 'text-[var(--m3-accent)] font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.icon}
                  <span className="text-[10px] tracking-tight truncate max-w-full px-1">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-4 md:bottom-5 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
          <WifiOff className="w-4 h-4" />
          Sin conexión a internet
        </div>
      )}

      {showConnectModal && (
        <ServerSettingsModal
          isModal
          profiles={profiles}
          activeProfileId={activeProfileId}
          theme={theme}
          accent={accent}
          tvPreference={tvPreference}
          nativeIsTv={nativeIsTv}
          bufferMs={bufferMs}
          hardwareAcceleration={hardwareAcceleration}
          playerEngine={playerEngine}
          exitBehavior={exitBehavior}
          onChangeTheme={setTheme}
          onChangeAccent={setAccent}
          onChangeTvPreference={setTvPreference}
          onChangeBufferMs={setBufferMs}
          onChangeHardwareAcceleration={setHardwareAcceleration}
          onChangePlayerEngine={setPlayerEngine}
          onChangeExitBehavior={setExitBehavior}
          onSaveProfile={handleSaveProfile}
          onSelectProfile={handleSelectProfile}
          onDeleteProfile={handleDeleteProfile}
          onClose={() => setShowConnectModal(false)}
        />
      )}
    </div>
  );
}
