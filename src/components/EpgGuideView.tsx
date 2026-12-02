import React, { useMemo, useState } from 'react';
import { Calendar, Clock, Play, Radio, Search, X } from 'lucide-react';
import type { TvhChannel, TvhEpgEvent } from '../types/tvh';

interface EpgGuideViewProps {
  channels: TvhChannel[];
  events: TvhEpgEvent[];
  isLoading: boolean;
  onPlayChannel: (channel: TvhChannel) => void;
  onRecordEvent: (eventId: number) => Promise<void>;
}

function formatTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const EpgGuideView: React.FC<EpgGuideViewProps> = ({
  channels,
  events,
  isLoading,
  onPlayChannel,
  onRecordEvent,
}) => {
  const [search, setSearch] = useState('');
  const [dayOffset, setDayOffset] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<TvhEpgEvent | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordToast, setRecordToast] = useState<string | null>(null);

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

  const eventsByChannel = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, TvhEpgEvent[]>();
    for (const ev of events) {
      if (ev.stop < dayBounds.startSec || ev.start > dayBounds.endSec) continue;
      if (q) {
        const match =
          ev.title.toLowerCase().includes(q) ||
          (ev.description || '').toLowerCase().includes(q) ||
          (ev.channelName || '').toLowerCase().includes(q);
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
  }, [events, dayBounds, search]);

  const nowSec = Math.floor(Date.now() / 1000);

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

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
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
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                  dayOffset === offset
                    ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                    : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar programas en la guía EPG..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--m3-accent)]"
          />
        </div>
      </div>

      {recordToast && (
        <div className="rounded-xl px-4 py-3 text-sm font-medium bg-[var(--m3-accent-soft)] text-[var(--m3-accent)] border border-[var(--m3-accent)]/30">
          {recordToast}
        </div>
      )}

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-slate-200/70 dark:bg-[#171A21] animate-pulse"
            />
          ))}
        </div>
      )}

      {!isLoading && eventsByChannel.size === 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center space-y-2">
          <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            Sin datos EPG disponibles para este día o filtro
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Conecta un servidor TVHeadend con guía DVB/XMLTV activa para explorar la programación.
          </p>
        </div>
      )}

      {!isLoading && eventsByChannel.size > 0 && (
        <div className="space-y-4">
          {channels
            .filter((ch) => eventsByChannel.has(ch.uuid))
            .map((ch) => {
              const chEvents = eventsByChannel.get(ch.uuid) || [];
              return (
                <div
                  key={ch.uuid}
                  className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-semibold text-[var(--m3-accent)] tabular-nums">
                        {ch.number}
                      </span>
                      <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {ch.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlayChannel(ch)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/10 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Ver canal
                    </button>
                  </div>

                  <div className="flex gap-2.5 overflow-x-auto p-3">
                    {chEvents.map((ev) => {
                      const isCurrent = ev.start <= nowSec && ev.stop > nowSec;
                      const isScheduled = Boolean(ev.dvrUuid || ev.dvrState);
                      return (
                        <button
                          key={ev.eventId}
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className={`min-w-[220px] max-w-[260px] text-left rounded-xl p-3 border transition-colors shrink-0 space-y-1.5 ${
                            isCurrent
                              ? 'bg-[var(--m3-accent-soft)] border-[var(--m3-accent)]'
                              : 'bg-slate-50 dark:bg-[#101319] border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              {formatTime(ev.start)} – {formatTime(ev.stop)}
                            </span>
                            {isCurrent && (
                              <span className="inline-flex items-center gap-1 font-sans font-semibold text-[var(--m3-accent)]">
                                <Radio className="w-3 h-3" />
                                Ahora
                              </span>
                            )}
                            {isScheduled && !isCurrent && (
                              <span className="font-sans font-semibold text-rose-500">
                                DVR
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                            {ev.title}
                          </p>
                          {(ev.subtitle || ev.description) && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                              {ev.subtitle || ev.description}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* Program Details Bottom Sheet / Modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{selectedEvent.channelName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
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
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                aria-label="Cerrar detalle"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-h-48 overflow-y-auto">
              {selectedEvent.description || selectedEvent.summary || 'Sin descripción adicional disponible para este programa.'}
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              {channelMap.get(selectedEvent.channelUuid) && (
                <button
                  type="button"
                  onClick={() => {
                    const ch = channelMap.get(selectedEvent.channelUuid);
                    if (ch) onPlayChannel(ch);
                    setSelectedEvent(null);
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  Sintonizar canal
                </button>
              )}
              <button
                type="button"
                disabled={recordingBusy}
                onClick={() => handleRecord(selectedEvent.eventId)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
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
