import { useSyncExternalStore } from 'react';

/**
 * The color theme. `system` (the default) follows the operating system's `prefers-color-scheme`;
 * `dark` and `light` pin one. The choice is a display preference, kept in this browser only.
 *
 * The resolved theme is `data-theme` on `<html>`, which tokens.css reads. public/theme-boot.js
 * sets it before the first paint with the same rules; this module keeps it current afterwards.
 */
export type ThemePreference = 'system' | 'dark' | 'light';
export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'hivexui-theme';
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
const LIGHT_QUERY = '(prefers-color-scheme: light)';
/** The browser's own toolbar color for each theme: `--surface-page` in tokens.css. */
const TOOLBAR: Record<Theme, string> = { dark: '#000000', light: '#f3f5f9' };

/** The choice in this page view, which outlives storage that refuses writes. */
let remembered: ThemePreference | null = null;
const listeners = new Set<() => void>();

export function storedThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(preference: ThemePreference): Theme {
  if (preference !== 'system') return preference;
  return typeof window !== 'undefined' && window.matchMedia?.(LIGHT_QUERY).matches ? 'light' : 'dark';
}

/** The theme the page shows now. */
export function currentTheme(): Theme {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

const preferenceSnapshot = (): ThemePreference => remembered ?? storedThemePreference();

function apply(theme: Theme): void {
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', TOOLBAR[theme]);
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Apply the stored preference, then follow the operating system and other tabs. */
export function installTheme(): () => void {
  remembered = storedThemePreference();
  apply(resolveTheme(remembered));
  const follow = () => apply(resolveTheme(preferenceSnapshot()));
  const media = window.matchMedia?.(LIGHT_QUERY);
  media?.addEventListener('change', follow);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    remembered = storedThemePreference();
    follow();
    notify();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    media?.removeEventListener('change', follow);
    window.removeEventListener('storage', onStorage);
  };
}

/** Remember a choice and apply it at once. With storage blocked it lasts for this page view. */
export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage blocked: the choice still applies to this page view.
  }
  remembered = preference;
  apply(resolveTheme(preference));
  notify();
}

function subscribePreference(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}
/** The viewer's choice: system, light or dark. */
export const useThemePreference = (): ThemePreference => useSyncExternalStore(subscribePreference, preferenceSnapshot, () => 'system');

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
/** The theme on screen, for code that paints with resolved colors (canvas, the terminal). */
export const useTheme = (): Theme => useSyncExternalStore(subscribeTheme, currentTheme, () => 'dark');
