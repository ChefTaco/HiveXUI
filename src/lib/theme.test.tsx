// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click, mount, stubBrowser, type Mounted } from '../modules/magnus/test-dom';
import { installTheme, resolveTheme, setThemePreference, storedThemePreference, THEME_STORAGE_KEY } from './theme';
import { ThemeMenu } from '../components/theme-menu';

const BOOT = readFileSync(join(process.cwd(), 'public/theme-boot.js'), 'utf8');

/** A matchMedia whose `prefers-color-scheme: light` answer the test controls, with change events. */
function systemScheme(initial: 'light' | 'dark') {
  let light = initial === 'light';
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === '(prefers-color-scheme: light)' ? light : false;
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as unknown as typeof window.matchMedia;
  return {
    set(next: 'light' | 'dark') {
      light = next === 'light';
      for (const listener of listeners) listener();
    },
  };
}

let uninstall: (() => void) | undefined;
let view: Mounted | undefined;
beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  uninstall?.();
  uninstall = undefined;
  vi.restoreAllMocks();
});

describe('the theme', () => {
  it('follows the operating system by default, and keeps following it', () => {
    const system = systemScheme('light');
    uninstall = installTheme();
    expect(storedThemePreference()).toBe('system');
    expect(document.documentElement.dataset.theme).toBe('light');
    system.set('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('keeps a chosen theme over the operating system, and remembers it', () => {
    const system = systemScheme('dark');
    uninstall = installTheme();
    setThemePreference('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    system.set('dark');
    expect(document.documentElement.dataset.theme).toBe('light');
    setThemePreference('system');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('ignores a stored value it does not know', () => {
    systemScheme('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(storedThemePreference()).toBe('system');
    expect(resolveTheme(storedThemePreference())).toBe('dark');
  });

  it('still switches for this page view when storage refuses writes', () => {
    systemScheme('dark');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    setThemePreference('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('follows a choice made in another tab', () => {
    systemScheme('dark');
    uninstall = installTheme();
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY }));
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it.each([
    [null, 'light', 'light'],
    [null, 'dark', 'dark'],
    ['dark', 'light', 'dark'],
    ['light', 'dark', 'light'],
    ['sepia', 'light', 'light'],
  ] as const)('the boot script agrees with the app: stored %s, system %s gives %s', (stored, system, expected) => {
    systemScheme(system);
    if (stored) localStorage.setItem(THEME_STORAGE_KEY, stored);
    new Function(BOOT)();
    expect(document.documentElement.dataset.theme).toBe(expected);
    delete document.documentElement.dataset.theme;
    uninstall = installTheme();
    expect(document.documentElement.dataset.theme).toBe(expected);
  });
});

describe('the theme menu', () => {
  it('offers system, light and dark as a single choice and applies the one picked', async () => {
    stubBrowser();
    systemScheme('dark');
    uninstall = installTheme();
    view = await mount(<ThemeMenu />);
    const trigger = button('Theme: System (dark)');
    expect(trigger?.getAttribute('aria-haspopup')).toBe('menu');
    await click(trigger);
    const items = [...document.querySelectorAll('[role="menuitemradio"]')];
    expect(items.map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
      ['System', 'true'],
      ['Light', 'false'],
      ['Dark', 'false'],
    ]);
    await act(async () => (items[1] as HTMLButtonElement).click());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(button('Theme: Light')).toBeTruthy();
  });
});
