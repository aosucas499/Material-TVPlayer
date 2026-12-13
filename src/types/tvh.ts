export type ConnectionMode = 'proxy' | 'direct' | 'm3u';
export type AccentPalette = 'teal' | 'indigo' | 'amber' | 'crimson';
export type ThemeMode = 'dark' | 'light';

export interface TvhServerProfile {
  id: string;
  name: string;
  mode: ConnectionMode;
  serverUrl: string;
  username: string;
  password: string;
  streamProfile: string;
  m3uUrl?: string;
}

export interface TvhServerInfo {
  sw_version?: string;
  api_version?: number;
  name?: string;
  capabilities?: string[];
}

export interface TvhChannelTag {
  uuid: string;
  name: string;
  index?: number;
  icon?: string;
  internal?: boolean;
}

export interface TvhChannel {
  uuid: string;
  name: string;
  number: number;
  icon?: string;
  icon_public_url?: string;
  enabled?: boolean;
  tags?: string[];
  services?: string[];
  epgauto?: boolean;
  directStreamUrl?: string;
  groupTitle?: string;
}

export interface TvhEpgEvent {
  eventId: number;
  channelUuid: string;
  channelName: string;
  channelNumber?: number;
  channelIcon?: string;
  title: string;
  subtitle?: string;
  description?: string;
  summary?: string;
  start: number; // Unix seconds
  stop: number;  // Unix seconds
  genre?: number[];
  ageRating?: number;
  episodeNumber?: number;
  seasonNumber?: number;
  dvrUuid?: string;
  dvrState?: string;
}

export interface TvhDvrEntry {
  uuid: string;
  title: Record<string, string> | string;
  disp_title?: string;
  disp_subtitle?: string;
  disp_description?: string;
  channel: string;
  channelname: string;
  channel_icon?: string;
  start: number;
  stop: number;
  duration?: number;
  status?: string;
  sched_status?: string;
  errorcode?: number;
  errors?: number;
  filesize?: number;
  filename?: string;
  url?: string;
  comment?: string;
}

export interface TvhAutoRec {
  uuid: string;
  enabled: boolean;
  name: string;
  title?: string;
  channel?: string;
  comment?: string;
}

export interface TvhInputStatus {
  uuid: string;
  input: string;
  stream?: string;
  subs: number;
  weight: number;
  bps: number;
  snr?: number;
  signal?: number;
  ber?: number;
  unc?: number;
  snr_scale?: number;
  signal_scale?: number;
}

export interface TvhConnectionStatus {
  id: number;
  server: string;
  peer: string;
  user?: string;
  started: number;
  type: string;
}

export interface ActivePlayback {
  kind: 'channel' | 'recording' | 'custom';
  id: string;
  title: string;
  subtitle?: string;
  channelNumber?: number;
  iconUrl?: string;
  streamUrl: string;
  rawStreamUrl?: string;
  fallbackStreamUrl?: string;
  fallbackRawStreamUrl?: string;
  username?: string;
  password?: string;
  mimeHint?: 'hls' | 'mpegts' | 'native';
  isLive: boolean;
  channelUuid?: string;
  dvrUuid?: string;
  profileUsed?: string;
}

export interface StreamTrackItem {
  id: number;
  label: string;
  lang: string;
  active: boolean;
  groupIndex?: number;
  trackIndex?: number;
}

export type PlayerEngine = 'exoplayer' | 'vlc' | 'web';
export type HardwareAccelMode = 'automatic' | 'enabled' | 'disabled';
export type ExitBehavior = 'pip' | 'background' | 'stop';

export interface StreamTelemetry {
  engine: 'exoplayer' | 'vlc' | 'hls.js' | 'mpegts.js' | 'native' | 'idle';
  width: number;
  height: number;
  bitrateKbps: number;
  bufferSeconds: number;
  droppedFrames: number;
  videoCodec?: string;
  audioCodec?: string;
  audioTracks: StreamTrackItem[];
  subtitleTracks: StreamTrackItem[];
  qualityLevels: { id: number; label: string; height: number; bitrate: number; active: boolean }[];
}
