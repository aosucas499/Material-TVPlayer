import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  ExternalLink,
  Film,
  Play,
  Radio,
  RefreshCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ChannelLogo } from './ChannelLogo';
import {
  isExoPlayerAvailable,
  nativeExoPlayer,
  type ExoRemoteKeyEvent,
} from '../services/nativeExoPlayer';
import type {
  TvhAutoRec,
  TvhChannel,
  TvhDvrEntry,
  TvhServerProfile,
} from '../types/tvh';

interface DvrRecordingsViewProps {
  profile: TvhServerProfile | null;
  upcoming: TvhDvrEntry[];
  finished: TvhDvrEntry[];
  failed: TvhDvrEntry[];
  autorecs: TvhAutoRec[];
  channels: TvhChannel[];
  isLoading: boolean;
  onRefresh: () => void;
  onPlayRecording: (entry: TvhDvrEntry) => void;
  onPlayExternal: (entry: TvhDvrEntry) => Promise<'opened' | 'copied'>;
  onStopEntry: (uuid: string) => Promise<void>;
  onCancelEntry: (uuid: string) => Promise<void>;
  onRemoveEntry: (uuid: string) => Promise<void>;
  onCreateManual: (payload: {
    channelUuid: string;
    title: string;
    startSec: number;
    stopSec: number;
  }) => Promise<void>;
  onModalOpenChange?: (open: boolean) => void;
}

type DvrTab = 'upcoming' | 'finished' | 'autorec' | 'failed';

function getEntryTitle(entry: TvhDvrEntry): string {
  if (entry.disp_title) return entry.disp_title;
  if (typeof entry.title === 'string') return entry.title;
  if (entry.title && typeof entry.title === 'object') {
    return Object.values(entry.title)[0] || 'Grabación sin título';
  }
  return 'Grabación sin título';
}

function formatDateRange(startSec: number, stopSec: number): string {
  const s = new Date(startSec * 1000);
  const e = new Date(stopSec * 1000);
  const dateStr = s.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  const t1 = s.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const t2 = e.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${dateStr} · ${t1}–${t2}`;
}

function isActivelyRecording(entry: TvhDvrEntry, nowSec: number): boolean {
  const sched = (entry.sched_status || '').toLowerCase();
  const status = (entry.status || '').toLowerCase();
  return (
    sched === 'recording' ||
    status.includes('recording') ||
    status.includes('running') ||
    (entry.start <= nowSec && entry.stop > nowSec && sched !== 'completed')
  );
}

export const DvrRecordingsView: React.FC<DvrRecordingsViewProps> = ({
  profile,
  upcoming,
  finished,
  failed,
  autorecs,
  channels,
  isLoading,
  onRefresh,
  onPlayRecording,
  onPlayExternal,
  onStopEntry,
  onCancelEntry,
  onRemoveEntry,
  onCreateManual,
  onModalOpenChange,
}) => {
  const [tab, setTab] = useState<DvrTab>(() =>
    finished.length === 0 && upcoming.length > 0 ? 'upcoming' : 'finished'
  );
  const [showCreate, setShowCreate] = useState(false);
  const [manualChannel, setManualChannel] = useState(channels[0]?.uuid || '');
  const [manualTitle, setManualTitle] = useState('');
  const [manualStart, setManualStart] = useState('');
  const [manualMinutes, setManualMinutes] = useState(60);
  const [busyAction, setBusyAction] = useState<{ uuid: string; kind: string } | null>(null);
  const [dvrToast, setDvrToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    onModalOpenChange?.(showCreate);
    return () => {
      onModalOpenChange?.(false);
    };
  }, [showCreate, onModalOpenChange]);

  useEffect(() => {
    if (!showCreate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowCreate(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let active = true;
    let handle: { remove: () => Promise<void> | void } | null = null;
    if (isExoPlayerAvailable()) {
      nativeExoPlayer
        .addListener<ExoRemoteKeyEvent>('remoteKey', (data) => {
          if (active && data.action === 'back') {
            setShowCreate(false);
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
  }, [showCreate]);

  const channelMap = useMemo(() => {
    const map = new Map<string, TvhChannel>();
    for (const ch of channels) map.set(ch.uuid, ch);
    return map;
  }, [channels]);

  const activeList = tab === 'upcoming' ? upcoming : tab === 'finished' ? finished : failed;

  const showToast = (text: string, isError = false) => {
    setDvrToast({ text, isError });
    window.setTimeout(() => setDvrToast(null), 3500);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualChannel || !manualTitle.trim() || !manualStart) return;
    const startSec = Math.floor(new Date(manualStart).getTime() / 1000);
    const stopSec = startSec + manualMinutes * 60;
    try {
      await onCreateManual({
        channelUuid: manualChannel,
        title: manualTitle.trim(),
        startSec,
        stopSec,
      });
      setShowCreate(false);
      setManualTitle('');
      showToast('Grabación programada en TVHeadend');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo programar la grabación', true);
    }
  };

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x max-w-full pb-0.5">
          {(
            [
              { id: 'finished', label: `Completadas (${finished.length})` },
              { id: 'upcoming', label: `Programadas (${upcoming.length})` },
              { id: 'autorec', label: `Series (${autorecs.length})` },
              { id: 'failed', label: `Fallidas (${failed.length})` },
            ] as { id: DvrTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold'
                  : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Actualizar grabaciones"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          {channels.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setManualChannel(channels[0]?.uuid || '');
                setShowCreate(true);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <CalendarPlus className="w-4 h-4" />
              Nueva grabación
            </button>
          )}
        </div>
      </div>

      {dvrToast && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium border ${
            dvrToast.isError
              ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
              : 'bg-[var(--m3-accent-soft)] text-[var(--m3-accent)] border-[var(--m3-accent)]/30'
          }`}
        >
          {dvrToast.text}
        </div>
      )}

      {tab === 'autorec' ? (
        autorecs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No hay reglas automáticas de series (AutoRec) configuradas.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {autorecs.map((ar) => (
              <div
                key={ar.uuid}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-4 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {ar.name || ar.title}
                  </h3>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {ar.enabled ? 'Activa' : 'Pausada'}
                  </span>
                </div>
                {ar.comment && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {ar.comment}
                  </p>
                )}
              </div>
            ))}
          </div>
        )
      ) : activeList.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-10 text-center space-y-2">
          <Film className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            No hay grabaciones en esta categoría
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {activeList.map((entry) => {
            const title = getEntryTitle(entry);
            const sizeMb =
              entry.filesize && entry.filesize > 0
                ? `${Math.max(1, Math.round(entry.filesize / (1024 * 1024)))} MB`
                : null;
            const recordingNow = tab === 'upcoming' && isActivelyRecording(entry, nowSec);
            const hasPartialFile = (entry.filesize ?? 0) > 0 || Boolean(entry.url);
            const canPlay =
              tab === 'finished' ||
              (tab === 'upcoming' && (recordingNow || (entry.filesize ?? 0) > 0)) ||
              (tab === 'failed' && hasPartialFile);

            const matchedCh = channelMap.get(entry.channel);
            const logoChannel: TvhChannel = matchedCh || {
              uuid: entry.channel || entry.uuid,
              name: entry.channelname || 'TV',
              number: 0,
              icon: entry.channel_icon,
            };
            const isBusy = busyAction?.uuid === entry.uuid;

            return (
              <div
                key={entry.uuid}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 min-w-0 max-w-full overflow-hidden"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <ChannelLogo profile={profile} channel={logoChannel} size="md" />
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      {recordingNow && (
                        <>
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-500">
                            <Radio className="w-3.5 h-3.5" />
                            Grabando ahora
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{entry.channelname}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDateRange(entry.start, entry.stop)}
                      </span>
                      {sizeMb && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{sizeMb}</span>
                        </>
                      )}
                      {entry.status && !recordingNow && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{entry.status}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canPlay && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPlayRecording(entry)}
                        className="min-h-[44px] px-4 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Reproducir
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyAction({ uuid: entry.uuid, kind: 'external' });
                          try {
                            const result = await onPlayExternal(entry);
                            if (result === 'copied') {
                              showToast('Enlace copiado para abrir en tu reproductor');
                            }
                          } catch (err) {
                            showToast(
                              err instanceof Error
                                ? err.message
                                : 'No se pudo abrir en reproductor externo',
                              true
                            );
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        title="Abrir en reproductor externo del móvil"
                        className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/15 text-slate-800 dark:text-slate-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Externo
                      </button>
                    </>
                  )}

                  {tab === 'upcoming' && recordingNow && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyAction({ uuid: entry.uuid, kind: 'stop' });
                        try {
                          await onStopEntry(entry.uuid);
                          showToast('Grabación detenida y guardada en Completadas');
                        } catch (err) {
                          showToast(
                            err instanceof Error ? err.message : 'Error al parar la grabación',
                            true
                          );
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      title="Detener grabación y guardar lo grabado hasta ahora"
                      className="min-h-[44px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      {isBusy && busyAction?.kind === 'stop' ? 'Parando...' : 'Parar'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      const kind = tab === 'upcoming' ? 'cancel' : 'remove';
                      setBusyAction({ uuid: entry.uuid, kind });
                      try {
                        if (tab === 'upcoming') {
                          await onCancelEntry(entry.uuid);
                          showToast('Grabación cancelada');
                        } else {
                          await onRemoveEntry(entry.uuid);
                          showToast('Grabación eliminada');
                        }
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'No se pudo completar la acción',
                          true
                        );
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {tab === 'upcoming' ? 'Cancelar' : 'Eliminar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <div
          data-tv-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overscroll-contain"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleManualSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Programar grabación manual
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Canal
                </label>
                <select
                  value={manualChannel}
                  onChange={(e) => setManualChannel(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                >
                  {channels.map((ch) => (
                    <option key={ch.uuid} value={ch.uuid}>
                      {ch.number} — {ch.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Título
                </label>
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Ej. Partido de liga"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Fecha y hora de inicio
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={manualStart}
                    onChange={(e) => setManualStart(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Duración (min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] font-semibold text-sm"
            >
              Guardar grabación
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
