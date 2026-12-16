// Logos come from simple-icons. When simple-icons has no logo for a name
// (it removed some brands, e.g. Java, AWS, LinkedIn), a simple line icon is drawn.
import * as si from 'simple-icons';

const all = Object.values(si).filter((v) => v && typeof v === 'object' && v.path && v.slug);
const bySlug = new Map(all.map((i) => [i.slug, i]));
const byTitle = new Map(all.map((i) => [i.title.toLowerCase(), i]));
const norm = (s) => String(s).toLowerCase().replace(/#/g, 'sharp').replace(/\+/g, 'plus').replace(/\./g, 'dot').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

// 24x24 line drawings, stroke only.
const LINE = {
  java: 'M5 10h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-1 1.2 1 2 0 3.5M11.5 3.5c-1 1.2 1 2 0 3.5',
  cloud: 'M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.5 4.5 0 0 0 7 18z',
  linkedin: 'M4 4h16v16H4zM8 10.5V16M8 7.6v.2M11.5 16v-5.5M11.5 13a2.5 2.5 0 0 1 5 0V16',
  email: 'M3 6h18v12H3zM3 6l9 7 9-7',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  csharp: 'M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5zM12.6 9.4a3 3 0 1 0 0 5.2M15.4 10.3v3.4M17.4 10.3v3.4M14.6 11.3h3.6M14.6 12.7h3.6',
};
const LINE_ALIASES = { 'c#': 'csharp', csharp: 'csharp', java: 'java', aws: 'cloud', 'amazon web services': 'cloud', cloud: 'cloud', linkedin: 'linkedin', email: 'email', mail: 'email', 'e-mail': 'email' };

// Official colours for the line icons (brands simple-icons no longer ships)
const LINE_COLORS = { csharp: '#9B4F96', java: '#E76F00', cloud: '#FF9900' };

// Filled marks drawn here because simple-icons removed them; holes use the even-odd rule.
const FILLED = {
  linkedin: {
    hex: '#0A66C2',
    path: 'M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z',
  },
  email: {
    hex: '#0078D4',
    path: 'M3 4h18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3.6 7.2v1.9l8.4 5.4 8.4-5.4V7.2L12 12.6z',
  },
};
const FILLED_ALIASES = { linkedin: 'linkedin', email: 'email', mail: 'email', 'e-mail': 'email', correo: 'email' };

/**
 * Resolve an icon for a name. `slug` may force a simple-icons slug, or be null to skip simple-icons.
 * Returns { kind: 'si' | 'fill' | 'line', path, title?, hex } where hex is the official colour.
 */
export function resolveIcon(name, slug) {
  const lower = String(slug || name).toLowerCase();
  const filled = FILLED_ALIASES[lower] || FILLED_ALIASES[String(name).toLowerCase()];
  if (filled) return { kind: 'fill', path: FILLED[filled].path, hex: FILLED[filled].hex };
  if (slug !== null) {
    const hit = (slug && bySlug.get(slug)) || byTitle.get(String(name).toLowerCase()) || bySlug.get(norm(name));
    if (hit) return { kind: 'si', path: hit.path, title: hit.title, hex: `#${hit.hex}` };
  }
  const key = LINE_ALIASES[lower] || LINE_ALIASES[String(name).toLowerCase()];
  return { kind: 'line', path: LINE[key] || LINE.code, hex: LINE_COLORS[key] || null };
}

// --- colour contrast --------------------------------------------------------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/**
 * The official colour, nudged only as much as needed to reach `min` contrast on `bg`
 * (3:1 is the WCAG level for icons): darker on light backgrounds, lighter on dark ones.
 */
export function readable(color, bg, min = 3) {
  if (!color) return null;
  // black logos (Next.js, GitHub...) turn soft white on dark backgrounds, as on github.com
  if (lum(color) < 0.03 && lum(bg) <= 0.4) return '#E6EDF5';
  const target = lum(bg) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  const base = rgb(color);
  for (let k = 0; k <= 1.0001; k += 0.04) {
    const c = hex(base.map((v, i) => v + (target[i] - v) * k));
    if (contrast(c, bg) >= min) return c;
  }
  return hex(target);
}

/** SVG markup for an icon drawn at (x, y) with the given size and colour. */
export function iconSvg(icon, x, y, size, color, cls = '') {
  const s = size / 24;
  const c = cls ? ` class="${cls}"` : '';
  const at = `transform="translate(${x} ${y}) scale(${s})"`;
  if (icon.kind === 'si') return `<g${c}><path ${at} d="${icon.path}" fill="${color}"/></g>`;
  if (icon.kind === 'fill') return `<g${c}><path ${at} d="${icon.path}" fill="${color}" fill-rule="evenodd"/></g>`;
  return `<g${c}><path ${at} d="${icon.path}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
