// Draws every card in light and dark into profile/cards/ and writes README.md.
// Almost everything is made of squares; each SVG animates with CSS keyframes only.
import { mkdir, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Card, SPEED, makeTheme, ramp, rng, shortHash, textWidth, truncate, wrap, fmtNum, fmtRange, fmtDay, monthName, parseDay, esc, MONO, relDate } from './lib/svg.mjs';
import { lineCols, lineCells, LINE_ROWS } from './lib/pixelfont.mjs';
import { resolveIcon, iconSvg, readable } from './lib/icons.mjs';
import { loadPhoto, GRID } from './lib/photo.mjs';
import { loadData } from './lib/data.mjs';
import { loadLogo } from './lib/logo.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await readFile(join(root, 'profile', 'config.json'), 'utf8'));
const data = await loadData(root, cfg);
const photo = await loadPhoto(root, cfg.photo || {});
// project logos, prepared once per theme (see lib/logo.mjs)
const logos = {};
for (const p of cfg.projects || []) if (p.logo) logos[p.name] = await loadLogo(root, p.logo, { light: cfg.theme.light.text, dark: cfg.theme.dark.text });
const FULL = 1280;
const HALF = 630;

// GitHub linguist colours for the project language dot (fetched colours win when available)
const LANG_COLORS = {
  Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', Java: '#B07219', Kotlin: '#A97BFF', Dart: '#00B4AB',
  Go: '#00ADD8', Rust: '#DEA584', 'C#': '#178600', 'C++': '#F34B7D', C: '#555555', PHP: '#4F5D95', Ruby: '#701516',
  Swift: '#F05138', HTML: '#E34C26', CSS: '#663399', SCSS: '#C6538C', Shell: '#89E051', Vue: '#41B883', Svelte: '#FF3E00',
};
const langColor = (name) => data.languages.find((l) => l.name === name)?.color || LANG_COLORS[name] || null;

// ---------------------------------------------------------------------------
// 1. Header
// ---------------------------------------------------------------------------
function header(t) {
  const W = FULL, H = 420;
  const c = new Card({ w: W, h: H, theme: t, cycle: 14, title: `${cfg.name} - ${cfg.role}${cfg.tagline ? ` - ${cfg.tagline}` : ""} - ${cfg.location}` });
  const pop = c.pop('sq', 0);
  const ripple = (x, y) => 1.5 * (0.85 * (x / W) + 0.15 * (y / H));

  // photo: 40x40 rounded squares in 7 shades, flipped so it reads as a face in both modes
  const P = 8, px0 = 48, py0 = 50;
  // in dark mode start the ramp a little above the dimmest square so dark clothes still stand out from the empty squares
  const shades = t.mode === 'dark' ? ramp([ramp([t.filled[0], t.filled[1]], 3)[1], ...t.filled.slice(1)], 7) : ramp(t.filled, 7);
  // ~4,500 squares: each shape is defined once and reused with <use>, colours are CSS classes and
  // rows share one translate, so the file stays light without changing a single pixel
  const fills = new Map();
  const fillCls = (hex) => {
    if (!fills.has(hex)) {
      fills.set(hex, `f${fills.size.toString(36)}`);
      c.css(`.${fills.get(hex)}{fill:${hex}}`);
    }
    return fills.get(hex);
  };
  c.defs.push(`<rect id="p" width="${P - 1.2}" height="${P - 1.2}" rx="1.6"/>`);
  // cells: [{ x, fill, cls }] -> one row group; the row's most common fill is set once on the group
  const rowGroup = (y, href, cells) => {
    const count = new Map();
    for (const cl of cells) count.set(cl.fill, (count.get(cl.fill) || 0) + 1);
    const common = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const body = cells.map((cl) => `<use href="${href}" x="${cl.x}" class="${cl.fill === common ? '' : fillCls(cl.fill) + ' '}${cl.cls}"/>`).join('');
    return `<g transform="translate(0 ${y})" class="${fillCls(common)}">${body}</g>`;
  };
  const photoRows = [];
  for (let r = 0; r < GRID; r++) {
    const y = py0 + r * P;
    const row = [];
    for (let q = 0; q < GRID; q++) {
      const lv = photo.levels[r * GRID + q];
      const x = px0 + q * P;
      row.push({ x, fill: lv < 0 ? t.empty : shades[t.mode === 'dark' ? lv : 6 - lv], cls: c.anim(pop, ripple(x, y)) });
    }
    photoRows.push(rowGroup(y, '#p', row));
  }
  c.add(`<g>${photoRows.join('')}</g>`);
  if (!photo.found) {
    c.add(c.text(`añade tu foto: ${cfg.photo?.path || 'profile/avatar.jpg'}`, px0 + (GRID * P) / 2, py0 + GRID * P + 26, { size: 14, fill: t.muted, anchor: 'middle' }));
  }

  // name: pixel font on a contribution-graph grid
  const gx = 420, gy = 36, availW = W - gx - 40, availH = 232;
  // try every way of splitting the name into 1-3 lines and keep the one with the biggest squares
  const fit = (lns) => {
    const rows = 2 + lns.length * LINE_ROWS + (lns.length - 1);
    const cols = Math.max(...lns.map(lineCols));
    return { lines: lns, rows, cell: Math.min(12, Math.floor(availW / (cols + 2)), Math.floor(availH / rows)) };
  };
  const splits = (words, n) => {
    if (n === 1) return [[words.join(' ')]];
    const out = [];
    for (let k = 1; k <= words.length - n + 1; k++) for (const rest of splits(words.slice(k), n - 1)) out.push([words.slice(0, k).join(' '), ...rest]);
    return out;
  };
  const words = String(cfg.name).trim().split(/\s+/);
  const options = Array.isArray(cfg.nameLines) && cfg.nameLines.length
    ? [fit(cfg.nameLines)]
    : [1, 2, 3].filter((n) => n <= words.length).flatMap((n) => splits(words, n).map(fit));
  const best = options.reduce((a, b) => (b.cell > a.cell ? b : a));
  const { lines, rows } = best;
  const cell = Math.max(4, best.cell);
  const cols = Math.floor(availW / cell);
  const lit = new Set();
  lines.forEach((ln, li) => lineCells(ln).forEach(([x, y]) => lit.add(`${x + 1},${y + 1 + li * (LINE_ROWS + 1)}`)));

  const dim = c.frames('dim', [
    ['0%', 'opacity:0;transform:scale(.2)'],
    ['2.5%', 'opacity:1;transform:scale(1.14)'],
    ['5%,14%', 'opacity:1;transform:scale(1)'],
    ['22%,100%', 'opacity:.4;transform:scale(1)'],
  ]);
  // resting opacity of the dimmed squares lives on their own animation classes (see below)
  const litKf = c.pop('lit', 12, { from: 'opacity:0;transform:scale(.5)', over: 'opacity:1;transform:scale(1.25)' });
  // background: the real contribution calendar of the last year (weeks left to right, days top to
  // bottom), scaled up to fill the grid behind the name. Only the levels GitHub already shows publicly.
  const calWeeks = [];
  if (data.calendar.length) {
    const first = parseDay(data.calendar[0].date).getTime();
    const firstSunday = first - parseDay(data.calendar[0].date).getUTCDay() * 86400000;
    for (const d of data.calendar) {
      const w = Math.floor((parseDay(d.date).getTime() - firstSunday) / (7 * 86400000));
      (calWeeks[w] ||= [0, 0, 0, 0, 0, 0, 0])[parseDay(d.date).getUTCDay()] = d.level;
    }
  }
  const calLevel = (q, r) => {
    if (!calWeeks.length) return 0;
    const week = calWeeks[Math.min(calWeeks.length - 1, Math.floor((q * calWeeks.length) / cols))] || [];
    return week[Math.min(6, Math.floor((r * 7) / rows))] || 0;
  };
  const base = [], over = [], clip = [];
  const dimCls = new Set();
  const s = cell - 2;
  c.defs.push(`<rect id="g" width="${s}" height="${s}" rx="2"/>`);
  for (let r = 0; r < rows; r++) {
    const rowBase = [], rowOver = [];
    for (let q = 0; q < cols; q++) {
      const x = gx + q * cell, y = gy + r * cell;
      const on = lit.has(`${q},${r}`);
      // a one-square clear margin around the letters keeps the name crisp
      const near = !on && [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => lit.has(`${q + dx},${r + dy}`)));
      // busiest days use the 4th shade at most, so the dimmed background stays blue and never competes with the name
      const lv = near ? 0 : Math.min(3, calLevel(q, r));
      const d = ripple(x, y);
      let cls = c.anim(pop, d);
      if (!on) {
        cls = c.anim(dim, d);
        dimCls.add(cls);
      }
      rowBase.push({ x, fill: t.squares[lv], cls });
      if (on) {
        rowOver.push({ x, fill: t.lit, cls: c.anim(litKf, (q / cols) * 1.4) });
        clip.push(`M${x} ${y}h${s}v${s}h-${s}z`);
      }
    }
    const y = gy + r * cell;
    base.push(rowGroup(y, '#g', rowBase));
    if (rowOver.length) over.push(rowGroup(y, '#g', rowOver));
  }
  // dimmed squares rest at 40% (shown with reduced motion, or where CSS animations don't run)
  c.css(`${[...dimCls].map((k) => '.' + k).join(',')}{opacity:.4}`);
  c.add(`<g>${base.join('')}</g><g>${over.join('')}</g>`);
  // soft light sweeping across the lit squares
  const gw = cols * cell, gh = rows * cell;
  c.defs.push(
    // the sweep only needs the letters' area: one path of plain squares instead of hundreds of elements
    `<clipPath id="nameClip"><path d="${clip.join('')}"/></clipPath>`,
    `<linearGradient id="sweep" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".75"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`,
  );
  const sweep = c.frames('sweep', [
    ['0%,27%', 'opacity:0;transform:translateX(0)'],
    ['28%', 'opacity:1;transform:translateX(0)'],
    ['44%', `opacity:1;transform:translateX(${gw + 200}px)`],
    ['45%,100%', `opacity:0;transform:translateX(${gw + 200}px)`],
  ]);
  c.css('.sw{opacity:0}');
  c.add(`<g clip-path="url(#nameClip)"><rect x="${gx - 200}" y="${gy}" width="200" height="${gh}" fill="url(#sweep)" class="sw ${c.anim(sweep, 0)}"/></g>`);

  // role and location
  const fade = c.frames('fadeUp', [
    ['0%,8%', 'opacity:0;transform:translateY(10px)'],
    ['14%,100%', 'opacity:1;transform:translateY(0)'],
  ]);
  // role on the first line; the tagline (or whatever follows " | " in the role) underneath
  const [role1, ...rest] = String(cfg.role).split(/\s+\|\s+/);
  const second = cfg.tagline ? String(cfg.tagline) : rest.join(' | ');
  const roleLines = second ? [role1, second] : wrap(cfg.role, 24, availW, 2);
  let y = gy + gh + 44;
  c.add(c.text(truncate(roleLines[0], 30, availW), gx, y, { size: 30, weight: 700, cls: c.anim(fade, 0) }));
  if (roleLines[1]) {
    y += 34;
    // one line if it fits at 19px or more; otherwise two lines at 20px (smaller would be hard to read on GitHub)
    const one = [22, 21, 20, 19].find((s) => textWidth(roleLines[1], s) <= availW);
    // two lines split at the word boundary that leaves them closest in length
    const balanced = (text) => {
      const w = text.split(/\s+/);
      let best = null;
      for (let k = 1; k < w.length; k++) {
        const pair = [w.slice(0, k).join(' '), w.slice(k).join(' ')];
        const longest = Math.max(...pair.map((p) => textWidth(p, 20)));
        if (longest <= availW && (!best || longest < best.longest)) best = { pair, longest };
      }
      return best ? best.pair : wrap(text, 20, availW, 2);
    };
    const lines = one ? [roleLines[1]] : balanced(roleLines[1]);
    lines.forEach((line, k) => {
      if (k) y += 26;
      c.add(c.text(line, gx, y, { size: one || 20, fill: t.muted, cls: c.anim(fade, 0.15 + k * 0.1) }));
    });
  }
  y += 37;
  const pin = ['.###.', '#...#', '#.#.#', '#...#', '.#.#.', '..#..'];
  const pinCells = [];
  pin.forEach((row, r) => [...row].forEach((ch, q) => ch === '#' && pinCells.push(`<rect x="${gx + q * 3.6}" y="${y - 19 + r * 3.6}" width="3" height="3" rx=".6" fill="${t.lit}"/>`)));
  c.add(`<g class="${c.anim(fade, 0.3)}">${pinCells.join('')}${c.text(truncate(cfg.location, 20, availW - 30), gx + 30, y, { size: 20, fill: t.muted })}</g>`);
  return c;
}

// ---------------------------------------------------------------------------
// 2. About: git log --graph
// ---------------------------------------------------------------------------
function about(t) {
  const items = cfg.about || [];
  const W = FULL, top = 118, rowH = 84, sub = 30;
  const H = top + Math.max(0, items.length - 1) * rowH + sub + 48;
  const c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'git log --graph --decorate', index: SECTION.about, title: 'Sobre mí, como un git log' });
  const bx = 66, y1 = top - 6, y2 = top + (items.length - 1) * rowH + sub + 12, L = y2 - y1;
  const drawFrac = 30;
  c.frames('branch', [
    ['0%', `opacity:1;stroke-dashoffset:${L}`],
    [`${drawFrac}%,100%`, 'opacity:1;stroke-dashoffset:0'],
  ]);
  c.add(`<line x1="${bx}" y1="${y1}" x2="${bx}" y2="${y2}" stroke="${t.squares[2]}" stroke-width="4" stroke-dasharray="${L}" class="${c.anim('branch', 0)}"/>`);
  // conventional-commit style type: a small pill with a square in its own shade
  const typeColor = { feat: t.filled[3], perf: t.filled[2], learn: t.filled[1], fix: t.filled[2], docs: t.filled[1], init: t.muted };
  const pillW = (type) => (type ? 27 + textWidth(type, 15) + 11 : 0);
  // biggest font (21 down to 16) at which every first line fits the card
  const fits = (sz) =>
    items.every((it, i) => 100 + (8 + (i === 0 ? 15 : 0)) * sz * MONO + (it.type ? pillW(it.type) + 12 : 0) + [...it.message].length * sz * MONO <= W - 40);
  const size = [21, 20, 19, 18, 17, 16].find(fits) || 16, cw = size * MONO;
  items.forEach((it, i) => {
    const y = top + i * rowH;
    const a = Math.round(((y - y1) / L) * drawFrac);
    const rowKf = c.pop(`row${i}`, a, { from: 'opacity:0;transform:translateX(-14px)', over: 'opacity:1;transform:translateX(2px)', rest: 'opacity:1;transform:translateX(0)' });
    const nodeKf = c.pop(`node${i}`, a);
    c.add(`<rect x="${bx - 10}" y="${y - 17}" width="20" height="20" rx="4" fill="${i === 0 ? t.lit : t.squares[3]}" stroke="${t.card}" stroke-width="3" class="${c.anim(nodeKf, 0)}"/>`);
    const hash = shortHash(it.message);
    let x = 100;
    const parts = [c.text(hash, x, y, { size, fill: t.accent })];
    x += 8 * cw;
    const bodyX = x;
    if (i === 0) {
      parts.push(c.text('(HEAD -> main)', x, y, { size, weight: 700, fill: t.lit }));
      x += 15 * cw;
    }
    if (it.type) {
      const w = pillW(it.type);
      parts.push(
        `<rect x="${x}" y="${y - 19}" width="${w}" height="26" rx="6" fill="${t.empty}" stroke="${t.border}" stroke-width="1.2"/>` +
          `<rect x="${x + 10}" y="${y - 11}" width="10" height="10" rx="2" fill="${typeColor[it.type] || t.filled[2]}"/>` +
          c.text(it.type, x + 27, y - 1, { size: 15, weight: 700, fill: t.text }),
      );
      x += w + 12;
    }
    parts.push(c.text(truncate(it.message, size, W - 40 - x), x, y, { size }));
    // second line: the commit body on the left, the automatic relative date on the right
    const date = relDate(it.date);
    const dateW = textWidth(date, 18);
    if (it.detail) parts.push(c.text(truncate(it.detail, 18, W - 40 - dateW - 32 - bodyX), bodyX, y + sub, { size: 18, fill: t.muted }));
    if (date) parts.push(c.text(date, W - 40, y + sub, { size: 18, fill: t.muted, anchor: 'end' }));
    c.add(`<g class="${c.anim(rowKf, 0.1)}">${parts.join('')}</g>`);
  });
  return c;
}

// ---------------------------------------------------------------------------
// 2b. How I work: cat ~/workflow.md, a pipeline that lights up step by step
// ---------------------------------------------------------------------------
// 9x7 pixel icons, drawn with squares (stack areas)
const STEP_ICONS = {
  data: ['.#######.', '#.......#', '#########', '#.......#', '#########', '#.......#', '.#######.'],
  test: ['........#', '.......##', '#.....##.', '##...##..', '.##.##...', '..###....', '...#.....'],
  code: ['#........', '.#.......', '..#......', '...#.....', '..#......', '.#.......', '#...#####'],
  browser: ['#########', '#.#.#...#', '#########', '#.......#', '#.......#', '#.......#', '#########'],
  server: ['#########', '#.#.....#', '#########', '.........', '#########', '#.#.....#', '#########'],
  cloud: ['...###...', '..#...#..', '.#.....#.', '##.....##', '#.......#', '#.......#', '.#######.'],
  step: ['.........', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..', '.........'],
};
const STEP_KEYS = [
  [/dise|design|plan/, 'design'], [/api|backend|servicio/, 'api'], [/dato|data|db|base/, 'data'],
  [/prueba|test|qa/, 'test'], [/docker|contenedor|container|build/, 'container'], [/desplie|deploy|release|prod/, 'deploy'],
];
const PRINCIPLE_KEYS = [
  [/segur|secur|acceso|auth/, 'lock'], [/c[oó]dig|code|arquitect/, 'code'], [/entreg|deliver|desplie|deploy/, 'deploy'],
  [/prueba|test|calidad|qa/, 'test'], [/dato|data/, 'data'], [/dise|design/, 'design'],
];
const AREA_KEYS = [
  [/lengua|language|c[oó]dig/, 'code'], [/front|web|ui/, 'browser'], [/back|servidor|server|api/, 'server'],
  [/dato|data|db|base/, 'data'], [/devops|cloud|nube|infra|deploy/, 'cloud'], [/test|prueba/, 'test'],
];
const iconFor = (keys, name, forced) => STEP_ICONS[forced] || STEP_ICONS[(keys.find(([re]) => re.test(String(name).toLowerCase())) || [])[1]] || STEP_ICONS.step;

// Workflow icons: clean 24x24 vector drawings, solid round strokes (no dots), coloured per theme
const VECTOR_ICONS = {
  // fountain-pen nib
  design: 'M8 3h8l3.5 8L12 21 4.5 11z M12 21v-7.3 M13.7 12a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0z',
  // { }
  api: 'M8 3.5H7a2 2 0 0 0-2 2V9a3 3 0 0 1-2 3 3 3 0 0 1 2 3v3.5a2 2 0 0 0 2 2h1 M16 3.5h1a2 2 0 0 1 2 2V9a3 3 0 0 0 2 3 3 3 0 0 0-2 3v3.5a2 2 0 0 1-2 2h-1',
  // database cylinder
  data: 'M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3z M4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6 M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3',
  // check in a circle
  test: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M8 12.3l2.7 2.7 5.5-5.5',
  // shipping container with ribs
  container: 'M4 6.5h16a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 16V8A1.5 1.5 0 0 1 4 6.5z M6.5 9.5v5 M10.2 9.5v5 M13.8 9.5v5 M17.5 9.5v5',
  // rocket
  deploy: 'M12 2.5c3.2 2.3 4.8 5.8 4.6 10.5L14.5 17h-5l-2.1-4C7.2 8.3 8.8 4.8 12 2.5z M13.6 9.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0z M7.6 12.5L5 15v3.5l3.6-2 M16.4 12.5L19 15v3.5l-3.6-2 M10.5 19.5L12 22l1.5-2.5',
  // padlock
  lock: 'M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-7A1.5 1.5 0 0 1 6.5 11z M8 11V7.5a4 4 0 0 1 8 0V11 M12 15v2.5',
  // </>
  code: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M13.5 5l-3 14',
  step: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
};
const vectorFor = (keys, name, forced) => VECTOR_ICONS[forced] || VECTOR_ICONS[(keys.find(([re]) => re.test(String(name).toLowerCase())) || [])[1]] || VECTOR_ICONS.step;
const stepIcon = (s) => vectorFor(STEP_KEYS, s.name, s.icon);
/** A VECTOR_ICONS drawing at (x, y), `size` px wide, stroked in `color`; `sw` is the stroke in icon units. */
const vectorIcon = (d, x, y, size, color, sw = 1.7) =>
  `<path transform="translate(${round2(x)} ${round2(y)}) scale(${round2(size / 24)})" d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;

/**
 * A 9x7 pixel icon drawn with squares of size P. With `lit`, a dim copy sits underneath and the lit
 * squares appear in a diagonal sweep (top-left first); without it the icon is drawn once in `fill`.
 */
function pixelIcon(c, icon, x, y, P, { fill, dim, kf, delay = 0, step = 0.02, gapPx = P * 0.2 } = {}) {
  const s = round2(P - gapPx), rx = round2(Math.max(0.8, P * 0.2));
  const under = [], over = [];
  icon.forEach((row, r) => [...row].forEach((ch, q) => {
    if (ch !== '#') return;
    const px = round2(x + q * P), py = round2(y + r * P);
    if (dim) under.push(`<rect x="${px}" y="${py}" width="${s}" height="${s}" rx="${rx}" fill="${dim}"/>`);
    over.push(`<rect x="${px}" y="${py}" width="${s}" height="${s}" rx="${rx}" fill="${fill}"${kf ? ` class="${c.anim(kf, delay + (q + r) * step)}"` : ''}/>`);
  }));
  return (under.length ? `<g>${under.join('')}</g>` : '') + `<g>${over.join('')}</g>`;
}

function workflow(t) {
  const wf = cfg.workflow || {};
  const steps = (wf.steps || []).slice(0, 6).map((s) => (typeof s === 'string' ? { name: s } : s));
  const principles = (wf.principles || []).slice(0, 4);
  const W = FULL, boxW = 136, boxH = 112, mx = 48, by = 86;
  const n = Math.max(1, steps.length);
  const gap = n > 1 ? (W - 2 * mx - n * boxW) / (n - 1) : 0;
  const py = by + boxH + 84;
  const rowH = 36;
  const H = py + Math.max(0, principles.length - 1) * rowH + 50;
  const c = new Card({ w: W, h: H, theme: t, cycle: 14, command: 'cat ~/workflow.md', index: SECTION.workflow, title: 'Cómo trabajo' });
  // entrance, played once: the boxes rise in one after another, then each step lights up in turn
  // (its icon, its number and name, then the connector to the next step drawing towards it)
  const rise = c.pop('rise', 0, { from: 'opacity:0;transform:translateY(14px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  const stepAt = (k) => 8 + k * 5.5;
  // after the entrance, a discreet continuous motion (stopped by prefers-reduced-motion):
  // the icons float 2px up and down in a slow wave along the pipeline, and a soft highlight
  // travels along each connector. Small amplitude, inside the boxes and lines, never over text.
  const settled = c.cycle * SPEED * ((stepAt(n - 1) + 12) / 100);
  const iconSize = 60;
  const cy = by + boxH / 2;
  steps.forEach((st, k) => {
    const x = round2(mx + k * (boxW + gap));
    const lit = c.pop(`step${k}`, stepAt(k), { from: 'opacity:0;transform:scale(.6)', over: 'opacity:1;transform:scale(1.08)' });
    const fadeIn = c.pop(`lbl${k}`, stepAt(k) + 1, { from: 'opacity:0;transform:translateY(6px)', over: 'opacity:1;transform:translateY(-1px)', rest: 'opacity:1;transform:translateY(0)' });
    c.add(`<rect x="${x}" y="${by}" width="${boxW}" height="${boxH}" rx="12" fill="${t.empty}" stroke="${t.border}" stroke-width="1.5" class="${c.anim(rise, k * 0.12)}"/>`);
    const float = c.loop('float', [['0%,100%', 'transform:translateY(0)'], ['50%', 'transform:translateY(-2px)']], { dur: 4.2, delay: settled + k * 0.35 });
    const ix = x + (boxW - iconSize) / 2, iy = by + (boxH - iconSize) / 2 + 3;
    c.add(`<g class="${float}"><g class="${c.anim(lit, 0)}">${vectorIcon(stepIcon(st), ix, iy, iconSize, t.lit, 1.5)}</g></g>`);
    // step number in the corner of the box
    c.add(c.text(String(k + 1).padStart(2, '0'), x + 12, by + 22, { size: 13, weight: 700, fill: t.accent, cls: c.anim(fadeIn, 0) }));
    c.add(c.text(truncate(st.name, 19, boxW + gap - 12), x + boxW / 2, by + boxH + 34, { size: 19, weight: 700, anchor: 'middle', cls: c.anim(fadeIn, 0.05) }));
    // connector to the next step: a solid line that draws towards the next box and ends in an arrowhead
    if (k < n - 1) {
      const x0 = round2(x + boxW + 12), x1 = round2(x + boxW + gap - 12), L = round2(x1 - 3 - x0);
      const draw = c.frames(`link${k}`, [[`0%,${stepAt(k) + 2.5}%`, `stroke-dashoffset:${L}`], [`${stepAt(k) + 6}%,100%`, 'stroke-dashoffset:0']]);
      c.add(`<line x1="${x0}" y1="${cy}" x2="${round2(x1 - 3)}" y2="${cy}" stroke="${t.filled[0]}" stroke-width="3" stroke-linecap="round"/>`);
      c.add(`<line x1="${x0}" y1="${cy}" x2="${round2(x1 - 3)}" y2="${cy}" stroke="${t.filled[2]}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${L} ${L}" class="${c.anim(draw, 0)}"/>`);
      const headIn = c.pop(`head${k}`, stepAt(k) + 5.5, { from: 'opacity:0;transform:translateX(-4px)', over: 'opacity:1;transform:translateX(1px)', rest: 'opacity:1;transform:translateX(0)' });
      c.add(`<path d="M${round2(x1 - 6)} ${cy - 6}l6 6-6 6" fill="none" stroke="${t.filled[2]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="${c.anim(headIn, 0)}"/>`);
      // the travelling highlight: one short dash that runs along the line, then waits off the end
      const seg = 10;
      const flow = c.loop(`flow${k}`, [['0%', `opacity:.9;stroke-dashoffset:${seg + 3}`], ['70%,100%', `opacity:.9;stroke-dashoffset:${round2(-L - 3)}`]], { dur: 2.8, delay: settled + 0.2 + k * 0.4, ease: 'ease-in-out' });
      c.add(`<line x1="${x0}" y1="${cy}" x2="${round2(x1 - 3)}" y2="${cy}" stroke="${t.lit}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${seg} ${round2(L + seg)}" opacity="0" class="${flow}"/>`);
    }
  });
  // principles: key / value lines under the pipeline, each with its own vector icon in the same style
  const keyW = Math.max(0, ...principles.map((p) => [...String(p.key)].length)) + 3;
  const lineIn = c.pop('lineIn', stepAt(n - 1) + 6, { from: 'opacity:0;transform:translateX(-12px)', over: 'opacity:1;transform:translateX(1px)', rest: 'opacity:1;transform:translateX(0)' });
  const pSize = 24;
  principles.forEach((p, k) => {
    const y = py + k * rowH;
    const kx = mx + pSize + 16;
    const vx = kx + keyW * 20 * MONO;
    c.add(
      `<g class="${c.anim(lineIn, k * 0.18)}">` +
        vectorIcon(vectorFor(PRINCIPLE_KEYS, p.key, p.icon), mx, y - 19, pSize, t.lit, 2) +
        c.text(String(p.key), kx, y, { size: 20, weight: 700, fill: t.accent }) +
        c.text(truncate(String(p.value), 20, W - 40 - vx), vx, y, { size: 20 }) +
        '</g>',
    );
  });
  return c;
}

// ---------------------------------------------------------------------------
// 3. Stack
// ---------------------------------------------------------------------------
// stack in config.json is either a plain list or { "area": [tools...] }; returns [{ name, icon, cat }]
function stackList() {
  const raw = cfg.stack || [];
  const norm = (x, cat = null) => ({ ...(typeof x === 'string' ? { name: x } : x), cat });
  const list = Array.isArray(raw) ? raw.map((x) => norm(x)) : Object.entries(raw).flatMap(([cat, tools]) => tools.map((x) => norm(x, cat)));
  return list.slice(0, 16);
}

function stack(t) {
  const list = stackList();
  const W = FULL;
  const grouped = list.some((x) => x.cat);
  const tileOf = (x, tx, ty, tile, k) => {
    const icon = resolveIcon(x.name, x.icon);
    const color = readable(icon.hex || t.lit, t.empty); // official colour, nudged only if it would not read
    const iconSize = Math.round(tile * 0.4);
    return (
      `<g class="${k}"><rect x="${round2(tx)}" y="${round2(ty)}" width="${tile}" height="${tile}" rx="10" fill="${t.empty}" stroke="${t.border}" stroke-width="1.5"/>` +
      iconSvg(icon, round2(tx + (tile - iconSize) / 2), round2(ty + tile * 0.17), iconSize, color) +
      c.text(truncate(x.name, 16, tile - 12), tx + tile / 2, ty + tile - 18, { size: 16, anchor: 'middle' }) +
      '</g>'
    );
  };
  let c;
  // tiles rise into place one after another (played once, no flipping or flashing)
  const flipKf = () => c.pop('tileIn', 0, { from: 'opacity:0;transform:translateY(12px) scale(.94)', over: 'opacity:1;transform:translateY(-2px) scale(1.02)', rest: 'opacity:1;transform:translateY(0) scale(1)' });
  // high-level summary on the right of the title row: how many tools and areas
  const summary = () => {
    const areas = new Set(list.map((x) => x.cat).filter(Boolean)).size;
    const label = `${list.length} ${list.length === 1 ? 'tecnología' : 'tecnologías'}${areas ? ` · ${areas} ${areas === 1 ? 'área' : 'áreas'}` : ''}`;
    c.add(c.text(label, W - 44, 52, { size: 17, fill: t.muted, anchor: 'end', cls: c.anim(c.frames('titleText', [['0%', 'opacity:0'], ['4%,100%', 'opacity:1']]), 0.3) }));
  };

  if (!grouped) {
    // plain list: 8 tiles per row, as before
    const per = 8, tile = 128, mx = 48, gap = (W - 2 * mx - per * tile) / (per - 1);
    const rows = Math.max(1, Math.ceil(list.length / per)), top = 88;
    const H = Math.round(top + rows * tile + (rows - 1) * gap + 40);
    c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'ls ~/stack', index: SECTION.stack, title: `Tecnologías: ${list.map((x) => x.name).join(', ')}` });
    const flip = flipKf();
    summary();
    list.forEach((x, i) => c.add(tileOf(x, mx + (i % per) * (tile + gap), top + Math.floor(i / per) * (tile + gap), tile, c.anim(flip, i * 0.08))));
    return c;
  }

  // grouped: each area is its own outlined block (label + count + tiles); blocks sit further apart
  // than the tiles inside them, so it is clear where each area starts and ends
  const groups = [];
  for (const x of list) {
    const g = groups[groups.length - 1];
    if (g && g.cat === x.cat) g.items.push(x);
    else groups.push({ cat: x.cat, items: [x] });
  }
  const per = 8, gIn = 14, gOut = 34, pad = 14, labelH = 42, rowGap = 26, maxW = W - 88;
  const rows = [];
  for (const g of groups) {
    for (let k = 0; k < g.items.length; k += per) {
      const part = { cat: g.cat, items: g.items.slice(k, k + per) };
      const row = rows[rows.length - 1];
      if (row && row.reduce((n, p) => n + p.items.length, 0) + part.items.length <= per) row.push(part);
      else rows.push([part]);
    }
  }
  const fixed = (row) => row.reduce((n, p) => n + (p.items.length - 1) * gIn + 2 * pad, 0) + (row.length - 1) * gOut;
  const tile = Math.min(124, ...rows.map((row) => Math.floor((maxW - fixed(row)) / row.reduce((n, p) => n + p.items.length, 0))));
  const blockH = labelH + tile + pad;
  const top = 84;
  const H = Math.round(top + rows.length * blockH + (rows.length - 1) * rowGap + 38);
  c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'ls ~/stack', index: SECTION.stack, title: `Tecnologías: ${list.map((x) => x.name).join(', ')}` });
  const flip = flipKf();
  summary();
  const blockIn = c.pop('block', 0, { from: 'opacity:0;transform:translateY(10px)', over: 'opacity:1;transform:translateY(-1px)', rest: 'opacity:1;transform:translateY(0)' });
  const areaLit = c.pop('areaLit', 4, { from: 'opacity:0;transform:scale(.5)', over: 'opacity:1;transform:scale(1.12)' });
  const aP = 2.8; // area icons: 9x7 squares of 2.8 px, the same pixel style as the workflow card
  rows.forEach((row, r) => {
    const rowW = row.reduce((w, p) => w + p.items.length * tile, 0) + fixed(row);
    let x = (W - rowW) / 2;
    const y = top + r * (blockH + rowGap);
    row.forEach((p, k) => {
      const bw = p.items.length * tile + (p.items.length - 1) * gIn + 2 * pad;
      const delay = r * 0.35 + k * 0.14;
      const icon = iconFor(AREA_KEYS, p.cat || '');
      c.add(
        `<g class="${c.anim(blockIn, delay)}">` +
          `<rect x="${round2(x)}" y="${y}" width="${round2(bw)}" height="${blockH}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="1.5"/>` +
          pixelIcon(c, icon, x + pad, y + 11, aP, { fill: t.filled[0], gapPx: 0.5 }) +
          c.text(truncate(p.cat || '', 16, bw - 2 * pad - 70), x + pad + 9 * aP + 10, y + 26, { size: 16, weight: 700, fill: t.text }) +
          c.text(`${p.items.length}`, x + bw - pad, y + 26, { size: 15, fill: t.muted, anchor: 'end' }) +
          '</g>',
      );
      c.add(pixelIcon(c, icon, x + pad, y + 11, aP, { fill: t.lit, gapPx: 0.5, kf: areaLit, delay, step: 0.015 }));
      p.items.forEach((it, j) => c.add(tileOf(it, x + pad + j * (tile + gIn), y + labelH, tile, c.anim(flip, delay + 0.12 + j * 0.07))));
      x += bw + gOut;
    });
  });
  return c;
}
const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// Chapter separators: "01 · perfil" and a row of squares, no card behind it
// ---------------------------------------------------------------------------
function chapter(name) {
  return (t) => {
    const W = FULL, H = 64;
    const c = new Card({ w: W, h: H, theme: t, cycle: 12, frame: false, title: `Capítulo ${CHAPTER_NO[name]}: ${name}` });
    const fade = c.pop('fadeIn', 0, { from: 'opacity:0;transform:translateX(-12px)', over: 'opacity:1;transform:translateX(2px)', rest: 'opacity:1;transform:translateX(0)' });
    const pop = c.pop('sq', 2);
    const nn = CHAPTER_NO[name];
    const y = 42;
    c.add(`<g class="${c.anim(fade, 0)}">` + c.text(nn, 8, y, { size: 24, weight: 700, fill: t.accent }) + c.text(name, 8 + textWidth(`${nn} `, 24) + 8, y, { size: 24, weight: 700 }) + '</g>');
    const startX = 8 + textWidth(`${nn} ${name}`, 24) + 8 + 28;
    const n = Math.floor((W - 8 - startX) / 16);
    const lead = [t.filled[3], t.filled[2], t.filled[1]];
    for (let i = 0; i < n; i++) {
      const x = startX + i * 16;
      c.add(`<rect x="${x}" y="${y - 15}" width="10" height="10" rx="2" fill="${lead[i] || t.filled[0]}" class="${c.anim(pop, (i / n) * 1.4)}"/>`);
    }
    return c;
  };
}

// ---------------------------------------------------------------------------
// 4. Stats (half width)
// ---------------------------------------------------------------------------
function stats(t) {
  const W = HALF, H = 420;
  const c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'git shortlog -sn', index: SECTION.stats, title: 'Estadísticas de GitHub' });
  c.sampleLabel(data.sample);
  // commits come from public repositories only; say so, so they are not read as all activity
  c.add(c.text(`${fmtNum(data.followers)} ${data.followers === 1 ? 'seguidor' : 'seguidores'} · repos públicos`, 40, 90, { size: 17, fill: t.muted }));
  const tt = data.totals;
  const metrics = [['commits', tt.commits], ['PRs', tt.pullRequests], ['issues', tt.issues], ['estrellas', tt.stars], ['repos', tt.repos]];
  const maxV = Math.max(0, ...metrics.map(([, v]) => v));
  const maxBlocks = 8;
  const blocks = (v) => (v <= 0 || maxV <= 0 ? 0 : 1 + Math.round((Math.log10(v + 1) / Math.log10(maxV + 1)) * (maxBlocks - 1)));
  const slot = (W - 80) / metrics.length, b = 20, step = 24, base = 346;
  const drop = c.pop('drop', 0, { from: 'opacity:0;transform:translateY(-80px)', over: 'opacity:1;transform:translateY(4px)', rest: 'opacity:1;transform:translateY(0)' });
  const fade = c.pop('numIn', 0, { from: 'opacity:0;transform:translateY(8px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  metrics.forEach(([label, v], i) => {
    const cx = 40 + slot * i + slot / 2, x0 = cx - (3 * b + 2 * 4) / 2;
    const n = blocks(v);
    for (let q = 0; q < 3; q++) c.add(`<rect x="${x0 + q * step}" y="${base + 6}" width="${b}" height="${b / 2}" rx="2" fill="${t.empty}"/>`);
    for (let r = 0; r < n; r++) {
      const fill = t.filled[Math.min(3, Math.floor((r / maxBlocks) * 4))];
      const cls = c.anim(drop, i * 0.2 + r * 0.07);
      const row = [0, 1, 2].map((q) => `<rect x="${x0 + q * step}" y="${base - (r + 1) * step + 4}" width="${b}" height="${b}" rx="3" fill="${fill}"/>`).join('');
      c.add(`<g class="${cls}">${row}</g>`);
    }
    const top = base - n * step;
    c.add(c.text(fmtNum(v), cx, top - 10, { size: 24, weight: 700, anchor: 'middle', cls: c.anim(fade, i * 0.2 + n * 0.07 + 0.15) }));
    c.add(c.text(label, cx, base + 50, { size: 18, fill: t.muted, anchor: 'middle' }));
  });
  return c;
}

// ---------------------------------------------------------------------------
// 5. Languages (half width): 10x10 grid, 1% per square
// ---------------------------------------------------------------------------
// "perRepo" (default): every public repository counts the same, split by its own language bytes, and
// the profile repository itself is left out; "bytes": GitHub's raw byte totals across all repositories.
const languageMode = () => (cfg.languages?.mode === 'bytes' || !data.repoLanguages?.length ? 'bytes' : 'perRepo');

// public repositories that count for the languages card (the profile repo and excludeRepos left out)
function languageRepos() {
  if (languageMode() !== 'perRepo') return [];
  const skip = new Set([String(cfg.username).toLowerCase(), ...(cfg.languages?.excludeRepos || []).map((r) => String(r).toLowerCase())]);
  return data.repoLanguages.filter((r) => !skip.has(String(r.repo).toLowerCase()) && r.languages.some((l) => l.size > 0));
}

function languageEntries() {
  let langs;
  if (languageMode() === 'perRepo') {
    const share = new Map();
    for (const r of languageRepos()) {
      const total = r.languages.reduce((s, l) => s + l.size, 0);
      for (const l of r.languages) {
        if (!l.size) continue;
        const e = share.get(l.name) || { name: l.name, color: l.color, size: 0, repos: 0 };
        e.size += l.size / total;
        e.repos++; // in how many public repositories this language appears
        share.set(l.name, e);
      }
    }
    langs = [...share.values()];
  } else langs = [...data.languages];
  langs = langs.filter((l) => l.size > 0).sort((a, b) => b.size - a.size);
  // up to 5 legend rows: four named languages and "Otros" for the rest
  let entries = langs.length > 5 ? [...langs.slice(0, 4), { name: 'Otros', size: langs.slice(4).reduce((s, l) => s + l.size, 0), others: langs.length - 4 }] : langs;
  const total = entries.reduce((s, l) => s + l.size, 0);
  if (!total) return [];
  entries = entries.map((l) => ({ ...l, exact: (l.size / total) * 100 }));
  // largest remainder so the squares add up to exactly 100
  entries.forEach((l) => (l.cells = Math.floor(l.exact)));
  let left = 100 - entries.reduce((s, l) => s + l.cells, 0);
  [...entries].sort((a, b) => (b.exact % 1) - (a.exact % 1)).forEach((l) => left-- > 0 && l.cells++);
  return entries;
}

// "6 repos públicos · 5 lenguajes" (only public repositories, nothing private or from organizations)
function languageSummary() {
  const n = new Set((languageMode() === 'perRepo' ? languageRepos().flatMap((r) => r.languages) : data.languages).filter((l) => l.size > 0).map((l) => l.name)).size;
  const langs = `${n} ${n === 1 ? 'lenguaje' : 'lenguajes'}`;
  if (languageMode() !== 'perRepo') return `${langs} · repos públicos`;
  const r = languageRepos().length;
  return `${r} ${r === 1 ? 'repo público' : 'repos públicos'} · ${langs}`;
}
// second legend line: "en 3 repos", or for "Otros" how many languages it groups
const languageDetail = (l) => (l.others ? `${l.others} lenguajes más` : l.repos ? `en ${l.repos} ${l.repos === 1 ? 'repo' : 'repos'}` : '');

function languages(t) {
  const W = HALF, H = 420;
  const c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'linguist --breakdown', index: SECTION.languages, title: 'Lenguajes' });
  c.sampleLabel(data.sample);
  const entries = languageEntries();
  // high-level line under the title: how many public repositories and languages are behind the grid
  c.add(c.text(languageSummary(), 40, 90, { size: 17, fill: t.muted, cls: c.anim(c.frames('titleText', [['0%', 'opacity:0'], ['4%,100%', 'opacity:1']]), 0.3) }));
  const cell = 25, x0 = 40, y0 = 112;
  const pop = c.pop('sq', 0);
  const fill = c.pop('fill', 8);
  const colors = [...[3, 2, 1, 0].map((k) => t.filled[k]), t.muted];
  const owner = [];
  entries.forEach((l, k) => { for (let i = 0; i < l.cells; i++) owner.push(k); });
  // empty squares appear in a diagonal wave, then the colours fill in reading order
  for (let i = 0; i < 100; i++) {
    const q = i % 10, r = Math.floor(i / 10);
    const x = x0 + q * cell, y = y0 + r * cell;
    c.add(`<rect x="${x}" y="${y}" width="${cell - 4}" height="${cell - 4}" rx="3" fill="${t.empty}" class="${c.anim(pop, (q + r) * 0.03)}"/>`);
    if (owner[i] !== undefined) c.add(`<rect x="${x}" y="${y}" width="${cell - 4}" height="${cell - 4}" rx="3" fill="${colors[owner[i]]}" class="${c.anim(fill, i * 0.017)}"/>`);
  }
  const lx = 320;
  const fade = c.pop('legend', 6, { from: 'opacity:0;transform:translateX(-10px)', over: 'opacity:1;transform:translateX(2px)', rest: 'opacity:1;transform:translateX(0)' });
  if (!entries.length) c.add(c.text('Aún no hay datos de lenguajes', lx, 140, { size: 18, fill: t.muted }));
  entries.forEach((l, k) => {
    const y = 130 + k * 46;
    const sub = languageDetail(l);
    c.add(
      `<g class="${c.anim(fade, k * 0.22)}"><rect x="${lx}" y="${y - 16}" width="20" height="20" rx="3" fill="${colors[k]}"/>` +
        c.text(truncate(l.name, 19, 150), lx + 32, y, { size: 19 }) +
        c.text(`${l.exact.toFixed(1)}%`, W - 40, y, { size: 19, weight: 700, anchor: 'end' }) +
        (sub ? c.text(sub, lx + 32, y + 19, { size: 14, fill: t.muted }) : '') +
        '</g>',
    );
  });
  c.add(c.text('1 cuadro = 1%', lx, y0 + 10 * cell + 4, { size: 15, fill: t.muted }));
  c.add(c.text(languageMode() === 'perRepo' ? 'cada repositorio cuenta igual' : 'por tamaño de código', lx, y0 + 10 * cell + 26, { size: 15, fill: t.muted }));
  return c;
}

// ---------------------------------------------------------------------------
// 6. Streak: the year graph, the longest streak lighting up day by day
// ---------------------------------------------------------------------------
function streak(t) {
  const W = FULL, H = 356;
  const c = new Card({ w: W, h: H, theme: t, cycle: 14, command: 'git log --since="1 year ago" --format=%ad', index: SECTION.streak, title: 'Racha de contribuciones' });
  c.sampleLabel(data.sample);
  const days = data.calendar;
  const { current, longest } = data.streaks;
  const cell = 14, gx = 44, gy = 146;
  const first = parseDay(days[0].date).getTime();
  const firstSunday = first - parseDay(days[0].date).getUTCDay() * 86400000;
  const pos = (d) => {
    const tm = parseDay(d).getTime();
    return { col: Math.floor((tm - firstSunday) / (7 * 86400000)), row: parseDay(d).getUTCDay() };
  };
  const cols = pos(days[days.length - 1].date).col + 1;
  const pop = c.pop('sq', 0);
  const hl = c.pop('hl', 16, { from: 'opacity:0;transform:scale(.3)', over: 'opacity:1;transform:scale(1.35)' });
  const inLongest = (d) => longest.start && d >= longest.start && d <= longest.end;
  const hlDays = days.filter((d) => inLongest(d.date));
  const stepT = hlDays.length ? Math.min(0.12, 2.6 / hlDays.length) : 0;
  let lastLabelCol = -9;
  let prevMonth = null;
  const base = [], over = [];
  days.forEach((d) => {
    const { col, row } = pos(d.date);
    const x = gx + col * cell, y = gy + row * cell;
    if (row === 0 || d === days[0]) {
      const m = monthName(d.date);
      if (m !== prevMonth && parseDay(d.date).getUTCDate() <= 7 && col - lastLabelCol >= 3) {
        c.add(c.text(m, x, gy - 12, { size: 15, fill: t.muted }));
        lastLabelCol = col;
      }
      prevMonth = m;
    }
    base.push(`<rect x="${x}" y="${y}" width="${cell - 3}" height="${cell - 3}" rx="2.2" fill="${t.squares[d.level]}" class="${c.anim(pop, (col / cols) * 1.4 + row * 0.02)}"/>`);
  });
  hlDays.forEach((d, k) => {
    const { col, row } = pos(d.date);
    const x = gx + col * cell, y = gy + row * cell;
    over.push(`<rect x="${x - 1}" y="${y - 1}" width="${cell - 1}" height="${cell - 1}" rx="2.6" fill="${t.lit}" stroke="${t.text}" stroke-width="1.4" class="${c.anim(hl, k * stepT)}"/>`);
  });
  c.add(`<g>${base.join('')}</g><g>${over.join('')}</g>`);
  // legend
  const ly = gy + 7 * cell + 34;
  c.add(c.text('Menos', gx, ly, { size: 15, fill: t.muted }));
  t.squares.forEach((sq, i) => c.add(`<rect x="${gx + 58 + i * 16}" y="${ly - 12}" width="12" height="12" rx="2.2" fill="${sq}"/>`));
  c.add(c.text('Más', gx + 58 + 5 * 16 + 6, ly, { size: 15, fill: t.muted }));
  const lx2 = gx + 58 + 5 * 16 + 64;
  c.add(`<rect x="${lx2}" y="${ly - 13}" width="13" height="13" rx="2.6" fill="${t.lit}" stroke="${t.text}" stroke-width="1.4"/>`);
  c.add(c.text(hlDays.length ? 'racha más larga' : 'la racha más larga quedó fuera de este año', lx2 + 22, ly, { size: 15, fill: t.muted }));

  // numbers beside the graph
  const px = 840;
  const fade = c.pop('stat', 4, { from: 'opacity:0;transform:translateY(8px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  const plural = (n) => `${fmtNum(n)} ${n === 1 ? 'día' : 'días'}`;
  const block = (y, big, label, range, color, k) => {
    const bigSize = k === 0 ? 40 : 28;
    c.add(
      `<g class="${c.anim(fade, k * 0.3)}">` +
        c.text(big, px, y, { size: bigSize, weight: 700, fill: color }) +
        c.text(label, px + textWidth(big, bigSize) + 14, y, { size: 17, fill: t.muted }) +
        c.text(range, px, y + 26, { size: 16, fill: t.muted }) +
        '</g>',
    );
  };
  block(128, fmtNum(data.yearTotal), 'contribuciones', `último año: ${fmtRange(days[0].date, days[days.length - 1].date)}`, t.text, 0);
  block(214, plural(current.length), 'racha actual', fmtRange(current.start, current.end), t.text, 1);
  block(296, plural(longest.length), 'racha más larga', fmtRange(longest.start, longest.end), t.lit, 2);
  return c;
}

// ---------------------------------------------------------------------------
// 6b. Weekly rhythm: contributions per weekday over the last year
// ---------------------------------------------------------------------------
const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const WEEKDAYS_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

function weeklyStats() {
  const sums = [0, 0, 0, 0, 0, 0, 0]; // Monday first
  for (const d of data.calendar) sums[(parseDay(d.date).getUTCDay() + 6) % 7] += d.count;
  const total = sums.reduce((a, b) => a + b, 0);
  const best = total ? sums.indexOf(Math.max(...sums)) : -1;
  const weeks = data.calendar.length / 7;
  return {
    sums,
    total,
    best,
    perWeek: weeks ? total / weeks : 0,
    weekdaysShare: total ? Math.round((sums.slice(0, 5).reduce((a, b) => a + b, 0) / total) * 100) : 0,
  };
}

function weekly(t) {
  const W = FULL, H = 340;
  const c = new Card({ w: W, h: H, theme: t, cycle: 12, command: 'git log --date=format:%a --format=%ad | sort | uniq -c', index: SECTION.weekly, title: 'Ritmo semanal' });
  c.sampleLabel(data.sample);
  const st = weeklyStats();
  const maxBlocks = 6, b = 22, step = 26, base = 274, slot = 104, x0 = 52;
  const max = Math.max(0, ...st.sums);
  const blocks = (v) => (v <= 0 || !max ? 0 : Math.max(1, Math.round((v / max) * maxBlocks)));
  const drop = c.pop('drop', 0, { from: 'opacity:0;transform:translateY(-70px)', over: 'opacity:1;transform:translateY(4px)', rest: 'opacity:1;transform:translateY(0)' });
  const fade = c.pop('numIn', 0, { from: 'opacity:0;transform:translateY(8px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  st.sums.forEach((v, i) => {
    const cx = x0 + slot * i + slot / 2, bx = cx - (2 * b + 4) / 2;
    const n = blocks(v);
    const top = i === st.best;
    for (let q = 0; q < 2; q++) c.add(`<rect x="${bx + q * step}" y="${base + 6}" width="${b}" height="${b / 2}" rx="2" fill="${t.empty}"/>`);
    for (let r = 0; r < n; r++) {
      const fill = top ? t.lit : t.filled[Math.min(2, Math.floor((r / maxBlocks) * 3))];
      const row = [0, 1].map((q) => `<rect x="${bx + q * step}" y="${base - (r + 1) * step + 4}" width="${b}" height="${b}" rx="3" fill="${fill}"/>`).join('');
      c.add(`<g class="${c.anim(drop, i * 0.16 + r * 0.07)}">${row}</g>`);
    }
    c.add(c.text(fmtNum(v), cx, base - n * step - 10, { size: 20, weight: 700, anchor: 'middle', fill: top ? t.lit : t.text, cls: c.anim(fade, i * 0.16 + n * 0.07 + 0.15) }));
    c.add(c.text(WEEKDAYS_SHORT[i], cx, base + 46, { size: 18, weight: top ? 700 : 400, fill: top ? t.text : t.muted, anchor: 'middle' }));
  });
  // the numbers beside the bars
  const px = 860;
  const stat = c.pop('stat', 6, { from: 'opacity:0;transform:translateY(8px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  const block = (y, big, label, color, k) =>
    c.add(`<g class="${c.anim(stat, k * 0.3)}">` + c.text(big, px, y, { size: 30, weight: 700, fill: color }) + c.text(label, px, y + 26, { size: 17, fill: t.muted }) + '</g>');
  const perWeek = (Math.round(st.perWeek * 10) / 10).toLocaleString('es-DO');
  block(140, st.best >= 0 ? WEEKDAYS[st.best] : 'sin datos', 'día más activo', t.lit, 0);
  block(212, `${perWeek} / semana`, 'promedio de contribuciones', t.text, 1);
  block(284, `${st.weekdaysShare}% lun - vie`, 'de la actividad entre semana', t.text, 2);
  return c;
}

// ---------------------------------------------------------------------------
// 7. Projects
// ---------------------------------------------------------------------------
function projectsHeading(t) {
  const W = FULL, H = 132;
  const c = new Card({ w: W, h: H, theme: t, cycle: 10, command: 'ls -1 ~/projects', index: SECTION.projects, title: 'Proyectos' });
  const pop = c.pop('sq', 0);
  c.add(c.text('Proyectos', 40, 104, { size: 34, weight: 700, cls: c.anim(c.pop('fadeIn', 4, { from: 'opacity:0', over: 'opacity:1', rest: 'opacity:1' }), 0) }));
  const n = projects.length;
  c.add(c.text(`${n} ${n === 1 ? 'proyecto' : 'proyectos'}`, W - 40, 104, { size: 18, fill: t.muted, anchor: 'end' }));
  for (let i = 0; i < 24; i++) {
    const x = 260 + i * 22;
    c.add(`<rect x="${x}" y="88" width="16" height="16" rx="3" fill="${t.squares[1 + (i % 4)]}" class="${c.anim(pop, i * 0.05)}"/>`);
  }
  return c;
}

function project(p, i) {
  return (t) => {
    const W = HALF;
    // description: two lines at 19px, or up to three at 18px when it needs the room
    // description: the biggest size at which the whole text fits (19px in 2 lines, else 18px in up to 4)
    const fitsIn = (size, max) => {
      const lines = wrap(p.description, size, W - 80, 99);
      return lines.length <= max ? lines : null;
    };
    const desc = [[19, 28, 2], [18, 26, 4]].map(([size, lh, max]) => ({ size, lh, lines: fitsIn(size, max) })).find((d) => d.lines) || { size: 17, lh: 25, lines: wrap(p.description, 17, W - 80, 5) };
    const H = 240 + (desc.lines.length - 2) * desc.lh;
    const c = new Card({ w: W, h: H, theme: t, cycle: 12, title: `${p.name}: ${p.details || p.description}` });
    const pop = c.pop('sq', 0);
    const fade = c.pop('fadeIn', 5, { from: 'opacity:0;transform:translateY(6px)', over: 'opacity:1;transform:translateY(-1px)', rest: 'opacity:1;transform:translateY(0)' });
    const logo = logos[p.name]?.[t.mode];
    if (logo) {
      // the project's own logo, already adapted to this theme and embedded (no outside file)
      c.add(`<image href="${logo}" x="34" y="30" width="46" height="46" class="${c.anim(pop, 0)}"/>`);
    } else {
      // 3x3 square "repo" mark
      for (let k = 0; k < 9; k++) {
        const shade = t.filled[[3, 2, 1, 2, 3, 2, 1, 2, 3][k]];
        c.add(`<rect x="${40 + (k % 3) * 11}" y="${38 + Math.floor(k / 3) * 11}" width="9" height="9" rx="2" fill="${shade}" class="${c.anim(pop, k * 0.06)}"/>`);
      }
    }
    let badgeW = 0;
    if (p.placeholder) {
      const label = 'PENDIENTE: ejemplo';
      badgeW = textWidth(label, 14) + 22;
      c.add(`<rect x="${W - 36 - badgeW}" y="38" width="${badgeW}" height="28" rx="6" fill="none" stroke="${t.accent}" stroke-width="1.5" stroke-dasharray="4 3"/>`);
      c.add(c.text(label, W - 36 - badgeW + 11, 57, { size: 14, fill: t.accent }));
    }
    c.add(c.text(truncate(p.name, 26, W - 92 - 40 - badgeW - 10), 92, 66, { size: 26, weight: 700, cls: c.anim(fade, 0) }));
    desc.lines.forEach((line, k) => c.add(c.text(line, 40, 118 + k * desc.lh, { size: desc.size, fill: t.muted, cls: c.anim(fade, 0.15 + k * 0.1) })));
    // language square + tags
    let x = 40;
    const y = H - 40;
    if (p.language) {
      const color = langColor(p.language) || t.accent;
      c.add(`<rect x="${x}" y="${y - 15}" width="16" height="16" rx="3" fill="${color}" class="${c.anim(pop, 0.5)}"/>`);
      c.add(c.text(p.language, x + 26, y, { size: 18, cls: c.anim(fade, 0.4) }));
      x += 26 + textWidth(p.language, 18) + 24;
    }
    (p.tags || []).slice(0, 3).forEach((tag, k) => {
      const w = textWidth(tag, 15) + 20;
      if (x + w > W - 40) return;
      c.add(`<g class="${c.anim(pop, 0.6 + k * 0.12)}"><rect x="${x}" y="${y - 20}" width="${w}" height="28" rx="6" fill="${t.empty}" stroke="${t.border}" stroke-width="1.2"/>` + c.text(tag, x + 10, y - 1, { size: 15, fill: t.muted }) + '</g>');
      x += w + 10;
    });
    return c;
  };
}

// ---------------------------------------------------------------------------
// 8. Links
// ---------------------------------------------------------------------------
function link(l) {
  return (t) => {
    const W = 320, H = 112;
    const c = new Card({ w: W, h: H, theme: t, cycle: 10, title: l.label });
    const pop = c.pop('sq', 0);
    const icon = resolveIcon(l.icon || l.label, l.icon);
    c.add(iconSvg(icon, 30, 36, 40, readable(icon.hex || t.lit, t.card), c.anim(pop, 0)));
    c.add(c.typed(truncate(l.label, 26, 175), 88, 66, { size: 26, weight: 700, kf: c.pop('ch', 2, { from: 'opacity:0', over: 'opacity:1', rest: 'opacity:1' }), start: 0.1, step: 0.06 }));
    const arrow = ['..###', '...##', '..#.#', '.#...', '#....'];
    arrow.forEach((row, r) => [...row].forEach((ch, q) => ch === '#' && c.add(`<rect x="${264 + q * 6}" y="${42 + r * 6}" width="5" height="5" rx="1" fill="${t.accent}" class="${c.anim(pop, 0.6 + (4 - r + q) * 0.05)}"/>`)));
    return c;
  };
}

// ---------------------------------------------------------------------------
// 9. Footer
// ---------------------------------------------------------------------------
function footer(t) {
  const W = FULL, H = 212;
  const c = new Card({ w: W, h: H, theme: t, cycle: 12, title: 'git push origin main: Todo actualizado' });
  const ch = c.pop('ch', 0, { from: 'opacity:0', over: 'opacity:1', rest: 'opacity:1' });
  c.add(c.text('$', 40, 64, { size: 24, weight: 700, fill: t.lit, cls: c.anim(ch, 0) }));
  c.add(c.typed('git push origin main', 72, 64, { size: 24, kf: ch, start: 0.1, step: 0.05 }));
  const n = 48, cell = 24;
  const pop = c.pop('sq', 0);
  const fill = c.pop('fill', 12);
  for (let i = 0; i < n; i++) {
    const x = 40 + i * cell;
    c.add(`<rect x="${x}" y="96" width="${cell - 4}" height="${cell - 4}" rx="3" fill="${t.empty}" class="${c.anim(pop, i * 0.012)}"/>`);
    c.add(`<rect x="${x}" y="96" width="${cell - 4}" height="${cell - 4}" rx="3" fill="${t.filled[Math.min(3, 1 + Math.floor((i / n) * 3))]}" class="${c.anim(fill, i * 0.035)}"/>`);
  }
  const done = c.pop('done', 32, { from: 'opacity:0;transform:translateY(8px)', over: 'opacity:1;transform:translateY(-2px)', rest: 'opacity:1;transform:translateY(0)' });
  c.add(`<g class="${c.anim(done, 0)}"><rect x="40" y="157" width="16" height="16" rx="3" fill="${t.lit}"/>${c.text('Todo actualizado', 70, 172, { size: 24, weight: 700 })}</g>`);
  // discreet date of the last render (the workflow re-renders every Monday and on each push)
  const now = new Date().toISOString().slice(0, 10);
  c.add(c.text(`última actualización: ${fmtDay(now)}`, W - 40, 172, { size: 17, fill: t.muted, anchor: 'end', cls: c.anim(done, 0.2) }));
  return c;
}

// ---------------------------------------------------------------------------
// Write the cards and README.md
// ---------------------------------------------------------------------------
const sampleNote = data.sample ? ' (datos de ejemplo)' : '';
const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const langs = languageEntries();
const { current, longest } = data.streaks;
// projects still marked as placeholders stay out of the README unless showPlaceholderProjects is true;
// with no real project left, the whole section (heading included) is left out
const projects = (cfg.projects || []).filter((p) => cfg.showPlaceholderProjects === true || !p.placeholder).slice(0, 4);

// chapters: separators in the README and "chapter.card" numbers in each title bar
const CHAPTERS = [
  { name: 'perfil', titled: ['about', ...(cfg.workflow?.steps?.length ? ['workflow'] : []), 'stack'] },
  { name: 'actividad', titled: ['stats', 'languages', 'streak', ...(cfg.weekly !== false ? ['weekly'] : [])] },
  ...(projects.length ? [{ name: 'proyectos', titled: ['projects'] }] : []),
  { name: 'contacto', titled: [] },
];
const CHAPTER_NO = Object.fromEntries(CHAPTERS.map((ch, i) => [ch.name, String(i + 1).padStart(2, '0')]));
const SECTION = {};
CHAPTERS.forEach((ch, i) => ch.titled.forEach((file, k) => (SECTION[file] = `${i + 1}.${k + 1}`)));
const links = (cfg.links || []).slice(0, 4);

const cards = [
  ...CHAPTERS.map((ch) => ({ file: `chapter-${ch.name}`, build: chapter(ch.name), alt: `Capítulo ${CHAPTER_NO[ch.name]}: ${ch.name}` })),
  { file: 'header', build: header, alt: `${cfg.name}: ${cfg.role}.${cfg.tagline ? ` ${cfg.tagline}.` : ""} ${cfg.location}. Detrás del nombre, el calendario de contribuciones del último año${sampleNote}.` },
  { file: 'about', build: about, alt: `Sobre mí: ${(cfg.about || []).map((a) => `${a.message}${a.detail ? ` (${a.detail})` : ''}, ${relDate(a.date)}`).join('; ')}` },
  ...(cfg.workflow?.steps?.length
    ? [{ file: 'workflow', build: workflow, alt: `Cómo trabajo: ${cfg.workflow.steps.map((x) => (typeof x === 'string' ? x : x.name)).join(' → ')}. ${(cfg.workflow.principles || []).map((p) => `${p.key}: ${p.value}`).join('; ')}` }]
    : []),
  { file: 'stack', build: stack, alt: stackAlt() },
  {
    file: 'stats', build: stats,
    alt: `Estadísticas de GitHub${sampleNote} (repositorios públicos): ${plural(data.totals.commits, 'commit', 'commits')}, ${plural(data.totals.pullRequests, 'pull request', 'pull requests')}, ${plural(data.totals.issues, 'issue', 'issues')}, ${plural(data.totals.stars, 'estrella', 'estrellas')}, ${plural(data.totals.repos, 'repositorio', 'repositorios')}, ${plural(data.followers, 'seguidor', 'seguidores')}`,
  },
  { file: 'languages', build: languages, alt: `Lenguajes${sampleNote} (${languageSummary()}): ${langs.map((l) => `${l.name} ${l.exact.toFixed(1)}%${languageDetail(l) ? ` (${languageDetail(l)})` : ''}`).join(', ') || 'sin datos todavía'}` },
  {
    file: 'streak', build: streak,
    alt: `Contribuciones${sampleNote}: ${fmtNum(data.yearTotal)} en el último año, racha actual de ${plural(current.length, 'día', 'días')}, racha más larga de ${plural(longest.length, 'día', 'días')}`,
  },
  ...(cfg.weekly !== false
    ? [{ file: 'weekly', build: weekly, alt: (() => { const w = weeklyStats(); return `Ritmo semanal${sampleNote}: día más activo ${w.best >= 0 ? WEEKDAYS[w.best] : 'sin datos'}, ${(Math.round(w.perWeek * 10) / 10).toLocaleString('es-DO')} contribuciones por semana de promedio, ${w.weekdaysShare}% de lunes a viernes`; })() }]
    : []),
  ...(projects.length ? [{ file: 'projects', build: projectsHeading, alt: 'Proyectos' }] : []),
  ...projects.map((p, i) => ({ file: `project-${i + 1}`, build: project(p, i), alt: `${p.name}: ${p.details || p.description}`, href: p.url })),
  ...links.map((l, i) => ({ file: `link-${i + 1}`, build: link(l), alt: l.label, href: l.url })),
  { file: 'footer', build: footer, alt: `git push origin main: Todo actualizado. Última actualización: ${fmtDay(new Date().toISOString().slice(0, 10))}` },
];

const outDir = join(root, 'profile', 'cards');
await mkdir(outDir, { recursive: true });
const written = new Set();
// content version of every card: the README links to card.svg?v=<version>, so when a card changes its
// URL changes too and browsers/GitHub's image cache fetch the new one instead of showing an old copy
const versions = {};
for (const card of cards) {
  for (const mode of ['light', 'dark']) {
    const theme = makeTheme(mode, cfg.theme[mode]);
    const svg = await card.build(theme).render(root);
    const name = `${card.file}-${mode}.svg`;
    await writeFile(join(outDir, name), svg);
    written.add(name);
    versions[name] = shortHash(svg);
  }
}
// remove cards that no longer exist (e.g. fewer projects in the config)
for (const f of await readdir(outDir)) if (f.endsWith('.svg') && !written.has(f)) await unlink(join(outDir, f));

function stackAlt() {
  const list = stackList();
  if (!list.some((x) => x.cat)) return `Tecnologías: ${list.map((x) => x.name).join(', ')}`;
  const by = new Map();
  for (const x of list) by.set(x.cat, [...(by.get(x.cat) || []), x.name]);
  return `Tecnologías. ${[...by].map(([cat, names]) => `${cat}: ${names.join(', ')}`).join('. ')}`;
}

const pic = (card, width) => {
  const img =
    `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${card.file}-dark.svg?v=${versions[`${card.file}-dark.svg`]}">` +
    `<img src="profile/cards/${card.file}-light.svg?v=${versions[`${card.file}-light.svg`]}" alt="${esc(card.alt)}" width="${width}"></picture>`;
  return card.href ? `<a href="${esc(card.href)}">${img}</a>` : img;
};
const byFile = Object.fromEntries(cards.map((c) => [c.file, c]));
const projectCards = projects.map((_, i) => byFile[`project-${i + 1}`]);
const linkCards = links.map((_, i) => byFile[`link-${i + 1}`]);
const pairs = (list) => {
  const out = [];
  for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2).map((c) => pic(c, '49%')).join('\n  '));
  return out;
};

const row = (...cells) => `<p align="center">\n  ${cells.join('\n  ')}\n</p>`;
const sep = (name) => row(pic(byFile[`chapter-${name}`], '100%'));

// plain-text version (folded): readable on phones and by search engines; no sample numbers in it.
// Written as HTML (which GitHub allows) so it looks the same on GitHub and in the local preview.
const textVersion = () => {
  const e = esc;
  const a = (u, label) => (u ? `<a href="${e(u)}">${e(label)}</a>` : e(label));
  const ul = (items) => `<ul>\n${items.map((i) => `<li>${i}</li>`).join('\n')}\n</ul>`;
  const out = [
    '<details>',
    '<summary>Versión en texto</summary>',
    '',
    `<p><strong>${e(cfg.name)}</strong> · ${e(cfg.role)}<br>${cfg.tagline ? `${e(cfg.tagline)}<br>` : ''}${e(cfg.location)}</p>`,
    '<p><strong>Sobre mí</strong></p>',
    ul((cfg.about || []).map((x) => `${e(x.message)}${x.detail ? ` (${e(x.detail)})` : ''}, ${e(relDate(x.date))}`)),
  ];
  if (cfg.workflow?.steps?.length) {
    out.push('<p><strong>Cómo trabajo</strong><br>' + e(cfg.workflow.steps.map((x) => (typeof x === 'string' ? x : x.name)).join(' → ')) + '</p>');
    if (cfg.workflow.principles?.length) out.push(ul(cfg.workflow.principles.map((p) => `${e(p.key)}: ${e(p.value)}`)));
  }
  const list = stackList();
  out.push('<p><strong>Tecnologías</strong></p>');
  if (list.some((x) => x.cat)) {
    const by = new Map();
    for (const x of list) by.set(x.cat, [...(by.get(x.cat) || []), x.name]);
    out.push(ul([...by].map(([cat, names]) => `${e(cat)}: ${e(names.join(', '))}`)));
  } else out.push(`<p>${e(list.map((x) => x.name).join(', '))}</p>`);
  if (projects.length) {
    out.push('<p><strong>Proyectos</strong></p>', ul(projects.map((p) => `${a(p.url, p.name)}: ${e(p.details || p.description)}`)));
  }
  out.push('<p><strong>Contacto</strong><br>' + links.map((l) => a(l.url, l.label)).join(' · ') + '</p>', '', '</details>');
  return out.join('\n');
};

const readme = [
  '<!-- Generado por profile/render.mjs a partir de profile/config.json: edita la configuración, no este archivo. -->',
  '',
  sep('perfil'),
  row(pic(byFile.header, '100%')),
  row(pic(byFile.about, '100%')),
  ...(byFile.workflow ? [row(pic(byFile.workflow, '100%'))] : []),
  row(pic(byFile.stack, '100%')),
  sep('actividad'),
  row(pic(byFile.stats, '49%'), pic(byFile.languages, '49%')),
  row(pic(byFile.streak, '100%')),
  ...(byFile.weekly ? [row(pic(byFile.weekly, '100%'))] : []),
  ...(projects.length ? [sep('proyectos'), row(pic(byFile.projects, '100%')), ...pairs(projectCards).map((r) => `<p align="center">\n  ${r}\n</p>`)] : []),
  sep('contacto'),
  row(...linkCards.map((c) => pic(c, '23%'))),
  row(pic(byFile.footer, '100%')),
  '',
  textVersion(),
  '',
].join('\n');
await writeFile(join(root, 'README.md'), readme);
console.log(`Rendered ${written.size} SVG cards into profile/cards/ and wrote README.md${data.sample ? ' (sample data: no profile/data/github.json)' : ''}.`);
if (!photo.found) console.log(`No photo at ${cfg.photo?.path}: the header uses a placeholder silhouette.`);
