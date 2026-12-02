import type { TvhChannel, TvhChannelTag } from '../types/tvh';

export function parseM3uPlaylist(rawText: string): {
  channels: TvhChannel[];
  tags: TvhChannelTag[];
} {
  const lines = rawText.split(/\r?\n/);
  const channels: TvhChannel[] = [];
  const tagMap = new Map<string, TvhChannelTag>();

  let currentMeta: {
    name: string;
    number: number;
    logo?: string;
    group?: string;
    tvgId?: string;
  } | null = null;

  let autoNumber = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const namePart = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : `Canal ${autoNumber}`;
      const attrPart = commaIdx !== -1 ? line.slice(8, commaIdx) : line.slice(8);

      const getAttr = (key: string): string | undefined => {
        const match = attrPart.match(new RegExp(`${key}="([^"]*)"`, 'i'));
        return match?.[1]?.trim() || undefined;
      };

      const chNumRaw = getAttr('tvg-chno') || getAttr('channel-number');
      const parsedNum = chNumRaw ? Number.parseInt(chNumRaw, 10) : NaN;
      const number = Number.isFinite(parsedNum) ? parsedNum : autoNumber++;
      const group = getAttr('group-title') || 'General';
      const logo = getAttr('tvg-logo');
      const tvgId = getAttr('tvg-id');

      currentMeta = {
        name: namePart || `Canal ${number}`,
        number,
        logo,
        group,
        tvgId,
      };
    } else if (!line.startsWith('#')) {
      if (/^https?:\/\//i.test(line)) {
        const meta = currentMeta ?? {
          name: `Canal ${autoNumber}`,
          number: autoNumber++,
          group: 'General',
        };
        const tagId = `tag-${(meta.group || 'General').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        if (!tagMap.has(tagId)) {
          tagMap.set(tagId, {
            uuid: tagId,
            name: meta.group || 'General',
            index: tagMap.size,
          });
        }

        channels.push({
          uuid: meta.tvgId || `m3u-${channels.length + 1}`,
          name: meta.name,
          number: meta.number,
          icon: meta.logo,
          tags: [tagId],
          directStreamUrl: line,
          groupTitle: meta.group,
          enabled: true,
        });
      }
      currentMeta = null;
    }
  }

  return {
    channels: channels.sort((a, b) => a.number - b.number),
    tags: Array.from(tagMap.values()),
  };
}

export async function fetchM3uFromUrl(url: string): Promise<{
  channels: TvhChannel[];
  tags: TvhChannelTag[];
}> {
  const res = await fetch('/api/m3u/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'No se pudo cargar la lista M3U.');
  }
  const text = await res.text();
  return parseM3uPlaylist(text);
}
