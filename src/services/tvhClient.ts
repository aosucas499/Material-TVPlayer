import type {
  TvhAutoRec,
  TvhChannel,
  TvhChannelTag,
  TvhConnectionStatus,
  TvhDvrEntry,
  TvhEpgEvent,
  TvhInputStatus,
  TvhServerInfo,
  TvhServerProfile,
} from '../types/tvh';

interface GridResponse<T> {
  entries: T[];
  total: number;
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

async function callTvhApi<T>(
  profile: TvhServerProfile,
  path: string,
  params?: Record<string, string | number | boolean>,
  method: 'GET' | 'POST' = 'GET'
): Promise<T> {
  const baseUrl = normalizeBaseUrl(profile.serverUrl);

  if (profile.mode === 'direct') {
    const target = new URL(path, `${baseUrl}/`);
    let body: string | undefined;
    const headers: Record<string, string> = {};

    if (params) {
      const usp = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        usp.append(k, String(v));
      }
      if (method === 'GET') {
        usp.forEach((v, k) => target.searchParams.set(k, v));
      } else {
        body = usp.toString();
        headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      }
    }

    if (profile.username) {
      const auth = btoa(`${profile.username}:${profile.password}`);
      headers['Authorization'] = `Basic ${auth}`;
    }

    const res = await fetch(target.toString(), { method, headers, body });
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? 'Credenciales incorrectas (401).'
          : `Error HTTP ${res.status} desde TVHeadend.`
      );
    }
    return (await res.json()) as T;
  }

  const res = await fetch('/api/tvh/proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      serverUrl: baseUrl,
      username: profile.username,
      password: profile.password,
      path,
      method,
      params,
    }),
  });

  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Respuesta inesperada del servidor TVHeadend.');
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string };
    throw new Error(errObj?.error || `Error ${res.status} al conectar con TVHeadend.`);
  }

  return parsed as T;
}

export function resolveTvhResourceUrl(
  profile: TvhServerProfile,
  resourcePath: string
): string {
  const baseUrl = normalizeBaseUrl(profile.serverUrl);
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;

  if (profile.mode === 'direct') {
    const url = new URL(cleanPath, `${baseUrl}/`);
    if (profile.username) {
      url.username = profile.username;
      url.password = profile.password;
    }
    return url.toString();
  }

  const usp = new URLSearchParams({
    serverUrl: baseUrl,
    path: cleanPath,
  });
  if (profile.username) usp.set('username', profile.username);
  if (profile.password) usp.set('password', profile.password);
  return `/api/tvh/stream?${usp.toString()}`;
}

export function buildChannelStreamUrl(
  profile: TvhServerProfile,
  channel: TvhChannel,
  overrideStreamProfile?: string
): { playUrl: string; rawUrl: string; mimeHint: 'hls' | 'mpegts' | 'native'; usedProfile: string } {
  if (channel.directStreamUrl) {
    const lower = channel.directStreamUrl.toLowerCase();
    const mimeHint = lower.includes('.m3u8') ? 'hls' : lower.includes('.ts') ? 'mpegts' : 'native';
    return {
      playUrl: channel.directStreamUrl,
      rawUrl: channel.directStreamUrl,
      mimeHint,
      usedProfile: 'direct',
    };
  }

  const streamProfile = overrideStreamProfile ?? profile.streamProfile ?? 'pass';
  const query = streamProfile ? `?profile=${encodeURIComponent(streamProfile)}` : '';
  const streamPath = `/stream/channel/${encodeURIComponent(channel.uuid)}${query}`;

  const baseUrl = normalizeBaseUrl(profile.serverUrl);
  const rawUrlObj = new URL(streamPath, `${baseUrl}/`);
  if (profile.username) {
    rawUrlObj.username = profile.username;
    rawUrlObj.password = profile.password;
  }

  const lowerProfile = streamProfile.toLowerCase();
  const mimeHint: 'hls' | 'mpegts' | 'native' =
    lowerProfile.includes('hls')
      ? 'hls'
      : lowerProfile.includes('matroska') || lowerProfile.includes('webm') || lowerProfile.includes('mp4')
      ? 'native'
      : 'mpegts';

  return {
    playUrl: resolveTvhResourceUrl(profile, streamPath),
    rawUrl: rawUrlObj.toString(),
    mimeHint,
    usedProfile: streamProfile || 'default',
  };
}

export function buildDvrStreamUrl(
  profile: TvhServerProfile,
  dvrUuid: string
): { playUrl: string; rawUrl: string } {
  const streamPath = `/stream/dvrfile/${encodeURIComponent(dvrUuid)}`;
  const baseUrl = normalizeBaseUrl(profile.serverUrl);
  const rawUrlObj = new URL(streamPath, `${baseUrl}/`);
  if (profile.username) {
    rawUrlObj.username = profile.username;
    rawUrlObj.password = profile.password;
  }
  return {
    playUrl: resolveTvhResourceUrl(profile, streamPath),
    rawUrl: rawUrlObj.toString(),
  };
}

export function buildChannelIconUrl(profile: TvhServerProfile, icon?: string): string | undefined {
  if (!icon) return undefined;
  if (/^https?:\/\//i.test(icon)) return icon;
  const clean = icon.startsWith('/') ? icon : `/${icon}`;
  return resolveTvhResourceUrl(profile, clean);
}

export async function fetchServerInfo(profile: TvhServerProfile): Promise<TvhServerInfo> {
  return callTvhApi<TvhServerInfo>(profile, '/api/serverinfo');
}

export async function fetchChannelTags(profile: TvhServerProfile): Promise<TvhChannelTag[]> {
  const data = await callTvhApi<GridResponse<TvhChannelTag>>(profile, '/api/channeltag/grid', {
    limit: 200,
    sort: 'index',
    dir: 'ASC',
  });
  return (data.entries || []).filter((t) => !t.internal);
}

export async function fetchChannels(profile: TvhServerProfile): Promise<TvhChannel[]> {
  const data = await callTvhApi<GridResponse<TvhChannel>>(profile, '/api/channel/grid', {
    limit: 1000,
    sort: 'number',
    dir: 'ASC',
  });
  return (data.entries || []).filter((c) => c.enabled !== false);
}

export async function fetchEpgEvents(
  profile: TvhServerProfile,
  limit = 600,
  channelUuid?: string
): Promise<TvhEpgEvent[]> {
  const params: Record<string, string | number | boolean> = {
    limit,
    mode: 'now',
  };
  if (channelUuid) {
    params.channel = channelUuid;
    delete params.mode;
  }
  const data = await callTvhApi<GridResponse<TvhEpgEvent>>(profile, '/api/epg/events/grid', params);
  return data.entries || [];
}

export async function fetchEpgGrid(
  profile: TvhServerProfile,
  limit = 1200
): Promise<TvhEpgEvent[]> {
  const data = await callTvhApi<GridResponse<TvhEpgEvent>>(profile, '/api/epg/events/grid', {
    limit,
    start: 0,
  });
  return data.entries || [];
}

export async function fetchDvrEntries(
  profile: TvhServerProfile,
  kind: 'upcoming' | 'finished' | 'failed'
): Promise<TvhDvrEntry[]> {
  const path =
    kind === 'upcoming'
      ? '/api/dvr/entry/grid_upcoming'
      : kind === 'finished'
      ? '/api/dvr/entry/grid_finished'
      : '/api/dvr/entry/grid_failed';
  const data = await callTvhApi<GridResponse<TvhDvrEntry>>(profile, path, {
    limit: 250,
    sort: 'start',
    dir: kind === 'finished' ? 'DESC' : 'ASC',
  });
  return data.entries || [];
}

export async function fetchAutoRecs(profile: TvhServerProfile): Promise<TvhAutoRec[]> {
  const data = await callTvhApi<GridResponse<TvhAutoRec>>(profile, '/api/dvr/autorec/grid', {
    limit: 200,
  });
  return data.entries || [];
}

export async function scheduleRecordingByEvent(
  profile: TvhServerProfile,
  eventId: number
): Promise<void> {
  await callTvhApi(
    profile,
    '/api/dvr/entry/create_by_event',
    { event_id: eventId, config_uuid: '' },
    'POST'
  );
}

export async function scheduleManualRecording(
  profile: TvhServerProfile,
  payload: { channelUuid: string; title: string; startSec: number; stopSec: number; comment?: string }
): Promise<void> {
  const conf = JSON.stringify({
    enabled: true,
    start: payload.startSec,
    stop: payload.stopSec,
    channel: payload.channelUuid,
    title: { spa: payload.title, eng: payload.title },
    comment: payload.comment || 'Programado desde TeloTV',
  });
  await callTvhApi(profile, '/api/dvr/entry/create', { conf }, 'POST');
}

export async function cancelDvrEntry(profile: TvhServerProfile, uuid: string): Promise<void> {
  await callTvhApi(profile, '/api/dvr/entry/cancel', { uuid }, 'POST');
}

export async function removeDvrEntry(profile: TvhServerProfile, uuid: string): Promise<void> {
  await callTvhApi(profile, '/api/dvr/entry/remove', { uuid }, 'POST');
}

export async function fetchServerStatus(profile: TvhServerProfile): Promise<{
  inputs: TvhInputStatus[];
  connections: TvhConnectionStatus[];
}> {
  const [inputsRes, connRes] = await Promise.all([
    callTvhApi<GridResponse<TvhInputStatus>>(profile, '/api/status/inputs', { limit: 100 }),
    callTvhApi<GridResponse<TvhConnectionStatus>>(profile, '/api/status/connections', { limit: 100 }),
  ]);
  return {
    inputs: inputsRes.entries || [],
    connections: connRes.entries || [],
  };
}
