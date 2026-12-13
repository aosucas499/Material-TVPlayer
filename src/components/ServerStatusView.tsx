import React from 'react';
import { Activity, Cpu, RefreshCw, Users } from 'lucide-react';
import type { TvhConnectionStatus, TvhInputStatus, TvhServerInfo } from '../types/tvh';

interface ServerStatusViewProps {
  serverInfo: TvhServerInfo | null;
  inputs: TvhInputStatus[];
  connections: TvhConnectionStatus[];
  isLoading: boolean;
  onRefresh: () => void;
}

export const ServerStatusView: React.FC<ServerStatusViewProps> = ({
  serverInfo,
  inputs,
  connections,
  isLoading,
  onRefresh,
}) => {
  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Estado del servidor TVHeadend
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
            {serverInfo
              ? `${serverInfo.name || 'TVHeadend'} · Versión ${serverInfo.sw_version || '—'} · API v${serverInfo.api_version || '—'}`
              : 'Conecta un servidor TVHeadend para inspeccionar sintonizadores y conexiones activas.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Actualizar estado"
          className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 shrink-0 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Tuners */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[var(--m3-accent)]" />
          Sintonizadores activos ({inputs.length})
        </h3>
        {inputs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-6 text-sm text-slate-500 dark:text-slate-400">
            Ningún sintonizador activo en este momento.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {inputs.map((inp) => (
              <div
                key={inp.uuid}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-4 space-y-2 tabular-nums"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm text-slate-900 dark:text-white truncate">
                    {inp.input}
                  </span>
                  <span className="font-mono text-xs text-[var(--m3-accent)]">
                    {(inp.bps / 1_000_000).toFixed(2)} Mbps
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {inp.stream && <span>Mux: {inp.stream}</span>}
                  {inp.snr !== undefined && <span>SNR: {inp.snr}</span>}
                  {inp.signal !== undefined && <span>Señal: {inp.signal}</span>}
                  <span>Subs: {inp.subs}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Connections */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--m3-accent)]" />
          Conexiones activas ({connections.length})
        </h3>
        {connections.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-6 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Sin clientes conectados en este momento.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] divide-y divide-slate-100 dark:divide-white/10">
            {connections.map((c) => (
              <div
                key={c.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs tabular-nums"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-white truncate">
                    {c.peer} · {c.type}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Usuario: {c.user || 'Anónimo'}
                  </p>
                </div>
                <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                  {new Date(c.started * 1000).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
