import React, { useState } from 'react';
import { CalendarPlus, Film, Play, RefreshCw, Trash2, X } from 'lucide-react';
import type { TvhAutoRec, TvhChannel, TvhDvrEntry } from '../types/tvh';

interface DvrRecordingsViewProps {
  upcoming: TvhDvrEntry[];
  finished: TvhDvrEntry[];
  failed: TvhDvrEntry[];
  autorecs: TvhAutoRec[];
  channels: TvhChannel[];
  isLoading: boolean;
  onRefresh: () => void;
  onPlayRecording: (entry: TvhDvrEntry) => void;
  onCancelEntry: (uuid: string) => Promise<void>;
  onRemoveEntry: (uuid: string) => Promise<void>;
  onCreateManual: (payload: {
    channelUuid: string;
    title: string;
    startSec: number;
    stopSec: number;
  }) => Promise<void>;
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

export const DvrRecordingsView: React.FC<DvrRecordingsViewProps> = ({
  upcoming,
  finished,
  failed,
  autorecs,
  channels,
  isLoading,
  onRefresh,
  onPlayRecording,
  onCancelEntry,
  onRemoveEntry,
  onCreateManual,
}) => {
  const [tab, setTab] = useState<DvrTab>('finished');
  const [showCreate, setShowCreate] = useState(false);
  const [manualChannel, setManualChannel] = useState(channels[0]?.uuid || '');
  const [manualTitle, setManualTitle] = useState('');
  const [manualStart, setManualStart] = useState('');
  const [manualMinutes, setManualMinutes] = useState(60);
  const [busyUuid, setBusyUuid] = useState<string | null>(null);

  const activeList = tab === 'upcoming' ? upcoming : tab === 'finished' ? finished : failed;

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualChannel || !manualTitle.trim() || !manualStart) return;
    const startSec = Math.floor(new Date(manualStart).getTime() / 1000);
    const stopSec = startSec + manualMinutes * 60;
    await onCreateManual({
      channelUuid: manualChannel,
      title: manualTitle.trim(),
      startSec,
      stopSec,
    });
    setShowCreate(false);
    setManualTitle('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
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
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
            className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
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
              className="min-h-[40px] px-4 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-xs font-semibold flex items-center gap-2 whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              Nueva grabación
            </button>
          )}
        </div>
      </div>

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
            const sizeMb = entry.filesize ? `${(entry.filesize / (1024 * 1024)).toFixed(0)} MB` : null;
            return (
              <div
                key={entry.uuid}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {title}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{entry.channelname}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateRange(entry.start, entry.stop)}</span>
                    {sizeMb && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{sizeMb}</span>
                      </>
                    )}
                    {entry.status && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{entry.status}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {tab === 'finished' && (
                    <button
                      type="button"
                      onClick={() => onPlayRecording(entry)}
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Reproducir
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyUuid === entry.uuid}
                    onClick={async () => {
                      setBusyUuid(entry.uuid);
                      try {
                        if (tab === 'upcoming') {
                          await onCancelEntry(entry.uuid);
                        } else {
                          await onRemoveEntry(entry.uuid);
                        }
                      } finally {
                        setBusyUuid(null);
                      }
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium flex items-center gap-1.5"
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
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleManualSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Programar grabación manual
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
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
              <div className="grid grid-cols-2 gap-3">
                <div>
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
