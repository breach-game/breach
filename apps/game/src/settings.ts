import type { Guidance, Locale } from '@breach/pack-schema';
import { useSyncExternalStore } from 'react';
import { languageChanged, setAnalyticsOptOut } from './analytics.ts';
import type { MapStyle, TermStyle } from './career.ts';

export interface Settings {
  locale: Locale;
  /** Scanlines, grain, glitch and typewriter effects. */
  effects: boolean;
  /** How much Ada helps: every command, the direction only, or nothing after the briefing. */
  guidance: Guidance;
  /** Master switch for music and sound effects. */
  sound: boolean;
  /** Volumes, 0 to 1. */
  music: number;
  sfx: number;
  /** Looks unlocked by career grades. A look the grade does not reach shows the default one. */
  termStyle: TermStyle;
  mapStyle: MapStyle;
  /** Measure of visits and progression (analytics.ts). On by default, the player may switch it off. */
  analytics: boolean;
}

const KEY = 'breach.settings';
const listeners = new Set<() => void>();

function initial(): Settings {
  const fallback: Settings = {
    locale: navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en',
    effects: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    guidance: 'guided',
    sound: true,
    music: 0.6,
    sfx: 0.7,
    termStyle: 'lros',
    mapStyle: 'grid',
    analytics: true,
  };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return fallback;
  }
}

let current = initial();

export const getSettings = () => current;

export function updateSettings(patch: Partial<Settings>) {
  const before = current;
  current = { ...current, ...patch };
  if (current.analytics !== before.analytics) setAnalyticsOptOut(!current.analytics);
  if (current.locale !== before.locale) languageChanged(before.locale, current.locale);
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private mode: settings last for the session only.
  }
  document.documentElement.lang = current.locale;
  document.documentElement.dataset.effects = current.effects ? 'on' : 'off';
  for (const l of listeners) l();
}

/** Be told of every change, outside React. */
export function onSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

updateSettings({});
