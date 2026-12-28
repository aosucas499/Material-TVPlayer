import type { ExitBehavior, StreamTrackItem } from '../types/tvh';

export interface ExoStateEvent {
  state: 'idle' | 'buffering' | 'ready' | 'ended';
  isPlaying: boolean;
  durationSec: number;
}

export interface ExoPlayingEvent {
  isPlaying: boolean;
}

export interface ExoVideoSizeEvent {
  width: number;
  height: number;
}

export interface ExoTracksEvent {
  audioTracks: StreamTrackItem[];
  subtitleTracks: StreamTrackItem[];
}

export interface ExoStatsEvent {
  currentTimeSec: number;
  durationSec: number;
  bufferSeconds: number;
  bitrateKbps: number;
  droppedFrames: number;
  width?: number;
  height?: number;
  videoCodec?: string;
  audioCodec?: string;
}

export interface ExoErrorEvent {
  message: string;
  code: number;
  httpStatus?: number;
}

export interface ExoPipEvent {
  inPip: boolean;
}

export interface ExoSystemActionEvent {
  action: 'play' | 'pause' | 'stop' | 'backToAudio';
}

export interface ExoRemoteKeyEvent {
  action:
    | 'channelUp'
    | 'channelDown'
    | 'playPause'
    | 'play'
    | 'pause'
    | 'stop'
    | 'fastForward'
    | 'rewind'
    | 'guide'
    | 'info'
    | 'menu'
    | 'back';
}

export interface DeviceCapabilities {
  isTv: boolean;
  hasTouchscreen: boolean;
  isLeanback: boolean;
}

interface ListenerHandle {
  remove: () => Promise<void> | void;
}

interface TeloExoPlayerNativePlugin {
  play(options: {
    url: string;
    username?: string;
    password?: string;
    mimeHint?: string;
    volume?: number;
    isMuted?: boolean;
    forceCompatible?: boolean;
    engine?: 'exoplayer' | 'vlc';
    bufferMs?: number;
    hardwareAcceleration?: string;
    exitBehavior?: ExitBehavior;
  }): Promise<void>;
  setBounds(options: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  }): Promise<void>;
  setThemeBackdrop(options: { color: string }): Promise<void>;
  setAudioOnlyMode(options: { audioOnly: boolean; allowBackground: boolean }): Promise<void>;
  setExitBehavior(options: { behavior: ExitBehavior }): Promise<void>;
  setPipAllowed(options: { allowed: boolean }): Promise<void>;
  enterPip(): Promise<void>;
  setChannelMeta(options: { title: string; subtitle: string }): Promise<void>;
  fetchImage(options: {
    url: string;
    username?: string;
    password?: string;
  }): Promise<{ dataUrl: string }>;
  setPaused(options: { paused: boolean }): Promise<void>;
  seekTo(options: { seconds: number }): Promise<void>;
  setVolume(options: { volume: number; muted: boolean }): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  setAspectMode(options: { mode: 'contain' | 'cover' | 'fill' }): Promise<void>;
  selectAudioTrack(options: { groupIndex: number; trackIndex: number }): Promise<void>;
  selectSubtitleTrack(options: { groupIndex: number; trackIndex: number }): Promise<void>;
  setFullscreen(options: { fullscreen: boolean; orientation?: 'landscape' | 'portrait' | 'unspecified' }): Promise<void>;
  setOrientation(options: { mode: 'landscape' | 'portrait' | 'unspecified' }): Promise<void>;
  setScreenBrightness(options: { brightness: number }): Promise<void>;
  openExternalVideo(options: { url: string; title?: string }): Promise<void>;
  getDeviceCapabilities(): Promise<DeviceCapabilities>;
  setUiOverlayOpen(options: { open: boolean }): Promise<void>;
  setStatsEnabled(options: { enabled: boolean }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: string,
    listenerFunc: (data: unknown) => void
  ): Promise<ListenerHandle> | ListenerHandle;
}

function getNativePlugin(): TeloExoPlayerNativePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { TeloExoPlayer?: TeloExoPlayerNativePlugin };
    };
  }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.TeloExoPlayer ?? null;
}

export function isExoPlayerAvailable(): boolean {
  return getNativePlugin() !== null;
}

export const nativeExoPlayer = {
  async play(options: {
    url: string;
    username?: string;
    password?: string;
    mimeHint?: string;
    volume?: number;
    isMuted?: boolean;
    forceCompatible?: boolean;
    engine?: 'exoplayer' | 'vlc';
    bufferMs?: number;
    hardwareAcceleration?: string;
    exitBehavior?: ExitBehavior;
  }): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.play(options);
  },

  async setBounds(bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  }): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setBounds(bounds);
  },

  async setThemeBackdrop(color: string): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setThemeBackdrop({ color });
  },

  async setAudioOnlyMode(audioOnly: boolean, allowBackground: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setAudioOnlyMode({ audioOnly, allowBackground });
  },

  async setExitBehavior(behavior: ExitBehavior): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    try {
      await plugin.setExitBehavior({ behavior });
    } catch {
      // Ignore if running older native plugin
    }
  },

  async setPipAllowed(allowed: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setPipAllowed({ allowed });
  },

  async enterPip(): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.enterPip();
  },

  async setChannelMeta(title: string, subtitle: string): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setChannelMeta({ title, subtitle });
  },

  async fetchImage(
    url: string,
    username?: string,
    password?: string
  ): Promise<string | undefined> {
    const plugin = getNativePlugin();
    if (!plugin) return undefined;
    const res = await plugin.fetchImage({ url, username, password });
    return res?.dataUrl;
  },

  async setPaused(paused: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setPaused({ paused });
  },

  async seekTo(seconds: number): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.seekTo({ seconds });
  },

  async setVolume(volume: number, muted: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setVolume({ volume, muted });
  },

  async setPlaybackRate(rate: number): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setPlaybackRate({ rate });
  },

  async setAspectMode(mode: 'contain' | 'cover' | 'fill'): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setAspectMode({ mode });
  },

  async selectAudioTrack(groupIndex: number, trackIndex: number): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.selectAudioTrack({ groupIndex, trackIndex });
  },

  async selectSubtitleTrack(groupIndex: number, trackIndex: number): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.selectSubtitleTrack({ groupIndex, trackIndex });
  },

  async setFullscreen(
    fullscreen: boolean,
    orientation?: 'landscape' | 'portrait' | 'unspecified'
  ): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setFullscreen(
      orientation ? { fullscreen, orientation } : { fullscreen }
    );
  },

  async setOrientation(mode: 'landscape' | 'portrait' | 'unspecified'): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setOrientation({ mode });
  },

  async setScreenBrightness(brightness: number): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setScreenBrightness({ brightness });
  },

  async openExternalVideo(url: string, title?: string): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.openExternalVideo({ url, title });
  },

  async getDeviceCapabilities(): Promise<DeviceCapabilities> {
    const plugin = getNativePlugin();
    if (!plugin) {
      return { isTv: false, hasTouchscreen: true, isLeanback: false };
    }
    try {
      return await plugin.getDeviceCapabilities();
    } catch {
      return { isTv: false, hasTouchscreen: true, isLeanback: false };
    }
  },

  async setUiOverlayOpen(open: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    try {
      await plugin.setUiOverlayOpen({ open });
    } catch {
      // Ignore if running older native plugin
    }
  },

  async setStatsEnabled(enabled: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    try {
      await plugin.setStatsEnabled({ enabled });
    } catch {
      // Ignore if running older native plugin
    }
  },

  async stop(): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.stop();
  },

  async addListener<T>(
    eventName:
      | 'stateChanged'
      | 'playingChanged'
      | 'videoSize'
      | 'tracksChanged'
      | 'stats'
      | 'playerError'
      | 'pipChanged'
      | 'systemAction'
      | 'remoteKey',
    cb: (data: T) => void
  ): Promise<ListenerHandle | null> {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await Promise.resolve(
      plugin.addListener(eventName, (payload) => cb(payload as T))
    );
  },
};
