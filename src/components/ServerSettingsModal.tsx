import React, { useState } from 'react';
import {
  CheckCircle2,
  Moon,
  Palette,
  Plus,
  Server,
  Sun,
  Trash2,
  Tv,
  Wifi,
  X,
} from 'lucide-react';
import type { TvModePreference } from '../hooks/useTvNavigation';
import {
  fetchServerInfo,
  isHttpsBrowserBlockedTarget,
  isNativeCapacitor,
  isPrivateOrLocalUrl,
} from '../services/tvhClient';
import type {
  AccentPalette,
  ConnectionMode,
  ExitBehavior,
  HardwareAccelMode,
  PlayerEngine,
  ThemeMode,
  TvhServerProfile,
} from '../types/tvh';

interface ServerSettingsModalProps {
  profiles: TvhServerProfile[];
  activeProfileId: string | null;
  theme: ThemeMode;
  accent: AccentPalette;
  tvPreference: TvModePreference;
  nativeIsTv: boolean;
  bufferMs: number;
  hardwareAcceleration: HardwareAccelMode;
  playerEngine: PlayerEngine;
  exitBehavior: ExitBehavior;
  onChangeTheme: (t: ThemeMode) => void;
  onChangeAccent: (a: AccentPalette) => void;
  onChangeTvPreference: (pref: TvModePreference) => void;
  onChangeBufferMs: (ms: number) => void;
  onChangeHardwareAcceleration: (val: HardwareAccelMode) => void;
  onChangePlayerEngine: (engine: PlayerEngine) => void;
  onChangeExitBehavior: (behavior: ExitBehavior) => void;
  onSaveProfile: (profile: TvhServerProfile) => void;
  onSelectProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

const STREAM_PROFILE_PRESETS = [
  { value: 'matroska', label: 'matroska (MKV · Predeterminado)' },
  { value: 'webtv-h264-aac-matroska', label: 'webtv-h264-aac-matroska (Matroska Web)' },
  { value: 'webtv-h264-aac-mpegts', label: 'webtv-h264-aac-mpegts (Transcodificado navegador)' },
  { value: 'pass', label: 'pass (Flujo original MPEG-TS)' },
  { value: 'htsp', label: 'htsp (Perfil HTSP)' },
];

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  profiles,
  activeProfileId,
  theme,
  accent,
  tvPreference,
  nativeIsTv,
  bufferMs,
  hardwareAcceleration,
  playerEngine,
  exitBehavior,
  onChangeTheme,
  onChangeAccent,
  onChangeTvPreference,
  onChangeBufferMs,
  onChangeHardwareAcceleration,
  onChangePlayerEngine,
  onChangeExitBehavior,
  onSaveProfile,
  onSelectProfile,
  onDeleteProfile,
  onClose,
  isModal = false,
}) => {
  const inNativeApk = isNativeCapacitor();
  const editingInitial = profiles.find((p) => p.id === activeProfileId);
  const [editingId, setEditingId] = useState<string>(editingInitial?.id || '');
  const [name, setName] = useState(editingInitial?.name || 'TVHeadend Casa');
  const [mode, setMode] = useState<ConnectionMode>(
    editingInitial?.mode || (inNativeApk ? 'direct' : 'proxy')
  );
  const [serverUrl, setServerUrl] = useState(
    editingInitial?.serverUrl || 'http://192.168.1.50:9981'
  );
  const [username, setUsername] = useState(editingInitial?.username || '');
  const [password, setPassword] = useState(editingInitial?.password || '');
  const [streamProfile, setStreamProfile] = useState(
    editingInitial?.streamProfile || 'matroska'
  );
  const [m3uUrl, setM3uUrl] = useState(editingInitial?.m3uUrl || '');
  const [testState, setTestState] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error';
    message?: string;
  }>({ status: 'idle' });

  const loadIntoForm = (p: TvhServerProfile) => {
    setEditingId(p.id);
    setName(p.name);
    setMode(p.mode);
    setServerUrl(p.serverUrl);
    setUsername(p.username);
    setPassword(p.password);
    setStreamProfile(p.streamProfile);
    setM3uUrl(p.m3uUrl || '');
    setTestState({ status: 'idle' });
  };

  const resetNewForm = () => {
    setEditingId('');
    setName('Nuevo servidor TVHeadend');
    setMode(inNativeApk ? 'direct' : 'proxy');
    setServerUrl(inNativeApk ? 'http://192.168.1.50:9981' : 'https://');
    setUsername('');
    setPassword('');
    setStreamProfile('matroska');
    setM3uUrl('');
    setTestState({ status: 'idle' });
  };

  const buildDraftProfile = (): TvhServerProfile => ({
    id: editingId || `tvh-${Date.now()}`,
    name: name.trim() || 'Servidor TVHeadend',
    mode,
    serverUrl: serverUrl.trim(),
    username: username.trim(),
    password,
    streamProfile: streamProfile.trim() || 'matroska',
    m3uUrl: m3uUrl.trim() || undefined,
  });

  const handleTest = async () => {
    if (mode === 'm3u') {
      setTestState({
        status: m3uUrl.trim() ? 'ok' : 'error',
        message: m3uUrl.trim()
          ? 'URL M3U lista para importar al guardar.'
          : 'Introduce una URL M3U válida.',
      });
      return;
    }
    setTestState({ status: 'testing', message: 'Comprobando servidor TVHeadend...' });
    try {
      const info = await fetchServerInfo(buildDraftProfile());
      setTestState({
        status: 'ok',
        message: `Conectado a ${info.name || 'TVHeadend'} v${info.sw_version || '?'} (API ${info.api_version || '?'})`,
      });
    } catch (err) {
      setTestState({
        status: 'error',
        message: err instanceof Error ? err.message : 'No se pudo conectar al servidor.',
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const draft = buildDraftProfile();
    onSaveProfile(draft);
    onClose?.();
  };

  const content = (
    <div className="space-y-6">
      {isModal && (
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Conexión TVHeadend y apariencia
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar configuración"
              className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* Saved Profiles */}
      {profiles.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Perfiles guardados
            </span>
            <button
              type="button"
              onClick={resetNewForm}
              className="text-xs font-semibold text-[var(--m3-accent)] flex items-center gap-1 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              Añadir servidor
            </button>
          </div>
          <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pr-1">
            {profiles.map((p) => (
              <div
                key={p.id}
                className={`flex items-center gap-1.5 max-w-full rounded-xl border px-3 py-2 text-xs ${
                  p.id === activeProfileId
                    ? 'bg-[var(--m3-accent-soft)] border-[var(--m3-accent)] text-slate-900 dark:text-white font-semibold'
                    : 'bg-slate-100 dark:bg-[#101319] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectProfile(p.id);
                    loadIntoForm(p);
                  }}
                  className="flex items-center gap-1.5 min-w-0"
                >
                  <Server className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{p.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadIntoForm(p)}
                  className="ml-1 text-[11px] opacity-70 hover:opacity-100 underline shrink-0"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteProfile(p.id)}
                  aria-label={`Eliminar ${p.name}`}
                  className="ml-1 text-rose-500 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Server Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Nombre del perfil
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. TVHeadend Salón"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Modo de conexión
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ConnectionMode)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
            >
              <option value="proxy">Proxy del servidor (Túnel HTTPS / Servidor propio)</option>
              <option value="direct">Directo Wi-Fi local (APK Android / Digest Auth)</option>
              <option value="m3u">Lista M3U / IPTV externa</option>
            </select>
          </div>
        </div>

        {mode === 'm3u' ? (
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              URL de lista M3U / M3U8
            </label>
            <input
              type="url"
              required
              value={m3uUrl}
              onChange={(e) => setM3uUrl(e.target.value)}
              placeholder="https://.../channels.m3u"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white font-mono"
            />
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                URL y puerto de TVHeadend
              </label>
              <input
                type="text"
                required
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="http://192.168.1.50:9981 o https://tv.midominio.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white font-mono"
              />
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {mode === 'direct'
                  ? inNativeApk
                    ? 'Modo nativo Android activo: conecta directamente por Wi-Fi a tu IP local (ej. 192.168.x.x:9981) con soporte HTTP Digest sin bloqueos CORS.'
                    : 'Modo Directo conecta desde tu navegador hacia el servidor. En vistas HTTPS, los navegadores bloquean IPs HTTP locales (192.168.x.x); para IP local usa el APK de Android o ejecuta el servidor en tu red local.'
                  : 'Modo Proxy resuelve CORS y autenticación Digest de TVHeadend automáticamente para servidores accesibles por HTTPS (Tailscale Funnel, Cloudflare Tunnel, DDNS) o autohospedado.'}
              </p>
              {mode === 'direct' && !inNativeApk && isHttpsBrowserBlockedTarget(serverUrl) && (
                <div className="mt-2 rounded-xl px-3.5 py-2.5 text-xs bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                  Aviso del navegador: esta página corre en HTTPS y bloqueará la petición a una dirección HTTP ({isPrivateOrLocalUrl(serverUrl) ? 'red local' : 'HTTP sin cifrar'}) por política de contenido mixto. Usa el APK de TeloTV en tu Wi-Fi o un túnel HTTPS.
                </div>
              )}
              {mode === 'proxy' && !inNativeApk && isPrivateOrLocalUrl(serverUrl) && (
                <div className="mt-2 rounded-xl px-3.5 py-2.5 text-xs bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                  Estás probando desde la vista previa en la nube: el proxy en la nube no tiene acceso a tu red doméstica ({serverUrl}). Para conectar con tu IP local 192.168.x.x usa el APK compilado en tu móvil por Wi-Fi (en modo Directo) o ejecuta TeloTV en tu red local.
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Usuario
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Opcional si hay acceso anónimo"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Contraseña
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Perfil de streaming por defecto
              </label>
              <select
                value={streamProfile}
                onChange={(e) => setStreamProfile(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              >
                {STREAM_PROFILE_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {testState.status !== 'idle' && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-medium flex items-start gap-2 ${
              testState.status === 'ok'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                : testState.status === 'error'
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                : 'bg-slate-200/70 dark:bg-white/5 text-slate-700 dark:text-slate-300'
            }`}
          >
            {testState.status === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{testState.message}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleTest}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-2"
          >
            <Wifi className="w-4 h-4" />
            Probar conexión
          </button>
          <button
            type="submit"
            className="flex-1 min-h-[44px] px-5 rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            Guardar y conectar
          </button>
        </div>
      </form>

      {/* Material You Theme Section */}
      <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-4">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--m3-accent)]" />
          Tema Material You
        </h3>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                theme === 'dark'
                  ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Oscuro Cine
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                theme === 'light'
                  ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Claro
            </button>
          </div>

          <div className="flex items-center gap-2">
            {(
              [
                { id: 'teal', color: '#2DD4BF', label: 'Turquesa' },
                { id: 'indigo', color: '#818CF8', label: 'Índigo' },
                { id: 'amber', color: '#FBBF24', label: 'Ámbar' },
                { id: 'crimson', color: '#FB7185', label: 'Carmesí' },
              ] as { id: AccentPalette; color: string; label: string }[]
            ).map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                onClick={() => onChangeAccent(swatch.id)}
                title={swatch.label}
                aria-label={`Color ${swatch.label}`}
                className={`w-8 h-8 rounded-full border-2 transition-transform ${
                  accent === swatch.id
                    ? 'scale-110 border-slate-900 dark:border-white'
                    : 'border-transparent opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: swatch.color }}
              />
            ))}
          </div>
        </div>

        {/* Android TV 10-foot UI Mode */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5 text-[var(--m3-accent)]" />
              Interfaz Android TV (mando D-Pad)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {nativeIsTv
                ? 'Televisor detectado automáticamente · Barra lateral, foco visible y margen seguro'
                : 'Activa la barra lateral, foco de alto contraste y control por flechas en pantallas grandes'}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'tv', label: 'Modo TV' },
                { id: 'off', label: 'Estándar' },
              ] as { id: TvModePreference; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeTvPreference(opt.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                  tvPreference === opt.id
                    ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm font-semibold'
                    : 'text-slate-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Playback Engine, Buffer & Exit Lifecycle Settings */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Reproductor Interno
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {inNativeApk
                  ? 'Motor nativo integrado para canales y grabaciones'
                  : 'Motor Android (el navegador web usa HLS/MPEG-TS automáticamente)'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
              {(
                [
                  { id: 'exoplayer', label: 'ExoPlayer (Media3)' },
                  { id: 'vlc', label: 'VLC Interno (LibVLC)' },
                ] as { id: PlayerEngine; label: string }[]
              ).map((opt) => {
                const isSelected = playerEngine === opt.id || (playerEngine === 'web' && opt.id === 'exoplayer');
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangePlayerEngine(opt.id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                      isSelected
                        ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Buffer de Red
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Precarga segura para evitar cortes y desincronización A/V
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
              {(
                [
                  { ms: 0, label: 'Automático' },
                  { ms: 1500, label: '1500 ms' },
                  { ms: 3000, label: '3000 ms' },
                  { ms: 5000, label: '5000 ms' },
                ] as { ms: number; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.ms}
                  type="button"
                  onClick={() => onChangeBufferMs(opt.ms)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                    bufferMs === opt.ms
                      ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Aceleración por Hardware
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Decodificación acelerada por GPU
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
              {(
                [
                  { id: 'automatic', label: 'Automático' },
                  { id: 'enabled', label: 'Activado' },
                  { id: 'disabled', label: 'Desactivado' },
                ] as { id: HardwareAccelMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeHardwareAcceleration(opt.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                    hardwareAcceleration === opt.id
                      ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Al salir de la app
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Acción al pulsar Inicio o cambiar de app reproduciendo
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0F1115] border border-slate-200 dark:border-white/10">
              {(
                [
                  { id: 'background', label: '2º plano' },
                  { id: 'pip', label: 'PiP' },
                  { id: 'stop', label: 'Detener' },
                ] as { id: ExitBehavior; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeExitBehavior(opt.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                    exitBehavior === opt.id
                      ? 'bg-white dark:bg-[#1E232D] text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (!isModal) {
    return (
      <div className="w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171A21] p-5 sm:p-6 min-w-0 overflow-hidden">
        {content}
      </div>
    );
  }

  return (
    <div
      data-tv-modal="true"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-5 sm:p-6 shadow-2xl my-auto"
      >
        {content}
      </div>
    </div>
  );
};
