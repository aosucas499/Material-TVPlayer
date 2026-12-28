import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Clock,
  LayoutGrid,
  List,
  Play,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { ChannelLogo } from './ChannelLogo';
import {
  isExoPlayerAvailable,
  nativeExoPlayer,
  type ExoRemoteKeyEvent,
} from '../services/nativeExoPlayer';
import type { TvhChannel, TvhEpgEvent, TvhServerProfile } from '../types/tvh';

type EpgViewMode = 'now_next' | 'timeline';

interface EpgGuideViewProps {
  profile: TvhServerProfile | null;
  channels: TvhChannel[];
  events: TvhEpgEvent[];
  isLoading: boolean;
  onRefreshEpg?: () => Promise<void> | void;
  onPlayChannel: (channel: TvhChannel) => void;
  onRecordEvent: (eventId: number) => Promise<void>;
  onModalOpenChange?: (open: boolean) => void;
}

const PIXELS_PER_HOUR = 240;
const TOTAL_TIMELINE_WIDTH = 24 * PIXELS_PER_HOUR;

function formatTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatHourTick(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export const EpgGuideView: React.FC<EpgGuideViewProps> = ({
  profile,
  channels,
  events,
  isLoading,
  onRefreshEpg,
  onPlayChannel,
  onRecordEvent,
  onModalOpenChange,
}) => {
  const [viewMode, setViewMode] = useState<EpgViewMode>('now_next');
  const [search, setSearch] = useState('');
  const [dayOffset, setDayOffset] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<TvhEpgEvent | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordToast, setRecordToast] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const didAutoScrollRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    onModalOpenChange?.(Boolean(selectedEvent));
    return () => {
      onModalOpenChange?.(false);
    };
  }, [selectedEvent, onModalOpenChange]);

  useEffect(() => {
    if (!selectedEvent) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSelectedEvent(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let active = true;
    let handle: { remove: () => Promise<void> | void } | null = null;
    if (isExoPlayerAvailable()) {
      nativeExoPlayer
        .addListener<ExoRemoteKeyEvent>('remoteKey', (data) => {
          if (active && data.action === 'back') {
            setSelectedEvent(null);
          }
        })
        .then((h) => {
          handle = h;
        });
    }

    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
      if (handle) Promise.resolve(handle.remove()).catch(() => {});
    };
  }, [selectedEvent]);

  const dayBounds = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() + dayOffset);
    const startSec = Math.floor(start.getTime() / 1000);
    return { startSec, endSec: startSec + 86400 };
  }, [dayOffset]);

  const channelMap = useMemo(() => {
    const map = new Map<string, TvhChannel>();
    for (const ch of channels) map.set(ch.uuid, ch);
    return map;
  }, [channels]);

  // Two-pass Now & Next grouping per channel so "Después" never overlaps "Ahora"
  const nowNextByChannel = useMemo(() => {
    const map = new Map<string, { now?: TvhEpgEvent; next?: TvhEpgEvent }>();

    for (const ev of events) {
      if (ev.stop <= nowSec) continue;
      if (ev.start <= nowSec && ev.stop > nowSec) {
        const entry = map.get(ev.channelUuid) || {};
        if (!entry.now || ev.start > entry.now.start) {
          entry.now = ev;
        }
        map.set(ev.channelUuid, entry);
      }
    }

    for (const ev of events) {
      if (ev.stop <= nowSec) continue;
      const entry = map.get(ev.channelUuid) || {};
      if (entry.now && ev.eventId === entry.now.eventId) continue;
      const minNextStart = entry.now ? entry.now.stop - 60 : nowSec;
      if (ev.start > nowSec && ev.start >= minNextStart) {
        if (!entry.next || ev.start < entry.next.start) {
          entry.next = ev;
        }
        map.set(ev.channelUuid, entry);
      }
    }

    return map;
  }, [events, nowSec]);

  const nowNextRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels
      .map((ch) => {
        const pair = nowNextByChannel.get(ch.uuid);
        return {
          channel: ch,
          now: pair?.now,
          next: pair?.next,
        };
      })
      .filter(({ channel, now, next }) => {
        if (!q) return true;
        return (
          channel.name.toLowerCase().includes(q) ||
          String(channel.number).includes(q) ||
          (now?.title || '').toLowerCase().includes(q) ||
          (next?.title || '').toLowerCase().includes(q)
        );
      });
  }, [channels, nowNextByChannel, search]);

  // Day timeline grouped per channel
  const eventsByChannel = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, TvhEpgEvent[]>();
    for (const ev of events) {
      if (ev.stop <= dayBounds.startSec || ev.start >= dayBounds.endSec) continue;
      if (q) {
        const ch = channelMap.get(ev.channelUuid);
        const match =
          ev.title.toLowerCase().includes(q) ||
          (ev.description || '').toLowerCase().includes(q) ||
          (ev.channelName || ch?.name || '').toLowerCase().includes(q) ||
          (ch ? String(ch.number).includes(q) : false);
        if (!match) continue;
      }
      const list = map.get(ev.channelUuid) || [];
      list.push(ev);
      map.set(ev.channelUuid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.start - b.start);
    }
    return map;
  }, [events, dayBounds, search, channelMap]);

  const timelineChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((ch) => {
      if (eventsByChannel.has(ch.uuid)) return true;
      if (!q) return events.length > 0;
      return ch.name.toLowerCase().includes(q) || String(ch.number).includes(q);
    });
  }, [channels, eventsByChannel, events.length, search]);

  const nowMarkerLeftPx = useMemo(() => {
    if (dayOffset !== 0) return null;
    const offsetSec = nowSec - dayBounds.startSec;
    if (offsetSec < 0 || offsetSec > 86400) return null;
    return (offsetSec / 3600) * PIXELS_PER_HOUR;
  }, [dayOffset, nowSec, dayBounds.startSec]);

  const scrollToNow = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const container = timelineScrollRef.current;
      if (!container) return;
      const currentStart = new Date();
      currentStart.setHours(0, 0, 0, 0);
      const currentDayStartSec = Math.floor(currentStart.getTime() / 1000);
      const offsetHours = Math.max(0, (Math.floor(Date.now() / 1000) - currentDayStartSec) / 3600);
      const targetX = Math.max(0, offsetHours * PIXELS_PER_HOUR - 90);
      container.scrollTo({ left: targetX, behavior });
    },
    []
  );

  useEffect(() => {
    if (viewMode !== 'timeline') {
      didAutoScrollRef.current = false;
      return;
    }
    if (dayOffset === 0 && timelineChannels.length > 0 && !didAutoScrollRef.current) {
      didAutoScrollRef.current = true;
      const frame = window.requestAnimationFrame(() => scrollToNow('auto'));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [viewMode, dayOffset, timelineChannels.length, scrollToNow]);

  const handleJumpToNow = () => {
    if (dayOffset !== 0) {
      didAutoScrollRef.current = false;
      setDayOffset(0);
      window.setTimeout(() => scrollToNow('smooth'), 60);
    } else {
      scrollToNow('smooth');
    }
  };

  const handleRecord = async (eventId: number) => {
    setRecordingBusy(true);
    try {
      await onRecordEvent(eventId);
      setRecordToast('Grabación programada en TVHeadend');
      setSelectedEvent(null);
      window.setTimeout(() => setRecordToast(null), 3000);
    } catch (err) {
      setRecordToast(err instanceof Error ? err.message : 'Error al programar grabación');
      window.setTimeout(() => setRecordToast(null), 4000);
    } finally {
      setRecordingBusy(false);
    }
  };

  const hourMarks = useMemo(() => Array.from({ length: 24 }, (_, h) => h), []);

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Mode Switcher + Day Selector + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <div className="inline-flex max-w-full items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.06]">
            <button
              type="button"
              onClick={() => setViewMode('now_next')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                viewMode === 'now_next'
                  ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Ahora y Después
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                viewMode === 'timeline'
                  ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Parrilla horaria
            </button>
          </div>

          {viewMode === 'timeline' && (
            <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x max-w-full pb-0.5">
              {[0, 1, 2, 3].map((offset) => {
                const d = new Date();
                d.setDate(d.getDate() + offset);
                const label =
                  offset === 0
                    ? 'Hoy'
                    : offset === 1
                    ? 'Mañana'
                    : d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
                return (
                  <button
                    key={offset}
                    type="button"
                    onClick={() => setDayOffset(offset)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                      dayOffset === offset
                        ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                        : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleJumpToNow}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] hover:border-[var(--m3-accent)] text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Clock className="w-3.5 h-3.5 text-[var(--m3-accent)]" />
                Ir a ahora
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-1 min-w-0 lg:max-w-md">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar canal o programa en la guía EPG..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--m3-accent)]"
            />
          </div>
          {onRefreshEpg && (
            <button
              type="button"
              onClick={() => onRefreshEpg()}
              disabled={isLoading}
              aria-label="Actualizar guía EPG"
              title="Actualizar guía EPG"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 hover:border-[var(--m3-accent)] text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {recordToast && (
        <div className="rounded-xl px-4 py-3 text-sm font-medium bg-[var(--m3-accent-soft)] text-[var(--m3-accent)] border border-[var(--m3-accent)]/30">
          {recordToast}
        </div>
      )}

      {isLoading && events.length === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-slate-200/70 dark:bg-[#171A21] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* VIEW 1: Now & Next */}
      {!(isLoading && events.length === 0) && viewMode === 'now_next' && (
        <>
          {nowNextRows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center space-y-2">
              <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Sin canales o programación para ese filtro
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Conecta tu servidor TVHeadend con guía EPG activa para consultar qué se emite ahora y después.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {nowNextRows.map(({ channel, now, next }) => {
                const elapsedPct = now
                  ? Math.min(
                      100,
                      Math.max(0, ((nowSec - now.start) / Math.max(1, now.stop - now.start)) * 100)
                    )
                  : 0;
                const remainingMin = now ? Math.max(1, Math.ceil((now.stop - nowSec) / 60)) : 0;

                return (
                  <div
                    key={channel.uuid}
                    className="tv-epg-card-visibility rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-4 flex flex-col gap-3"
                  >
                    {/* Channel Header */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ChannelLogo profile={profile} channel={channel} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-[var(--m3-accent)] tabular-nums">
                              {channel.number}
                            </span>
                            <span aria-hidden="true" className="text-slate-400 text-xs">
                              ·
                            </span>
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {channel.name}
                            </h3>
                          </div>
                          {now ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              Quedan {remainingMin} min
                            </p>
                          ) : (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Emisión en directo
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onPlayChannel(channel)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Ver
                      </button>
                    </div>

                    {/* Now Block */}
                    {now ? (
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(now)}
                        className="w-full min-h-[44px] text-left rounded-xl p-3 bg-slate-50 dark:bg-[#101319] border border-slate-200/80 dark:border-white/10 hover:border-[var(--m3-accent)]/60 transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--m3-accent)]">
                            <Radio className="w-3.5 h-3.5" />
                            Ahora
                          </span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatTime(now.start)} – {formatTime(now.stop)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
                          {now.title}
                        </p>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-[var(--m3-accent)] transition-all"
                            style={{ width: `${elapsedPct}%` }}
                          />
                        </div>
                      </button>
                    ) : (
                      <div className="rounded-xl p-3 bg-slate-50 dark:bg-[#101319] border border-slate-200/70 dark:border-white/5 text-xs text-slate-500 dark:text-slate-400">
                        Ahora · Sin datos EPG disponibles
                      </div>
                    )}

                    {/* Next Block */}
                    <div className="border-t border-slate-100 dark:border-white/10 pt-2">
                      {next ? (
                        <button
                          type="button"
                          onClick={() => setSelectedEvent(next)}
                          className="w-full min-h-[44px] text-left flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Después
                                {Boolean(next.dvrUuid || next.dvrState) && (
                                  <span className="text-rose-500 font-semibold"> · DVR</span>
                                )}
                              </span>
                              <span className="font-mono font-medium tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                                {formatTime(next.start)} – {formatTime(next.stop)}
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {next.title}
                            </p>
                          </div>
                        </button>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400 px-2.5 py-2">
                          Después · Sin información horaria disponible
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* VIEW 2: Synchronized Hourly Grid (Parrilla horaria) */}
      {!(isLoading && events.length === 0) &&
        viewMode === 'timeline' &&
        eventsByChannel.size === 0 && (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center space-y-2">
            <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Sin datos EPG disponibles para este día o filtro
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Conecta un servidor TVHeadend con guía DVB/XMLTV activa para explorar la parrilla horaria.
            </p>
          </div>
        )}

      {!(isLoading && events.length === 0) &&
        viewMode === 'timeline' &&
        eventsByChannel.size > 0 && (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] overflow-hidden max-w-full">
            <div
              ref={timelineScrollRef}
              className="overflow-auto overscroll-contain touch-pan-x touch-pan-y max-h-[65dvh] relative"
            >
              <div className="inline-flex flex-col min-w-full relative">
                {/* Sticky Top Time Ruler */}
                <div className="sticky top-0 z-30 flex border-b border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#12151C]">
                  <div className="w-[140px] sm:w-[196px] shrink-0 sticky left-0 z-40 px-3 sm:px-4 py-2.5 bg-slate-100 dark:bg-[#12151C] border-r border-slate-200 dark:border-white/10 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Canales
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(nowSec)}
                    </span>
                  </div>

                  <div
                    className="relative h-10 shrink-0"
                    style={{ width: `${TOTAL_TIMELINE_WIDTH}px` }}
                  >
                    {hourMarks.map((hour) => (
                      <div
                        key={hour}
                        style={{
                          left: `${hour * PIXELS_PER_HOUR}px`,
                          width: `${PIXELS_PER_HOUR}px`,
                        }}
                        className="absolute inset-y-0 border-l border-slate-200 dark:border-white/10 px-2.5 flex items-center justify-between"
                      >
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          {formatHourTick(hour)}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                          {String(hour).padStart(2, '0')}:30
                        </span>
                      </div>
                    ))}

                    {nowMarkerLeftPx !== null && (
                      <div
                        style={{ left: `${nowMarkerLeftPx}px` }}
                        className="absolute top-0 bottom-0 z-20 -translate-x-1/2 pointer-events-none flex flex-col items-center justify-end pb-0.5"
                      >
                        <span className="px-1.5 py-0.5 rounded bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-mono text-[10px] font-bold tabular-nums shadow-sm whitespace-nowrap">
                          Ahora · {formatTime(nowSec)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Channel Timeline Rows */}
                <div className="relative divide-y divide-slate-100 dark:divide-white/10">
                  {nowMarkerLeftPx !== null && (
                    <div
                      aria-hidden="true"
                      style={{ left: `calc(140px + ${nowMarkerLeftPx}px)` }}
                      className="sm:hidden absolute top-0 bottom-0 w-0.5 bg-[var(--m3-accent)]/70 z-10 pointer-events-none"
                    />
                  )}
                  {nowMarkerLeftPx !== null && (
                    <div
                      aria-hidden="true"
                      style={{ left: `calc(196px + ${nowMarkerLeftPx}px)` }}
                      className="hidden sm:block absolute top-0 bottom-0 w-0.5 bg-[var(--m3-accent)]/70 z-10 pointer-events-none"
                    />
                  )}

                  {timelineChannels.map((ch) => {
                    const chEvents = eventsByChannel.get(ch.uuid) || [];
                    return (
                      <div key={ch.uuid} className="tv-epg-row-visibility flex min-h-[72px]">
                        {/* Sticky Left Channel Cell */}
                        <button
                          type="button"
                          onClick={() => onPlayChannel(ch)}
                          title={`Ver ${ch.name}`}
                          className="w-[140px] sm:w-[196px] shrink-0 sticky left-0 z-20 px-2.5 sm:px-3.5 py-2 bg-white dark:bg-[#171A21] hover:bg-slate-50 dark:hover:bg-[#1E222B] border-r border-slate-200 dark:border-white/10 flex items-center gap-2.5 text-left transition-colors"
                        >
                          <ChannelLogo profile={profile} channel={ch} size="sm" />
                          <div className="min-w-0 flex-1">
                            <span className="block font-mono text-[11px] font-semibold text-[var(--m3-accent)] tabular-nums">
                              {ch.number}
                            </span>
                            <span className="block font-display text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {ch.name}
                            </span>
                          </div>
                        </button>

                        {/* Proportional 24h Track */}
                        <div
                          className="relative shrink-0 bg-slate-50/50 dark:bg-[#101319]/60"
                          style={{ width: `${TOTAL_TIMELINE_WIDTH}px` }}
                        >
                          {/* Subtle hourly vertical grid guidelines */}
                          {hourMarks.map((hour) => (
                            <div
                              key={hour}
                              aria-hidden="true"
                              style={{ left: `${hour * PIXELS_PER_HOUR}px` }}
                              className="absolute inset-y-0 border-l border-slate-200/60 dark:border-white/[0.04] pointer-events-none"
                            />
                          ))}

                          {chEvents.length === 0 ? (
                            <div className="h-full flex items-center px-4 text-xs text-slate-400 dark:text-slate-500">
                              Sin eventos EPG en este día
                            </div>
                          ) : (
                            chEvents.map((ev) => {
                              const clampedStart = Math.max(ev.start, dayBounds.startSec);
                              const clampedStop = Math.min(ev.stop, dayBounds.endSec);
                              const durationSec = Math.max(300, clampedStop - clampedStart);
                              const leftPx =
                                ((clampedStart - dayBounds.startSec) / 3600) * PIXELS_PER_HOUR;
                              const widthPx = Math.max(
                                44,
                                (durationSec / 3600) * PIXELS_PER_HOUR - 4
                              );
                              const isCurrent = ev.start <= nowSec && ev.stop > nowSec;
                              const isScheduled = Boolean(ev.dvrUuid || ev.dvrState);

                              return (
                                <button
                                  key={ev.eventId}
                                  type="button"
                                  onClick={() => setSelectedEvent(ev)}
                                  style={{
                                    left: `${leftPx + 2}px`,
                                    width: `${widthPx}px`,
                                  }}
                                  className={`absolute top-1.5 bottom-1.5 rounded-xl px-2.5 py-1.5 border text-left transition-colors overflow-hidden flex flex-col justify-center gap-0.5 ${
                                    isCurrent
                                      ? 'bg-[var(--m3-accent-soft)] border-[var(--m3-accent)] z-[5]'
                                      : 'bg-white dark:bg-[#171A21] border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    <span className="truncate">
                                      {formatTime(ev.start)} – {formatTime(ev.stop)}
                                    </span>
                                    {isCurrent && (
                                      <span className="font-sans font-semibold text-[var(--m3-accent)] shrink-0">
                                        Ahora
                                      </span>
                                    )}
                                    {isScheduled && !isCurrent && (
                                      <span className="font-sans font-semibold text-rose-500 shrink-0">
                                        DVR
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {ev.title}
                                  </p>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

      {/* Program Details Bottom Sheet / Modal */}
      {selectedEvent && (
        <div
          data-tv-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                {channelMap.get(selectedEvent.channelUuid) && (
                  <ChannelLogo
                    profile={profile}
                    channel={channelMap.get(selectedEvent.channelUuid)!}
                    size="md"
                  />
                )}
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">{selectedEvent.channelName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatTime(selectedEvent.start)} – {formatTime(selectedEvent.stop)}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {selectedEvent.title}
                  </h3>
                  {selectedEvent.subtitle && (
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {selectedEvent.subtitle}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                aria-label="Cerrar detalle"
                className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-h-48 overflow-y-auto">
              {selectedEvent.description ||
                selectedEvent.summary ||
                'Sin descripción adicional disponible para este programa.'}
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              {channelMap.get(selectedEvent.channelUuid) && (
                <button
                  type="button"
                  data-tv-autofocus="true"
                  onClick={() => {
                    const ch = channelMap.get(selectedEvent.channelUuid);
                    if (ch) onPlayChannel(ch);
                    setSelectedEvent(null);
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Play className="w-4 h-4" />
                  Sintonizar canal
                </button>
              )}
              <button
                type="button"
                disabled={recordingBusy}
                onClick={() => handleRecord(selectedEvent.eventId)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
              >
                <Clock className="w-4 h-4" />
                {recordingBusy ? 'Programando...' : 'Grabar programa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
