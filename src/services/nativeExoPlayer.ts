import type { StreamTrackItem } from '../types/tvh';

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
  }): Promise<void>;
  setBounds(options: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  }): Promise<void>;
  setThemeBackdrop(options: { color: string }): Promise<void>;
  setPaused(options: { paused: boolean }): Promise<void>;
  seekTo(options: { seconds: number }): Promise<void>;
  setVolume(options: { volume: number; muted: boolean }): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  setAspectMode(options: { mode: 'contain' | 'cover' | 'fill' }): Promise<void>;
  selectAudioTrack(options: { groupIndex: number; trackIndex: number }): Promise<void>;
  selectSubtitleTrack(options: { groupIndex: number; trackIndex: number }): Promise<void>;
  setFullscreen(options: { fullscreen: boolean }): Promise<void>;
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

  async setFullscreen(fullscreen: boolean): Promise<void> {
    const plugin = getNativePlugin();
    if (!plugin) return;
    await plugin.setFullscreen({ fullscreen });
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
      | 'playerError',
    cb: (data: T) => void
  ): Promise<ListenerHandle | null> {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await Promise.resolve(
      plugin.addListener(eventName, (payload) => cb(payload as T))
    );
  },
};
