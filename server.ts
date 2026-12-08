import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ALLOW_LOCAL_LAN_TVH = process.env.ALLOW_LOCAL_LAN_TVH === 'true';

const ALLOWED_API_PATHS = new Set<string>([
  '/api/serverinfo',
  '/api/channel/grid',
  '/api/channeltag/grid',
  '/api/epg/events/grid',
  '/api/epg/content_type/list',
  '/api/dvr/entry/grid_upcoming',
  '/api/dvr/entry/grid_finished',
  '/api/dvr/entry/grid_failed',
  '/api/dvr/entry/create',
  '/api/dvr/entry/create_by_event',
  '/api/dvr/entry/stop',
  '/api/dvr/entry/cancel',
  '/api/dvr/entry/remove',
  '/api/dvr/autorec/grid',
  '/api/dvr/autorec/create_by_series',
  '/api/dvr/config/grid',
  '/api/status/inputs',
  '/api/status/connections',
  '/api/status/subscriptions',
  '/api/profile/list',
]);

const ALLOWED_PATH_PREFIXES = [
  '/stream/channel/',
  '/stream/channelid/',
  '/dvrfile/',
  '/imagecache/',
  '/playlist/',
];

function isLoopbackOrMetadataIP(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (clean === '::1' || clean === '::' || clean === '0.0.0.0') return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 127) return true; // 127.0.0.0/8
    if (parts[0] === 0) return true; // 0.0.0.0/8
    if (parts[0] === 169 && parts[1] === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower.startsWith('fe80:') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
  }
  return false;
}

function isPrivateLanIP(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10) return true; // 10.0.0.0/8
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return true; // 192.168.0.0/16
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT 100.64.0.0/10
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
  }
  return false;
}

async function validateServerBaseUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; reason: string; code: number }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'La URL del servidor no es válida.', code: 400 };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Solo se permiten conexiones HTTP o HTTPS.', code: 400 };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === 'metadata.google.internal' || host.endsWith('.internal')) {
    if (!ALLOW_LOCAL_LAN_TVH || host === 'metadata.google.internal' || host.endsWith('.internal')) {
      return {
        ok: false,
        reason: 'Dirección local o de metadatos bloqueada en el proxy en la nube. Usa Modo Directo en tu red local o un túnel HTTPS.',
        code: 400,
      };
    }
  }

  if (net.isIP(host)) {
    if (isLoopbackOrMetadataIP(host)) {
      return { ok: false, reason: 'Dirección loopback o de metadatos no permitida.', code: 400 };
    }
    if (isPrivateLanIP(host) && !ALLOW_LOCAL_LAN_TVH) {
      return {
        ok: false,
        reason:
          'Este proxy está en la nube y no puede acceder a IPs privadas de tu casa (192.168.x.x). Cambia a "Modo Directo (Wi-Fi / APK)" en Ajustes con el APK en tu Wi-Fi, usa Tailscale/Cloudflare Tunnel HTTPS, o ejecuta el servidor en tu red local con ALLOW_LOCAL_LAN_TVH=true.',
        code: 400,
      };
    }
  } else {
    try {
      const resolved = await dns.lookup(host, { all: true });
      for (const entry of resolved) {
        if (isLoopbackOrMetadataIP(entry.address)) {
          return { ok: false, reason: 'El dominio resuelve a una dirección no permitida.', code: 400 };
        }
        if (isPrivateLanIP(entry.address) && !ALLOW_LOCAL_LAN_TVH) {
          return {
            ok: false,
            reason:
              'El dominio resuelve a una IP privada de red local. Usa Modo Directo en tu Wi-Fi con el APK o un túnel público HTTPS.',
            code: 400,
          };
        }
      }
    } catch {
      return { ok: false, reason: `No se pudo resolver el host "${host}".`, code: 400 };
    }
  }

  return { ok: true, url: parsed };
}

function isAllowedTvhPath(tvhPath: string): boolean {
  if (!tvhPath.startsWith('/') || tvhPath.includes('..') || tvhPath.includes('//')) {
    return false;
  }
  const [pathname] = tvhPath.split('?');
  if (ALLOWED_API_PATHS.has(pathname)) return true;
  return ALLOWED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function parseDigestHeader(header: string): Record<string, string> {
  const result: Record<string, string> = {};
  const cleaned = header.replace(/^Digest\s+/i, '');
  const regex = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|([^,\s]+))/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    result[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return result;
}

function hashDigest(algorithm: string, data: string): string {
  const alg = algorithm.toUpperCase().startsWith('SHA-256') ? 'sha256' : 'md5';
  return crypto.createHash(alg).update(data).digest('hex');
}

function buildDigestAuthorization(
  method: string,
  uri: string,
  username: string,
  password: string,
  challengeHeader: string
): string | null {
  const params = parseDigestHeader(challengeHeader);
  if (!params.realm || !params.nonce) return null;

  const algorithm = params.algorithm || 'MD5';
  const cnonce = crypto.randomBytes(8).toString('hex');
  const nc = '00000001';
  const qopList = (params.qop || '').split(',').map((q) => q.trim());
  const qop = qopList.includes('auth') ? 'auth' : qopList[0] || '';

  let ha1 = hashDigest(algorithm, `${username}:${params.realm}:${password}`);
  if (algorithm.toUpperCase().endsWith('-SESS')) {
    ha1 = hashDigest(algorithm, `${ha1}:${params.nonce}:${cnonce}`);
  }
  const ha2 = hashDigest(algorithm, `${method}:${uri}`);

  const responseHash = qop
    ? hashDigest(algorithm, `${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hashDigest(algorithm, `${ha1}:${params.nonce}:${ha2}`);

  const parts = [
    `username="${username}"`,
    `realm="${params.realm}"`,
    `nonce="${params.nonce}"`,
    `uri="${uri}"`,
    `response="${responseHash}"`,
  ];
  if (params.opaque) parts.push(`opaque="${params.opaque}"`);
  if (params.algorithm) parts.push(`algorithm=${params.algorithm}`);
  if (qop) {
    parts.push(`qop=${qop}`);
    parts.push(`nc=${nc}`);
    parts.push(`cnonce="${cnonce}"`);
  }

  return `Digest ${parts.join(', ')}`;
}

async function fetchWithTvhAuth(
  targetUrl: URL,
  options: {
    method?: string;
    body?: string;
    contentType?: string;
    username?: string;
    password?: string;
    range?: string;
    signal?: AbortSignal;
  }
): Promise<globalThis.Response> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {};
  if (options.contentType) headers['Content-Type'] = options.contentType;
  if (options.range) headers['Range'] = options.range;

  const hasCreds = Boolean(options.username);
  if (hasCreds) {
    const basic = Buffer.from(`${options.username}:${options.password ?? ''}`).toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
  }

  let response = await fetch(targetUrl.toString(), {
    method,
    headers,
    body: options.body,
    signal: options.signal,
  });

  if (response.status === 401 && hasCreds) {
    const wwwAuth = response.headers.get('www-authenticate') || '';
    if (/^Digest\s+/i.test(wwwAuth)) {
      const uri = `${targetUrl.pathname}${targetUrl.search}`;
      const digestHeader = buildDigestAuthorization(
        method,
        uri,
        options.username ?? '',
        options.password ?? '',
        wwwAuth
      );
      if (digestHeader) {
        const retryHeaders = { ...headers, Authorization: digestHeader };
        response = await fetch(targetUrl.toString(), {
          method,
          headers: retryHeaders,
          body: options.body,
          signal: options.signal,
        });
      }
    }
  }

  return response;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, localLanEnabled: ALLOW_LOCAL_LAN_TVH });
  });

  // TVHeadend JSON API Proxy
  app.post('/api/tvh/proxy', async (req: Request, res: Response) => {
    const { serverUrl, username, password, path: tvhPath, method, params } = req.body ?? {};
    if (typeof serverUrl !== 'string' || typeof tvhPath !== 'string') {
      res.status(400).json({ error: 'Faltan parámetros serverUrl o path.' });
      return;
    }

    if (!isAllowedTvhPath(tvhPath)) {
      res.status(400).json({ error: 'Endpoint de TVHeadend no permitido.' });
      return;
    }

    const validation = await validateServerBaseUrl(serverUrl);
    if (!validation.ok) {
      res.status(validation.code).json({ error: validation.reason });
      return;
    }

    const target = new URL(tvhPath, validation.url);
    const httpMethod = method === 'POST' ? 'POST' : 'GET';
    let encodedBody: string | undefined;

    if (params && typeof params === 'object') {
      const usp = new URLSearchParams();
      for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
        if (v !== undefined && v !== null) {
          usp.append(k, String(v));
        }
      }
      if (httpMethod === 'GET') {
        usp.forEach((v, k) => target.searchParams.set(k, v));
      } else {
        encodedBody = usp.toString();
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      const upstream = await fetchWithTvhAuth(target, {
        method: httpMethod,
        body: encodedBody,
        contentType: encodedBody ? 'application/x-www-form-urlencoded; charset=UTF-8' : undefined,
        username: typeof username === 'string' ? username : undefined,
        password: typeof password === 'string' ? password : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      const contentType = upstream.headers.get('content-type') || 'application/json';
      const rawText = await upstream.text();

      if (!upstream.ok) {
        res.status(400).json({
          error:
            upstream.status === 401
              ? 'Credenciales incorrectas en TVHeadend (401).'
              : `TVHeadend respondió con error ${upstream.status}.`,
        });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.status(200).send(rawText);
    } catch (err) {
      clearTimeout(timeout);
      const message = err instanceof Error && err.name === 'AbortError'
        ? 'Tiempo de espera agotado al conectar con TVHeadend.'
        : 'No se pudo establecer conexión con el servidor TVHeadend.';
      res.status(400).json({ error: message });
    }
  });

  // TVHeadend Live Stream / DVR / Image Cache Proxy
  app.get('/api/tvh/stream', async (req: Request, res: Response) => {
    const serverUrl = typeof req.query.serverUrl === 'string' ? req.query.serverUrl : '';
    const tvhPath = typeof req.query.path === 'string' ? req.query.path : '';
    const username = typeof req.query.username === 'string' ? req.query.username : '';
    const password = typeof req.query.password === 'string' ? req.query.password : '';

    if (!serverUrl || !tvhPath || !isAllowedTvhPath(tvhPath)) {
      res.status(400).json({ error: 'Solicitud de stream inválida.' });
      return;
    }

    const validation = await validateServerBaseUrl(serverUrl);
    if (!validation.ok) {
      res.status(validation.code).json({ error: validation.reason });
      return;
    }

    const target = new URL(tvhPath, validation.url);
    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    try {
      const upstream = await fetchWithTvhAuth(target, {
        method: 'GET',
        username: username || undefined,
        password: password || undefined,
        range: typeof req.headers.range === 'string' ? req.headers.range : undefined,
        signal: controller.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      res.status(upstream.status);
      const passthroughHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control'];
      for (const h of passthroughHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Stream interrumpido o inaccesible.' });
      }
    }
  });

  // Public M3U / Playlist Fetcher (SSRF-validated)
  app.post('/api/m3u/fetch', async (req: Request, res: Response) => {
    const { url } = req.body ?? {};
    if (typeof url !== 'string') {
      res.status(400).json({ error: 'URL de lista M3U inválida.' });
      return;
    }

    const validation = await validateServerBaseUrl(url);
    if (!validation.ok) {
      res.status(validation.code).json({ error: validation.reason });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const upstream = await fetch(validation.url.toString(), { signal: controller.signal });
      clearTimeout(timeout);
      if (!upstream.ok) {
        res.status(400).json({ error: `No se pudo descargar la lista (${upstream.status}).` });
        return;
      }
      const text = await upstream.text();
      res.type('text/plain; charset=utf-8').send(text);
    } catch {
      clearTimeout(timeout);
      res.status(400).json({ error: 'No se pudo descargar la lista M3U.' });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TeloTV server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
