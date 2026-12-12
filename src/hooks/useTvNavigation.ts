import { useEffect, useState } from 'react';
import { isExoPlayerAvailable, nativeExoPlayer } from '../services/nativeExoPlayer';

export type TvModePreference = 'auto' | 'tv' | 'off';

const TV_PREF_STORAGE_KEY = 'telotv_tv_mode_v1';

export function detectTvEnvironment(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (
    /Android\s+TV|GoogleTV|SMART-TV|SmartTV|BRAVIA|SHIELD|AFT[A-Z0-9]|MIBOX|MiTV|Chromecast|Tizen|Web0S|WebOS|AppleTV/i.test(
      ua
    )
  ) {
    return true;
  }
  return false;
}

export function useTvEnvironment() {
  const [preference, setPreferenceState] = useState<TvModePreference>(() => {
    try {
      const saved = localStorage.getItem(TV_PREF_STORAGE_KEY);
      if (saved === 'tv' || saved === 'off' || saved === 'auto') return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });

  const [nativeIsTv, setNativeIsTv] = useState<boolean>(() => detectTvEnvironment());

  useEffect(() => {
    if (!isExoPlayerAvailable()) return;
    let active = true;
    nativeExoPlayer.getDeviceCapabilities().then((caps) => {
      if (!active) return;
      if (caps.isTv || caps.isLeanback || !caps.hasTouchscreen) {
        setNativeIsTv(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setPreference = (next: TvModePreference) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(TV_PREF_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const isTvMode = preference === 'tv' ? true : preference === 'off' ? false : nativeIsTv;

  useEffect(() => {
    const root = document.documentElement;
    if (isTvMode) {
      root.classList.add('tv-mode');
    } else {
      root.classList.remove('tv-mode');
    }
  }, [isTvMode]);

  return {
    isTvMode,
    nativeIsTv,
    tvPreference: preference,
    setTvPreference: setPreference,
  };
}

type Direction = 'up' | 'down' | 'left' | 'right';

function isElementVisibleAndFocusable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  if (el.closest('.pointer-events-none')) return false;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2;
}

function getFocusableScopeRoot(): ParentNode {
  const modals = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-modal="true"]')).filter(
    (el) => isElementVisibleAndFocusable(el)
  );
  if (modals.length > 0) {
    return modals[modals.length - 1];
  }
  return document;
}

function getFocusableElements(scope: ParentNode): HTMLElement[] {
  const selector = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[role="button"]:not([aria-disabled="true"])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  return Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(
    isElementVisibleAndFocusable
  );
}

function findBestCandidate(
  current: HTMLElement,
  candidates: HTMLElement[],
  direction: Direction
): HTMLElement | null {
  const cur = current.getBoundingClientRect();
  const curCx = cur.left + cur.width / 2;
  const curCy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary = 0;
    let secondary = 0;
    let aligned = false;

    if (direction === 'up') {
      if (dy >= -4 && rect.bottom > cur.top + 4) continue;
      if (cy >= curCy) continue;
      primary = curCy - cy;
      secondary = Math.abs(dx);
      aligned = rect.right > cur.left && rect.left < cur.right;
    } else if (direction === 'down') {
      if (dy <= 4 && rect.top < cur.bottom - 4) continue;
      if (cy <= curCy) continue;
      primary = cy - curCy;
      secondary = Math.abs(dx);
      aligned = rect.right > cur.left && rect.left < cur.right;
    } else if (direction === 'left') {
      if (dx >= -4 && rect.right > cur.left + 4) continue;
      if (cx >= curCx) continue;
      primary = curCx - cx;
      secondary = Math.abs(dy);
      aligned = rect.bottom > cur.top && rect.top < cur.bottom;
    } else {
      if (dx <= 4 && rect.left < cur.right - 4) continue;
      if (cx <= curCx) continue;
      primary = cx - curCx;
      secondary = Math.abs(dy);
      aligned = rect.bottom > cur.top && rect.top < cur.bottom;
    }

    const secondaryWeight = aligned ? 0.65 : 2.8;
    const score = primary + secondary * secondaryWeight + (aligned ? 0 : 120);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function useTvDpadNavigation(options: {
  enabled: boolean;
  suspendArrows?: boolean;
}) {
  const { enabled, suspendArrows = false } = options;

  useEffect(() => {
    if (!enabled) return;

    const focusDefaultInScope = () => {
      const scope = getFocusableScopeRoot();
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        active !== document.body &&
        (scope === document || (scope as HTMLElement).contains(active)) &&
        isElementVisibleAndFocusable(active)
      ) {
        return;
      }
      const autoTarget = scope.querySelector<HTMLElement>('[data-tv-autofocus="true"]');
      if (autoTarget && isElementVisibleAndFocusable(autoTarget)) {
        autoTarget.focus();
        return;
      }
      const items = getFocusableElements(scope);
      if (items.length > 0) {
        items[0].focus();
      }
    };

    const initTimer = window.setTimeout(focusDefaultInScope, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      const keyMap: Record<string, Direction> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };
      const dir = keyMap[e.key];

      if (e.key === 'Enter' || e.key === 'NumpadEnter') {
        if (e.defaultPrevented) return;
        const active = document.activeElement as HTMLElement | null;
        if (active && active.getAttribute('role') === 'button' && active.tagName !== 'BUTTON') {
          e.preventDefault();
          active.click();
        }
        return;
      }

      if (!dir || suspendArrows) return;

      const active = document.activeElement as HTMLElement | null;
      const scope = getFocusableScopeRoot();
      const candidates = getFocusableElements(scope);
      if (candidates.length === 0) return;

      if (!active || active === document.body || !candidates.includes(active)) {
        e.preventDefault();
        const target =
          scope.querySelector<HTMLElement>('[data-tv-autofocus="true"]') || candidates[0];
        target?.focus();
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        return;
      }

      if (active.tagName === 'INPUT') {
        const input = active as HTMLInputElement;
        if (input.type === 'range') {
          if (dir === 'left' || dir === 'right') {
            return;
          }
        } else if (dir === 'left' || dir === 'right') {
          try {
            const start = input.selectionStart ?? 0;
            const end = input.selectionEnd ?? 0;
            const len = input.value.length;
            if (dir === 'left' && start > 0) return;
            if (dir === 'right' && end < len) return;
          } catch {
            // non-selectable input types (e.g. number/date) move focus normally
          }
        }
      }

      const next = findBestCandidate(active, candidates, dir);
      if (next) {
        e.preventDefault();
        next.focus();
        next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled, suspendArrows]);
}
