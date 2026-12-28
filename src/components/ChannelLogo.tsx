import React, { useEffect, useRef, useState } from 'react';
import { getDirectRenderableIconUrl, loadChannelPicon } from '../services/piconLoader';
import type { TvhChannel, TvhServerProfile } from '../types/tvh';

interface ChannelLogoProps {
  profile: TvhServerProfile | null | undefined;
  channel: TvhChannel;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const ChannelLogoInner: React.FC<ChannelLogoProps> = ({
  profile,
  channel,
  size = 'md',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const immediateSrc = getDirectRenderableIconUrl(profile, channel);
  const [src, setSrc] = useState<string | undefined>(immediateSrc);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const syncSrc = getDirectRenderableIconUrl(profile, channel);
    setSrc(syncSrc);
    setFailed(false);

    if (syncSrc) {
      return () => {
        active = false;
      };
    }

    const triggerLoad = () => {
      loadChannelPicon(profile, channel).then((resolved) => {
        if (active && resolved) {
          setSrc(resolved);
          setFailed(false);
        }
      });
    };

    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      triggerLoad();
      return () => {
        active = false;
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          triggerLoad();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [profile, channel]);

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg p-1 text-[11px]'
      : size === 'lg'
      ? 'w-14 h-14 rounded-2xl p-2 text-sm'
      : 'w-12 h-12 rounded-xl p-1.5 text-xs';

  if (!src || failed) {
    const initials = channel.name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || '')
      .join('')
      .toUpperCase();
    return (
      <div
        ref={containerRef}
        className={`${sizeClass} bg-slate-200/80 dark:bg-white/[0.06] border border-slate-300/60 dark:border-white/10 flex items-center justify-center shrink-0 ${className}`}
      >
        <span className="font-display font-bold text-slate-700 dark:text-slate-200 truncate">
          {initials || String(channel.number)}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${sizeClass} bg-slate-100 dark:bg-[#101319] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden ${className}`}
    >
      <img
        src={src}
        alt={channel.name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-w-full max-h-full object-contain"
      />
    </div>
  );
};

export const ChannelLogo = React.memo(ChannelLogoInner);

