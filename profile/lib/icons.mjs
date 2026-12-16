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

/**
 * Resolve an icon for a name. `slug` may force a simple-icons slug, or be null to force a line icon.
 * Returns { kind: 'si', path, title } or { kind: 'line', path }.
 */
export function resolveIcon(name, slug) {
  if (slug !== null) {
    const hit = (slug && bySlug.get(slug)) || byTitle.get(String(name).toLowerCase()) || bySlug.get(norm(name));
    if (hit) return { kind: 'si', path: hit.path, title: hit.title };
  }
  const key = LINE_ALIASES[String(slug || name).toLowerCase()] || LINE_ALIASES[String(name).toLowerCase()];
  return { kind: 'line', path: LINE[key] || LINE.code };
}

/** SVG markup for an icon drawn at (x, y) with the given size and colour. */
export function iconSvg(icon, x, y, size, color, cls = '') {
  const s = size / 24;
  const c = cls ? ` class="${cls}"` : '';
  if (icon.kind === 'si') return `<g${c}><path transform="translate(${x} ${y}) scale(${s})" d="${icon.path}" fill="${color}"/></g>`;
  return `<g${c}><path transform="translate(${x} ${y}) scale(${s})" d="${icon.path}" fill="none" stroke="${color}" stroke-width="${(1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
