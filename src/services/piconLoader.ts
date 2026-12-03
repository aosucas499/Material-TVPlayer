import { isExoPlayerAvailable, nativeExoPlayer } from './nativeExoPlayer';
import { buildChannelIconUrl, pickChannelIconSource } from './tvhClient';
import type { TvhChannel, TvhServerProfile } from '../types/tvh';

const piconCache = new Map<string, string>();
const failedCache = new Set<string>();
const inflightRequests = new Map<string, Promise<string | undefined>>();

const MAX_CONCURRENT_NATIVE_ICON_FETCHES = 4;
let activeCount = 0;
const waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeCount < MAX_CONCURRENT_NATIVE_ICON_FETCHES) {
    activeCount++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeCount++;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export function clearPiconCache(): void {
  piconCache.clear();
  failedCache.clear();
}

export function getChannelIconRawSource(channel: TvhChannel): string | undefined {
  return pickChannelIconSource(channel.icon_public_url, channel.icon);
}

export function getDirectRenderableIconUrl(
  profile: TvhServerProfile | null | undefined,
  channel: TvhChannel
): string | undefined {
  const source = getChannelIconRawSource(channel);
  if (!source) return undefined;
  if (!profile) {
    return /^(https?:\/\/|data:)/i.test(source) ? source : undefined;
  }
  // In native APK Direct mode we must fetch via OkHttp Digest/Basic bridge rather than bare <img> URL
  if (isExoPlayerAvailable() && profile.mode === 'direct') {
    const cleanUrl = buildChannelIconUrl(profile, source, true);
    if (!cleanUrl) return undefined;
    return piconCache.get(`${profile.id}::${cleanUrl}`);
  }
  return buildChannelIconUrl(profile, source, false);
}

export async function loadChannelPicon(
  profile: TvhServerProfile | null | undefined,
  channel: TvhChannel
): Promise<string | undefined> {
  const source = getChannelIconRawSource(channel);
  if (!source) return undefined;

  if (!profile) {
    return /^(https?:\/\/|data:)/i.test(source) ? source : undefined;
  }

  if (!(isExoPlayerAvailable() && profile.mode === 'direct')) {
    return buildChannelIconUrl(profile, source, false);
  }

  const cleanUrl = buildChannelIconUrl(profile, source, true);
  if (!cleanUrl) return undefined;

  const cacheKey = `${profile.id}::${cleanUrl}`;
  const cached = piconCache.get(cacheKey);
  if (cached) return cached;
  if (failedCache.has(cacheKey)) return undefined;

  const existingInflight = inflightRequests.get(cacheKey);
  if (existingInflight) return existingInflight;

  const promise = (async () => {
    await acquireSlot();
    try {
      const dataUrl = await nativeExoPlayer.fetchImage(
        cleanUrl,
        profile.username,
        profile.password
      );
      if (dataUrl) {
        piconCache.set(cacheKey, dataUrl);
        return dataUrl;
      }
      failedCache.add(cacheKey);
      return undefined;
    } catch {
      failedCache.add(cacheKey);
      return undefined;
    } finally {
      releaseSlot();
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, promise);
  return promise;
}
