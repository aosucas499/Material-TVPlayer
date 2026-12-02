import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface AndroidInstallModalProps {
  onClose: () => void;
}

export const AndroidInstallModal: React.FC<AndroidInstallModalProps> = ({ onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const copyAppUrl = async () => {
    await navigator.clipboard.writeText(currentUrl).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 p-6 space-y-5 shadow-2xl my-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[var(--m3-accent-soft)] text-[var(--m3-accent)] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Instalar en Android sin cable
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Instalación directa WebAPK o generación de APK nativo con Capacitor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Option 1: Instant WebAPK */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#101319] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              1. Instalación instantánea sin cable (WebAPK)
            </h3>
            {isInstalled && (
              <span className="text-xs font-semibold text-emerald-500">Instalada</span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Abre esta dirección en Google Chrome en tu móvil o tablet Android. Chrome la empaqueta como app independiente (WebAPK) en tu cajón de aplicaciones sin cables ni depuración USB.
          </p>

          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#171A21] border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate">
              {currentUrl}
            </code>
            <button
              type="button"
              onClick={copyAppUrl}
              className="min-h-[38px] px-3 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-medium text-slate-800 dark:text-white flex items-center gap-1.5 shrink-0"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedUrl ? 'Copiado' : 'Copiar'}
            </button>
          </div>

          {isInstallable && (
            <button
              type="button"
              onClick={install}
              className="w-full min-h-[44px] rounded-xl bg-[var(--m3-accent)] text-[var(--m3-accent-contrast)] text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Instalar TeloTV ahora en este dispositivo
            </button>
          )}

          {isIOS && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#171A21] rounded-xl p-3 border border-slate-200 dark:border-white/10">
              En iPhone/iPad: pulsa el botón <strong>Compartir</strong> de Safari y selecciona <strong>Añadir a pantalla de inicio</strong>.
            </p>
          )}
        </div>

        {/* Option 2: Native APK */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#101319] p-4 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            2. Descargar archivo .APK nativo (Capacitor / PWABuilder)
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Este entorno web no incluye Android SDK/Gradle para compilar binarios <code className="font-mono">.apk</code> directamente aquí, pero el proyecto ya incluye <code className="font-mono">capacitor.config.ts</code> (con tráfico HTTP local habilitado para <code className="font-mono">192.168.x.x</code>) y un flujo automático de GitHub Actions (<code className="font-mono">.github/workflows/build-apk.yml</code>) para generar el <code className="font-mono">TeloTV-debug.apk</code> descargable en la nube sin cable.
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            También puedes pegar la URL de la aplicación en <strong>PWABuilder</strong> para obtener un paquete Android firmado al instante desde el navegador.
          </p>
          <a
            href="https://www.pwabuilder.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10 items-center gap-2"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Abrir PWABuilder
          </a>
        </div>
      </div>
    </div>
  );
};
