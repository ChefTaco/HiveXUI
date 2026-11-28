import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokensSource = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

type Rgb = readonly [number, number, number, number];

/** The declarations of the first `selector {` block at or after `from`. */
function block(selector: string, from = 0): Map<string, string> {
  const start = tokensSource.indexOf(`${selector} {`, from);
  if (start < 0) throw new Error(`Missing ${selector}`);
  const body = tokensSource.slice(start, tokensSource.indexOf('\n}', start));
  const tokens = new Map<string, string>();
  for (const match of body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) tokens.set(match[1]!, match[2]!.trim());
  return tokens;
}

const tokens = block(':root');
const LIGHT = ":root[data-theme='light']";
const light = new Map([...tokens, ...block(LIGHT)]);
const MORE = '@media (prefers-contrast: more) {';
const moreDark = tokensSource.indexOf(MORE);
const moreLight = tokensSource.indexOf(MORE, moreDark + 1);
/** Each theme with more contrast: its own tokens with the override on top. */
const more = {
  dark: { overrides: block('  :root', moreDark), base: tokens },
  light: { overrides: block(`  ${LIGHT}`, moreLight), base: light },
};
const THEMES = { dark: tokens, light } as const;

function parse(value: string): Rgb {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16), 1];
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4])];
  throw new Error(`Unparseable color ${value}`);
}
function over(top: Rgb, under: Rgb): Rgb {
  const alpha = top[3];
  return [0, 1, 2].map((i) => top[i]! * alpha + under[i]! * (1 - alpha)).concat(1) as unknown as Rgb;
}
function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SOLID = ['--surface-sunken', '--surface-page', '--surface', '--surface-raised', '--surface-hover'];
const STATUS = ['--success', '--warning', '--danger', '--info', '--signal'];

describe.each(Object.keys(THEMES) as (keyof typeof THEMES)[])('the %s theme\'s contrast', (theme) => {
  const color = (name: string) => parse(THEMES[theme].get(name)!);
  it.each(SOLID.flatMap((surface) => ['--text-strong', '--text', '--text-muted'].map((text) => [text, surface] as const)))('%s on %s is AA', (text, surface) => {
    expect(contrast(color(text), color(surface))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--surface-page', '--surface', '--surface-raised', '--surface-hover'].flatMap((surface) => ['--accent', ...STATUS].map((text) => [text, surface] as const)))('%s text on %s is AA', (text, surface) => {
    expect(contrast(color(text), color(surface))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--surface', '--surface-raised', '--surface-page'].flatMap((surface) => ['--accent', ...STATUS].map((tone) => [tone, surface] as const)))('%s text on its tint over %s is AA', (tone, surface) => {
    expect(contrast(color(tone), over(color(`${tone}-soft`), color(surface)))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--text', '--text-strong'].flatMap((text) => ['--accent', ...STATUS].map((tone) => [text, tone] as const)))('%s on the %s tint is AA', (text, tone) => {
    expect(contrast(color(text), over(color(`${tone}-soft`), color('--surface')))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--accent', ...STATUS])('label on solid %s is AA', (tone) => {
    expect(contrast(color(`--on-${tone.slice(2)}`), color(tone))).toBeGreaterThanOrEqual(4.5);
  });
  it('labels on the hovered accent stay AA', () => {
    expect(contrast(color('--on-accent'), color('--accent-hover'))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--surface-page', '--surface', '--surface-raised', '--surface-hover'].flatMap((surface) => [1, 2, 3, 4, 5, 6].map((index) => [`--persona-${index}`, surface] as const)))('portrait color %s stands out on %s', (persona, surface) => {
    expect(contrast(color(persona), color(surface))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['--surface-page', '--surface', '--surface-raised'])('control outlines and focus reach 3:1 on %s', (surface) => {
    expect(contrast(color('--border-strong'), color(surface))).toBeGreaterThanOrEqual(3);
    expect(contrast(color('--focus'), color(surface))).toBeGreaterThanOrEqual(3);
  });
});

describe('the theme', () => {
  it('stops motion for people who ask for reduced motion', () => {
    const base = readFileSync(new URL('./base.css', import.meta.url), 'utf8');
    expect(base).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
  });
  it('is a dark set of tokens, a light one, and a more-contrast override of each', () => {
    expect(tokensSource.match(/^\s*:root(?:\[data-theme='light'\])? \{/gm)).toHaveLength(4);
    expect(tokensSource).toMatch(/@media \(prefers-contrast: more\) \{\n  :root \{/);
    expect(tokensSource).toMatch(/@media \(prefers-contrast: more\) \{\n  :root\[data-theme='light'\] \{/);
    expect(tokensSource).toMatch(/^:root \{\n  color-scheme: dark;$/m);
    expect(tokensSource).toMatch(/^:root\[data-theme='light'\] \{\n  color-scheme: light;$/m);
    // The operating system's choice is resolved in script (src/lib/theme.ts), so one block per theme.
    expect(tokensSource).not.toMatch(/prefers-color-scheme/);
  });
  it('gives the light theme only tokens the dark theme defines, and every color one', () => {
    const own = block(LIGHT);
    expect([...own.keys()].filter((name) => !tokens.has(name))).toEqual([]);
    const colors = [...tokens.entries()].filter(([, value]) => /^(?:#|rgb\()/.test(value)).map(([name]) => name);
    expect(colors.filter((name) => !own.has(name))).toEqual([]);
  });
  it('has no scanlines or heading glow in the light theme', () => {
    expect(light.get('--backdrop-scanline')).toBe('transparent');
    expect(light.get('--heading-glow')).toBe('none');
  });
  it('uses meaning, not hue, for every token name', () => {
    const hue = /amber|teal|coral|sky|violet|red|green|blue|gold|cyan|magenta|neon/;
    expect([...tokens.keys()].filter((name) => hue.test(name))).toEqual([]);
  });
});

describe.each(['dark', 'light'] as const)('the %s theme with more contrast', (theme) => {
  const { overrides, base } = more[theme];
  const merged = new Map([...base, ...overrides]);
  const color = (name: string) => parse(merged.get(name)!);
  it('overrides only tokens the theme defines', () => {
    expect([...overrides.keys()].filter((name) => !tokens.has(name))).toEqual([]);
  });
  it.each(SOLID.flatMap((surface) => ['--text', '--text-muted'].map((text) => [text, surface] as const)))('%s on %s reaches 7:1', (text, surface) => {
    expect(contrast(color(text), color(surface))).toBeGreaterThanOrEqual(7);
  });
  it.each(['--surface-page', '--surface', '--surface-raised'])('control outlines reach 4.5:1 on %s', (surface) => {
    expect(contrast(color('--border-strong'), color(surface))).toBeGreaterThanOrEqual(4.5);
  });
  it('drops the backdrop behind the text', () => {
    expect(['--backdrop-wash', '--backdrop-grid', '--backdrop-scanline'].map((name) => merged.get(name))).toEqual(['transparent', 'transparent', 'transparent']);
  });
});

describe('the light theme backdrop', () => {
  it('hides the scanlines', () => {
    const base = readFileSync(new URL('./base.css', import.meta.url), 'utf8');
    expect(base).toMatch(/:root\[data-theme='light'\] \.console-scanlines \{\n  display: none;/);
  });
});

describe('forced colors', () => {
  it('hides the decorative backdrop and scanlines', () => {
    const base = readFileSync(new URL('./base.css', import.meta.url), 'utf8');
    expect(base).toMatch(/@media \(forced-colors: active\) \{\n  \.console-backdrop,\n  \.console-scanlines \{\n    display: none;/);
  });
});
