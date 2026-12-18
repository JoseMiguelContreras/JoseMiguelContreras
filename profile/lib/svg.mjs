// Shared helpers: the Card builder (SVG + CSS keyframes + embedded font), text,
// colours, dates, a seeded random generator and the short commit hash.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import subsetFont from 'subset-font';

export const MONO = 0.6; // JetBrains Mono advance width, in em

export function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const textWidth = (s, size) => [...String(s)].length * size * MONO;

export function truncate(s, size, maxWidth) {
  const chars = [...String(s)];
  const max = Math.floor(maxWidth / (size * MONO));
  return chars.length <= max ? s : chars.slice(0, Math.max(0, max - 3)).join('') + '...';
}

export function wrap(s, size, maxWidth, maxLines = 2) {
  const max = Math.floor(maxWidth / (size * MONO));
  const lines = [];
  let line = '';
  for (const word of String(s).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if ([...next].length <= max) line = next;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = truncate(`${kept[maxLines - 1]} ${lines[maxLines]}`, size, maxWidth);
    if (!kept[maxLines - 1].endsWith('...')) kept[maxLines - 1] = truncate(kept[maxLines - 1] + ' ...', size, maxWidth);
    return kept;
  }
  return lines;
}

export const shortHash = (text) => createHash('sha1').update(String(text)).digest('hex').slice(0, 7);

export function rng(seedText) {
  let h = 2166136261;
  for (const c of String(seedText)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Spanish dates: "11 jul 2026", "11 jul - 15 ago 2026"
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export const parseDay = (d) => new Date(`${d}T00:00:00Z`);
export const monthName = (d) => {
  const m = MONTHS[parseDay(d).getUTCMonth()];
  return m[0].toUpperCase() + m.slice(1);
};
export function fmtDay(d, withYear = true) {
  const t = parseDay(d);
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}${withYear ? ` ${t.getUTCFullYear()}` : ''}`;
}
export function fmtRange(a, b) {
  if (!a) return 'sin racha activa';
  if (a === b) return fmtDay(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${fmtDay(a, !sameYear)} - ${fmtDay(b)}`;
}
// es-DO groups thousands with a comma, like GitHub does: 1,179
export const fmtNum = (n) => Number(n).toLocaleString('es-DO');

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbToHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/** n evenly spaced colours along the polyline through `stops`. */
export function ramp(stops, n) {
  const rgb = stops.map(hexToRgb);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (rgb.length - 1);
    const k = Math.min(rgb.length - 2, Math.floor(t));
    const f = t - k;
    return rgbToHex(rgb[k].map((v, j) => v + (rgb[k + 1][j] - v) * f));
  });
}

/** Build the theme object used by every card from a palette in config.json. */
export function makeTheme(mode, p) {
  const sq = p.squares;
  const dark = mode === 'dark';
  return {
    mode,
    card: p.card,
    border: p.border,
    text: p.text,
    muted: p.muted,
    squares: sq,
    empty: sq[0],
    accent: sq[3],
    // the brightest-reading square on this background
    lit: dark ? sq[4] : sq[3],
    strong: dark ? sq[4] : sq[4],
    // filled shades ordered from "least" to "most" ink on this background
    filled: sq.slice(1),
  };
}

// ---------------------------------------------------------------------------
// Card builder
// ---------------------------------------------------------------------------

let fontCache = null;
async function fontSources(root) {
  if (!fontCache) {
    const dir = join(root, 'node_modules', '@fontsource', 'jetbrains-mono', 'files');
    fontCache = {
      400: await readFile(join(dir, 'jetbrains-mono-latin-400-normal.woff2')),
      700: await readFile(join(dir, 'jetbrains-mono-latin-700-normal.woff2')),
    };
  }
  return fontCache;
}

const letters = (n) => {
  let out = '';
  n += 1;
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
};

// Entrance timing: every card plays its build once (at this fraction of its old loop length) and
// then stays still, so nothing moves while someone is reading. Reduced motion shows it finished.
// The only exception is Card.loop: a small, slow, continuous motion (the workflow icons and connectors).
// GitHub shows the cards as <img> (no JavaScript, no scroll events reach the SVG), so an entrance
// cannot wait until the card scrolls into view: it starts when the browser loads the image.
export const SPEED = 0.5;

export class Card {
  constructor({ w, h, theme, cycle = 12, title = '', command = '', index = '', frame = true }) {
    Object.assign(this, { w, h, theme, cycle, title, index });
    this.parts = [];
    this.defs = [];
    this.kfs = new Map();
    this.anims = new Map();
    this.extraCss = [];
    this.chars = { 400: new Set(), 700: new Set() };
    if (frame) this.frame();
    if (command) this.command(command);
  }

  add(s) {
    this.parts.push(s);
    return this;
  }

  /** Register a keyframe animation. stops: [["0%,10%", "opacity:0"], ...] */
  frames(name, stops) {
    if (!this.kfs.has(name)) this.kfs.set(name, stops);
    return name;
  }

  /**
   * The standard entrance for a square: hidden until a% of the timeline, pops in with a
   * small overshoot and settles in its finished state for good (it plays once, no loop).
   * `rest` must equal the element's resting (non-animated) style.
   */
  pop(name, a, { from = 'opacity:0;transform:scale(.2)', over = 'opacity:1;transform:scale(1.14)', rest = 'opacity:1;transform:scale(1)' } = {}) {
    return this.frames(name, [
      [`0%,${a}%`, from],
      [`${a + 2.5}%`, over],
      [`${a + 5}%,100%`, rest],
    ]);
  }

  /** Class name for keyframes `name` started after `delay` seconds (rounded). */
  anim(name, delay = 0) {
    const d = Math.max(0, Math.round(delay * 25) / 25);
    const key = `${name}@${d}`;
    // short upper-case ids (A, B, ... Z, AA, AB ...): the header uses them on thousands of squares
    if (!this.anims.has(key)) this.anims.set(key, { id: letters(this.anims.size), name, d });
    return this.anims.get(key).id;
  }

  /**
   * Class name for a discreet continuous motion: keyframes `name` repeat forever every `dur` seconds,
   * starting `delay` seconds after the card loads (absolute, not scaled by SPEED). Keep it small:
   * check.mjs only accepts translations of a few px, scale near 1, opacity of .5 or more, dash flows,
   * and periods of 2 s or longer. prefers-reduced-motion stops it like every other animation.
   */
  loop(name, stops, { dur = 4, delay = 0, ease = 'ease-in-out' } = {}) {
    this.frames(name, stops);
    const d = Math.max(0, Math.round(delay * 25) / 25);
    const key = `loop:${name}@${dur}@${d}@${ease}`;
    if (!this.anims.has(key)) this.anims.set(key, { id: letters(this.anims.size), name, d, loop: { dur, ease } });
    return this.anims.get(key).id;
  }

  css(rule) {
    this.extraCss.push(rule);
  }

  use(text, weight = 400) {
    for (const ch of String(text)) if (ch.trim()) this.chars[weight].add(ch);
  }

  text(str, x, y, { size = 20, weight = 400, fill, anchor, cls, opacity, extra = '' } = {}) {
    this.use(str, weight);
    const attrs = [
      `x="${round(x)}"`,
      `y="${round(y)}"`,
      `font-size="${size}"`,
      weight !== 400 ? `font-weight="${weight}"` : '',
      `fill="${fill || this.theme.text}"`,
      anchor ? `text-anchor="${anchor}"` : '',
      cls ? `class="${cls}"` : '',
      opacity !== undefined ? `opacity="${opacity}"` : '',
      extra,
    ].filter(Boolean);
    return `<text ${attrs.join(' ')}>${esc(str)}</text>`;
  }

  /** Text that types in one character at a time (monospace keeps the layout exact). */
  typed(str, x, y, { size = 20, weight = 400, fill, kf, start = 0, step = 0.05 }) {
    const out = [];
    [...String(str)].forEach((ch, i) => {
      if (!ch.trim()) return;
      out.push(this.text(ch, x + i * size * MONO, y, { size, weight, fill, cls: this.anim(kf, start + i * step) }));
    });
    return out.join('');
  }

  frame() {
    const t = this.theme;
    this.add(`<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>`);
  }

  /** The terminal-style title row shared by every card. */
  command(cmd, { y = 52, x = 40 } = {}) {
    const t = this.theme;
    const kf = this.pop('titleSq', 0);
    t.filled.slice(1, 4).forEach((c, i) => {
      this.add(`<rect x="${x + i * 18}" y="${y - 13}" width="12" height="12" rx="2.5" fill="${c}" class="${this.anim(kf, i * 0.08)}"/>`);
    });
    const fade = this.frames('titleText', [['0%', 'opacity:0'], ['4%,100%', 'opacity:1']]);
    let cx = x + 68;
    // section number (chapter.card), e.g. "1.2", in the accent colour before the command
    if (this.index) {
      this.add(this.text(this.index, cx, y, { size: 17, weight: 700, fill: t.accent, cls: this.anim(fade, 0.1) }));
      cx += textWidth(this.index, 17) + 16;
    }
    this.add(this.text(cmd, cx, y, { size: 19, fill: t.muted, cls: this.anim(fade, 0.2) }));
    // terminal cursor right after the command: it fades in with the title and then stays still (no blinking)
    this.add(`<rect x="${round(cx + textWidth(cmd, 19) + 6)}" y="${y - 15}" width="10" height="19" rx="1.5" fill="${t.lit}" class="${this.anim(fade, 0.3)}"/>`);
  }

  /** Small "Sample data" pill in the top-right corner. */
  sampleLabel(show) {
    if (!show) return;
    const t = this.theme;
    const label = 'Datos de ejemplo';
    const w = textWidth(label, 14) + 20;
    const x = this.w - 36 - w;
    this.add(`<g><rect x="${round(x)}" y="31" width="${round(w)}" height="26" rx="6" fill="none" stroke="${t.accent}" stroke-width="1.5" stroke-dasharray="4 3"/>`);
    this.add(this.text(label, x + 10, 48.5, { size: 14, fill: t.accent }) + '</g>');
  }

  async render(root) {
    const fonts = await fontSources(root);
    const faces = [];
    for (const weight of [400, 700]) {
      if (!this.chars[weight].size) continue;
      const sub = await subsetFont(fonts[weight], [...this.chars[weight]].sort().join(''), { targetFormat: 'woff2' });
      faces.push(`@font-face{font-family:'JBM';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`);
    }
    const kfCss = [...this.kfs].map(([name, stops]) => `@keyframes ${name}{${stops.map(([p, d]) => `${p}{${d}}`).join('')}}`);
    const animCss = [...this.anims.values()].map(
      ({ id, name, d, loop }) =>
        loop
          ? `.${id}{animation:${name} ${round(loop.dur)}s ${loop.ease} ${round(d)}s infinite both}`
          : `.${id}{animation:${name} ${round(this.cycle * SPEED)}s cubic-bezier(.3,.7,.35,1) ${round(d * SPEED)}s 1 both}`,
    );
    const ids = [...this.anims.values()].map(({ id }) => `.${id}`);
    const css = [
      ...faces,
      `text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-ligatures:none;font-feature-settings:'calt' 0,'liga' 0;white-space:pre}`,
      ids.length ? `${ids.join(',')}{transform-box:fill-box;transform-origin:50% 50%}` : '',
      ...this.extraCss,
      ...kfCss,
      ...animCss,
      `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`,
    ].filter(Boolean);
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img">`,
      this.title ? `<title>${esc(this.title)}</title>` : '',
      `<style>${css.join('\n')}</style>`,
      this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '',
      ...this.parts,
      '</svg>',
      '',
    ]
      .filter((s) => s !== '')
      .join('\n');
  }
}

export const round = (n) => Math.round(n * 100) / 100;

/**
 * "YYYY-MM" or "YYYY-MM-DD" -> a relative Spanish date for today ("este mes", "hace 3 meses",
 * "hace 4 años"...). The daily workflow re-renders, so it never goes stale. Any other text is kept as is.
 */
export function relDate(value, now = new Date()) {
  const s = String(value ?? '').trim();
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s);
  if (!m) return s;
  const y = +m[1], mo = +m[2] - 1;
  if (m[3]) {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const days = Math.floor((today - Date.UTC(y, mo, +m[3])) / 86400000);
    if (days <= 0) return 'hoy';
    if (days === 1) return 'ayer';
    if (days < 7) return `hace ${days} días`;
    if (days < 30) return Math.floor(days / 7) === 1 ? 'hace 1 semana' : `hace ${Math.floor(days / 7)} semanas`;
  }
  const months = (now.getUTCFullYear() - y) * 12 + now.getUTCMonth() - mo;
  if (months <= 0) return 'este mes';
  if (months === 1) return 'el mes pasado';
  if (months < 12) return `hace ${months} meses`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'hace 1 año' : `hace ${years} años`;
}
