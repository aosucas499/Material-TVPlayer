import React, { useMemo, useState } from 'react';
import {
  Play,
  Radio,
  Search,
  Server,
  Smartphone,
  Star,
  Tv,
  Upload,
} from 'lucide-react';
import { buildChannelIconUrl } from '../services/tvhClient';
import type {
  TvhChannel,
  TvhChannelTag,
  TvhEpgEvent,
  TvhServerProfile,
} from '../types/tvh';

interface ChannelListViewProps {
  profile: TvhServerProfile | null;
  channels: TvhChannel[];
  tags: TvhChannelTag[];
  nowPlayingMap: Map<string, TvhEpgEvent>;
  nextPlayingMap: Map<string, TvhEpgEvent>;
  favorites: Set<string>;
  activeChannelUuid?: string;
  isLoading: boolean;
  onPlayChannel: (channel: TvhChannel) => void;
  onToggleFavorite: (channelUuid: string) => void;
  onOpenConnect: () => void;
  onTestPublicStream: (url: string, title: string) => void;
  onOpenAndroidGuide: () => void;
  onUploadM3uFile: (file: File) => void;
}

const ChannelLogo: React.FC<{
  src?: string;
  name: string;
  number: number;
}> = ({ src, name, number }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || '')
      .join('')
      .toUpperCase();
    return (
      <div className="w-12 h-12 rounded-xl bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/60 dark:border-white/10 flex flex-col items-center justify-center shrink-0">
        <span className="font-display text-xs font-bold text-slate-700 dark:text-slate-200">
          {initials || String(number)}
        </span>
      </div>
    );
  }

  return (
    <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-[#101319] border border-slate-200 dark:border-white/10 p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-w-full max-h-full object-contain"
      />
    </div>
  );
};

export const ChannelListView: React.FC<ChannelListViewProps> = ({
  profile,
  channels,
  tags,
  nowPlayingMap,
  nextPlayingMap,
  favorites,
  activeChannelUuid,
  isLoading,
  onPlayChannel,
  onToggleFavorite,
  onOpenConnect,
  onTestPublicStream,
  onOpenAndroidGuide,
  onUploadM3uFile,
}) => {
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [customStreamUrl, setCustomStreamUrl] = useState('');

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((ch) => {
      if (selectedTag === 'favorites' && !favorites.has(ch.uuid)) return false;
      if (
        selectedTag !== 'all' &&
        selectedTag !== 'favorites' &&
        !(ch.tags || []).includes(selectedTag)
      ) {
        return false;
      }
      if (!q) return true;
      const nowEv = nowPlayingMap.get(ch.uuid);
      return (
        ch.name.toLowerCase().includes(q) ||
        String(ch.number).includes(q) ||
        (nowEv?.title || '').toLowerCase().includes(q)
      );
    });
  }, [channels, selectedTag, favorites, search, nowPlayingMap]);

  if (!profile && channels.length === 0) {
    return (
      <div className="space-y-8">
        <section className="relative rounded-3xl overflow-hidden border border-slate-200 dark:border-white/10 bg-[#12161E]">
          <img
            src="/src/assets/images/cinema_broadcast_backdrop_1796252336970.jpg"
            alt="Estudio multimedia TeloTV"
            referrerPolicy="no-referrer"
            className="w-full h-[340px] sm:h-[400px] object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F1115] via-[#0F1115]/70 to-transparent" />
          <div className="absolute inset-0 p-6 sm:p-10 flex flex-col justify-end max-w-2xl">
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Tu servidor TVHeadend con un reproductor moderno
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
              Disfruta tus canales TDT, satélite o IPTV, consulta la guía EPG interactiva y programa grabaciones DVR con una interfaz Material Design rápida y limpia.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenConnect}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold text-sm hover:opacity-90 transition-opacity flex items-center gap-2 whitespace-nowrap"
              >
                <Server className="w-4 h-4" />
                Conectar TVHeadend
              </button>
              <button
                type="button"
                onClick={() =>
                  onTestPublicStream(
                    'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
                    'Stream de prueba HLS (Big Buck Bunny)'
                  )
                }
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 backdrop-blur-md text-white font-medium text-sm hover:bg-white/20 transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                Probar reproductor
              </button>
              <button
                type="button"
                onClick={onOpenAndroidGuide}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/20 text-slate-200 font-medium text-sm hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4" />
                Instalar en Android sin cable
              </button>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Probar URL directa (HLS / MPEG-TS / MP4)
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Pega cualquier enlace de flujo `.m3u8` o `.ts` para probar las pistas de audio, subtítulos, PiP y telemetría real del reproductor.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customStreamUrl.trim()) return;
                onTestPublicStream(customStreamUrl.trim(), 'Flujo personalizado');
              }}
              className="flex gap-2"
            >
              <input
                type="url"
                value={customStreamUrl}
                onChange={(e) => setCustomStreamUrl(e.target.value)}
                placeholder="https://.../stream.m3u8"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--m3-accent)]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold text-sm whitespace-nowrap"
              >
                Reproducir
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Importar lista M3U de TVHeadend
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              ¿Tienes el archivo <code className="font-mono text-xs">channels.m3u</code> exportado de tu servidor? Cárgalo directamente sin configurar puertos.
            </p>
            <label className="inline-flex min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer items-center gap-2 transition-colors">
              <Upload className="w-4 h-4" />
              Seleccionar archivo .m3u / .m3u8
              <input
                type="file"
                accept=".m3u,.m3u8,audio/x-mpegurl"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadM3uFile(file);
                }}
              />
            </label>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar canal, número o programa actual..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--m3-accent)]"
          />
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {filteredChannels.length} canales disponibles
        </div>
      </div>

      {/* Interactive Tag Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedTag('all')}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            selectedTag === 'all'
              ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
              : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
          }`}
        >
          Todos
        </button>
        <button
          type="button"
          onClick={() => setSelectedTag('favorites')}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
            selectedTag === 'favorites'
              ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
              : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          Favoritos ({favorites.size})
        </button>
        {tags.map((tag) => (
          <button
            key={tag.uuid}
            type="button"
            onClick={() => setSelectedTag(tag.uuid)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedTag === tag.uuid
                ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
            }`}
          >
            {tag.name}
          </button>
        ))}
      </div>

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 rounded-2xl bg-slate-200/70 dark:bg-[#171A21] animate-pulse border border-slate-200 dark:border-white/5"
            />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && filteredChannels.length === 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center space-y-3">
          <Tv className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            No se encontraron canales con ese filtro
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedTag('all');
            }}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)]"
          >
            Mostrar todos los canales
          </button>
        </div>
      )}

      {/* Channel Grid */}
      {!isLoading && filteredChannels.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredChannels.map((ch) => {
            const nowEv = nowPlayingMap.get(ch.uuid);
            const nextEv = nextPlayingMap.get(ch.uuid);
            const isActive = activeChannelUuid === ch.uuid;
            const isFav = favorites.has(ch.uuid);
            const iconUrl = profile
              ? buildChannelIconUrl(profile, ch.icon_public_url || ch.icon)
              : ch.icon;

            const progress = nowEv
              ? Math.min(
                  100,
                  Math.max(
                    0,
                    ((Date.now() / 1000 - nowEv.start) /
                      Math.max(1, nowEv.stop - nowEv.start)) *
                      100
                  )
                )
              : 0;

            return (
              <div
                key={ch.uuid}
                onClick={() => onPlayChannel(ch)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPlayChannel(ch);
                  }
                }}
                className={`group rounded-2xl p-3.5 border transition-colors cursor-pointer flex items-center gap-3.5 ${
                  isActive
                    ? 'bg-[var(--m3-accent-soft)] border-[var(--m3-accent)]'
                    : 'bg-white dark:bg-[#171A21] border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                }`}
              >
                <ChannelLogo src={iconUrl} name={ch.name} number={ch.number} />

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--m3-accent)] tabular-nums shrink-0">
                      {ch.number}
                    </span>
                    <span aria-hidden="true" className="text-slate-400 text-xs">·</span>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {ch.name}
                    </h3>
                    {isActive && (
                      <Radio className="w-3.5 h-3.5 text-[var(--m3-accent)] shrink-0 ml-auto" />
                    )}
                  </div>

                  {nowEv ? (
                    <div className="space-y-1">
                      <p className="text-xs text-slate-700 dark:text-slate-200 truncate font-medium">
                        {nowEv.title}
                      </p>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-[var(--m3-accent)]"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {new Date(nowEv.stop * 1000).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {nextEv && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Siguiente: {nextEv.title}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {ch.groupTitle || 'Emisión en directo'}
                    </p>
                  )}
                </div>

                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.uuid)}
                    aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                      isFav
                        ? 'text-amber-400 hover:bg-amber-400/10'
                        : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
