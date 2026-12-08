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
import { buildClientDigestAuthorization } from './digestAuth';

interface GridResponse<T> {
  entries: T[];
  total: number;
}

interface CapacitorHttpResponse {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

interface CapacitorHttpPlugin {
  request: (options: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    data?: string;
    connectTimeout?: number;
    readTimeout?: number;
  }) => Promise<CapacitorHttpResponse>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    CapacitorHttp?: CapacitorHttpPlugin;
  };
}

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function getCapacitorHttpPlugin(): CapacitorHttpPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.CapacitorHttp ?? null;
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

export function isPrivateOrLocalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(normalizeBaseUrl(rawUrl));
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local')) return true;
    const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  } catch {
    return false;
  }
}

export function isHttpsBrowserBlockedTarget(rawUrl: string): boolean {
  if (typeof window === 'undefined' || isNativeCapacitor()) return false;
  const normalized = normalizeBaseUrl(rawUrl);
  return window.location.protocol === 'https:' && normalized.startsWith('http://');
}

function findHeaderIgnoreCase(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === target) return v;
  }
  return '';
}

function buildDirectNetworkDiagnostic(baseUrl: string): string {
  if (isNativeCapacitor()) {
    return `No se pudo alcanzar ${baseUrl}. Comprueba que el móvil esté en la misma red Wi-Fi que tu servidor TVHeadend, que la IP/puerto (ej. :9981) sean correctos y que no haya un firewall bloqueando el puerto.`;
  }
  if (isHttpsBrowserBlockedTarget(baseUrl)) {
    return `El navegador bloquea conexiones desde esta página HTTPS hacia la IP HTTP local (${baseUrl}) por seguridad de contenido mixto y CORS. Para conectar a tu TVHeadend local: usa el APK de TeloTV en tu Wi-Fi, ejecuta el servidor local con ALLOW_LOCAL_LAN_TVH=true, o usa un túnel HTTPS.`;
  }
  return `No se pudo conectar directamente con ${baseUrl}. TVHeadend puede estar bloqueando peticiones CORS del navegador (activa "*" en Configuration -> General -> Base -> HTTP CORS origin, o usa el modo Proxy / APK Android).`;
}

async function callDirectViaCapacitor<T>(
  nativeHttp: CapacitorHttpPlugin,
  target: URL,
  method: 'GET' | 'POST',
  body: string | undefined,
  username: string,
  password: string
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
  }
  const hasCreds = Boolean(username);
  if (hasCreds) {
    headers['Authorization'] = `Basic ${btoa(`${username}:${password}`)}`;
  }

  let res: CapacitorHttpResponse;
  try {
    res = await nativeHttp.request({
      url: target.toString(),
      method,
      headers,
      data: body,
      connectTimeout: 10000,
      readTimeout: 10000,
    });
  } catch {
    throw new Error(buildDirectNetworkDiagnostic(target.origin));
  }

  if (res.status === 401 && hasCreds) {
    const wwwAuth = findHeaderIgnoreCase(res.headers, 'www-authenticate');
    if (/^Digest\s+/i.test(wwwAuth)) {
      const uri = `${target.pathname}${target.search}`;
      const digest = await buildClientDigestAuthorization(method, uri, username, password, wwwAuth);
      if (digest) {
        try {
          res = await nativeHttp.request({
            url: target.toString(),
            method,
            headers: { ...headers, Authorization: digest },
            data: body,
            connectTimeout: 10000,
            readTimeout: 10000,
          });
        } catch {
          throw new Error(buildDirectNetworkDiagnostic(target.origin));
        }
      }
    }
  }

  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      res.status === 401
        ? 'Credenciales incorrectas en TVHeadend (401).'
        : `Error HTTP ${res.status} desde TVHeadend.`
    );
  }

  if (typeof res.data === 'string') {
    try {
      return JSON.parse(res.data) as T;
    } catch {
      throw new Error('Respuesta inesperada del servidor TVHeadend.');
    }
  }
  return res.data as T;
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

    const nativeHttp = getCapacitorHttpPlugin();
    if (nativeHttp) {
      return callDirectViaCapacitor<T>(
        nativeHttp,
        target,
        method,
        body,
        profile.username,
        profile.password
      );
    }

    if (profile.username) {
      const auth = btoa(`${profile.username}:${profile.password}`);
      headers['Authorization'] = `Basic ${auth}`;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);

    let res: Response;
    try {
      res = await fetch(target.toString(), {
        method,
        headers,
        body,
        signal: controller.signal,
      });
    } catch (err) {
      window.clearTimeout(timeout);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Tiempo de espera agotado al conectar con ${baseUrl}.`);
      }
      throw new Error(buildDirectNetworkDiagnostic(baseUrl));
    }
    window.clearTimeout(timeout);

    if (res.status === 401 && profile.username) {
      const wwwAuth = res.headers.get('www-authenticate') || '';
      if (/^Digest\s+/i.test(wwwAuth)) {
        const uri = `${target.pathname}${target.search}`;
        const digest = await buildClientDigestAuthorization(
          method,
          uri,
          profile.username,
          profile.password,
          wwwAuth
        );
        if (digest) {
          res = await fetch(target.toString(), {
            method,
            headers: { ...headers, Authorization: digest },
            body,
          });
        }
      }
    }

    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? 'Credenciales incorrectas (401).'
          : `Error HTTP ${res.status} desde TVHeadend.`
      );
    }
    return (await res.json()) as T;
  }

  let res: Response;
  try {
    res = await fetch('/api/tvh/proxy', {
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
  } catch {
    throw new Error(
      isNativeCapacitor()
        ? 'El modo Proxy HTTPS requiere un servidor backend. En el APK Android cambia el modo de conexión a "Directo (Wi-Fi local)".'
        : 'No se pudo contactar con el servidor proxy de TeloTV.'
    );
  }

  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      isNativeCapacitor()
        ? 'El modo Proxy no está disponible dentro del APK. Cambia el modo de conexión a "Directo (Wi-Fi local)".'
        : isPrivateOrLocalUrl(baseUrl)
        ? `El proxy en la nube no puede alcanzar la IP privada de tu casa (${baseUrl}). Prueba directamente desde el APK Android en tu Wi-Fi o usa un túnel HTTPS.`
        : `El servidor TVHeadend devolvió una respuesta no válida (HTTP ${res.status}). Verifica que la URL apunte a TVHeadend y no a una página web.`
    );
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string };
    throw new Error(errObj?.error || `Error ${res.status} al conectar con TVHeadend.`);
  }

  return parsed as T;
}

export function resolveTvhResourceUrl(
  profile: TvhServerProfile,
  resourcePath: string,
  omitAuthInUrl = false
): string {
  const baseUrl = normalizeBaseUrl(profile.serverUrl);
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;

  if (profile.mode === 'direct') {
    const url = new URL(cleanPath, `${baseUrl}/`);
    if (profile.username && !omitAuthInUrl) {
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

  const streamProfile = overrideStreamProfile ?? profile.streamProfile ?? 'matroska';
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
    playUrl: resolveTvhResourceUrl(profile, streamPath, isNativeCapacitor()),
    rawUrl: rawUrlObj.toString(),
    mimeHint,
    usedProfile: streamProfile || 'default',
  };
}

function normalizeDvrRelativePath(
  rawEntryUrl: string | undefined,
  stripTicket: boolean
): string | null {
  const trimmed = rawEntryUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, 'http://tvh.local/');
    if (parsed.origin !== 'http://tvh.local') return null;
    let pathname = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
    if (pathname.startsWith('/stream/dvrfile/')) {
      pathname = pathname.replace(/^\/stream/, '');
    }
    if (!pathname.startsWith('/dvrfile/')) return null;
    if (stripTicket) {
      parsed.searchParams.delete('ticket');
    }
    const qs = parsed.searchParams.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  } catch {
    return null;
  }
}

export function buildDvrStreamUrl(
  profile: TvhServerProfile,
  entryOrUuid: TvhDvrEntry | string
): {
  playUrl: string;
  rawUrl: string;
  fallbackPlayUrl?: string;
  fallbackRawUrl?: string;
} {
  const dvrUuid = typeof entryOrUuid === 'string' ? entryOrUuid : entryOrUuid.uuid;
  const entryUrl = typeof entryOrUuid === 'string' ? undefined : entryOrUuid.url;

  const canonicalPath = `/dvrfile/${encodeURIComponent(dvrUuid)}`;
  const hasCreds = Boolean(profile.username);
  const entryCleanPath = normalizeDvrRelativePath(entryUrl, hasCreds);
  const entryRawPath = normalizeDvrRelativePath(entryUrl, false);

  // When credentials are absent, a fresh entry ticket URL (if provided) may be required;
  // when credentials are present, prefer canonical /dvrfile/<uuid> to avoid expired-ticket 400s.
  const primaryPath =
    !hasCreds && entryRawPath ? entryRawPath : canonicalPath;
  const fallbackCandidate =
    primaryPath !== canonicalPath
      ? canonicalPath
      : entryCleanPath && entryCleanPath !== canonicalPath
      ? entryCleanPath
      : entryRawPath && entryRawPath !== canonicalPath
      ? entryRawPath
      : undefined;

  const baseUrl = normalizeBaseUrl(profile.serverUrl);
  const buildRaw = (path: string): string => {
    const url = new URL(path, `${baseUrl}/`);
    if (profile.username) {
      url.username = profile.username;
      url.password = profile.password;
    }
    return url.toString();
  };

  const omitAuth = isNativeCapacitor();
  return {
    playUrl: resolveTvhResourceUrl(profile, primaryPath, omitAuth),
    rawUrl: buildRaw(primaryPath),
    fallbackPlayUrl: fallbackCandidate
      ? resolveTvhResourceUrl(profile, fallbackCandidate, omitAuth)
      : undefined,
    fallbackRawUrl: fallbackCandidate ? buildRaw(fallbackCandidate) : undefined,
  };
}

export function pickChannelIconSource(iconPublicUrl?: string, icon?: string): string | undefined {
  const candidates = [iconPublicUrl, icon];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('picon://') || lower.startsWith('file://')) {
      continue;
    }
    return trimmed;
  }
  return undefined;
}

export function buildChannelIconUrl(
  profile: TvhServerProfile,
  icon?: string,
  omitAuthInUrl = false
): string | undefined {
  const trimmed = icon?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('picon://') || lower.startsWith('file://')) return undefined;
  if (/^(https?:\/\/|data:)/i.test(trimmed)) return trimmed;
  const clean = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return resolveTvhResourceUrl(profile, clean, omitAuthInUrl);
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
  limit = 1500
): Promise<TvhEpgEvent[]> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartSec = Math.floor(startOfToday.getTime() / 1000);
  const horizonSec = todayStartSec + 4 * 86400;
  const pageSize = Math.max(500, Math.min(2000, limit));
  const maxPages = 5;

  const [nowRes, firstPage] = await Promise.all([
    callTvhApi<GridResponse<TvhEpgEvent>>(profile, '/api/epg/events/grid', {
      limit: 1000,
      mode: 'now',
    }).catch(() => ({ entries: [], total: 0 })),
    callTvhApi<GridResponse<TvhEpgEvent>>(profile, '/api/epg/events/grid', {
      limit: pageSize,
      start: 0,
      sort: 'start',
      dir: 'ASC',
    }),
  ]);

  const byEventId = new Map<number, TvhEpgEvent>();
  const ingest = (entries: TvhEpgEvent[] | undefined) => {
    for (const ev of entries || []) {
      if (!ev || typeof ev.eventId !== 'number') continue;
      if (ev.stop <= todayStartSec) continue;
      if (ev.start > horizonSec) continue;
      byEventId.set(ev.eventId, ev);
    }
  };

  ingest(nowRes.entries);
  ingest(firstPage.entries);

  const total = typeof firstPage.total === 'number' ? firstPage.total : 0;
  let offset = (firstPage.entries || []).length;
  let page = 1;

  while (offset > 0 && offset < total && page < maxPages) {
    const lastInPrev = firstPage.entries?.[firstPage.entries.length - 1];
    if (page === 1 && lastInPrev && lastInPrev.start > horizonSec) {
      break;
    }

    const nextPage = await callTvhApi<GridResponse<TvhEpgEvent>>(
      profile,
      '/api/epg/events/grid',
      {
        limit: pageSize,
        start: offset,
        sort: 'start',
        dir: 'ASC',
      }
    ).catch(() => null);

    if (!nextPage || !nextPage.entries || nextPage.entries.length === 0) {
      break;
    }

    ingest(nextPage.entries);
    offset += nextPage.entries.length;
    page += 1;

    const lastEv = nextPage.entries[nextPage.entries.length - 1];
    if (lastEv && lastEv.start > horizonSec) {
      break;
    }
  }

  return Array.from(byEventId.values()).sort((a, b) => a.start - b.start);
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

export async function stopDvrEntry(profile: TvhServerProfile, uuid: string): Promise<void> {
  await callTvhApi(profile, '/api/dvr/entry/stop', { uuid }, 'POST');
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
