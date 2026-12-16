// Loads profile/data/github.json (written by fetch.mjs). Without it, builds
// clearly-labelled sample data so the cards can still be previewed.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rng } from './svg.mjs';

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

export async function loadData(root, cfg) {
  const file = join(root, 'profile', 'data', 'github.json');
  if (existsSync(file)) {
    const raw = JSON.parse(await readFile(file, 'utf8'));
    return normalise(raw, false);
  }
  return normalise(sample(cfg), true);
}

function normalise(raw, isSample) {
  const calendar = raw.calendar.days.map((d) => ({
    date: d.date,
    count: d.count,
    level: typeof d.level === 'string' ? LEVEL[d.level] ?? 0 : d.level,
  }));
  // every day we know about, newest data wins
  const all = new Map();
  for (const d of raw.history || []) all.set(d.date, d.count);
  for (const d of calendar) all.set(d.date, d.count);
  const days = [...all].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
  const today = calendar.length ? calendar[calendar.length - 1].date : iso(Date.now());
  return {
    sample: isSample,
    login: raw.login,
    followers: raw.followers,
    totals: raw.totals,
    languages: raw.languages || [],
    repoLanguages: raw.repoLanguages || null,
    calendar,
    yearTotal: raw.calendar.total,
    streaks: streaks(days, today),
  };
}

export function streaks(days, today) {
  let longest = { length: 0, start: null, end: null };
  let run = null;
  let prev = null;
  for (const d of days) {
    const contiguous = prev && Date.parse(d.date) - Date.parse(prev) === DAY;
    if (d.count > 0) {
      run = run && contiguous ? { ...run, end: d.date, length: run.length + 1 } : { start: d.date, end: d.date, length: 1 };
      if (run.length > longest.length) longest = { ...run };
    } else run = null;
    prev = d.date;
  }
  // current streak: ends today, or yesterday if today has nothing yet
  const counts = new Map(days.map((d) => [d.date, d.count]));
  let end = today;
  if (!counts.get(end)) end = iso(Date.parse(today) - DAY);
  let current = { length: 0, start: null, end: null };
  if (counts.get(end)) {
    let t = Date.parse(end);
    while (counts.get(iso(t))) t -= DAY;
    const start = iso(t + DAY);
    current = { start, end, length: Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1 };
  }
  return { current, longest };
}

/** Deterministic sample: shaped like a real year, never presented as real. */
function sample(cfg) {
  const rand = rng(`sample:${cfg.username}`);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startDay = today - 364 * DAY;
  const start = startDay - new Date(startDay).getUTCDay() * DAY; // a Sunday, like GitHub
  const days = [];
  let streakBoost = 0;
  for (let t = start; t <= today; t += DAY) {
    const dow = new Date(t).getUTCDay();
    if (rand() < 0.03) streakBoost = 6 + Math.floor(rand() * 14);
    const busy = streakBoost > 0 ? 0.97 : dow === 0 || dow === 6 ? 0.25 : 0.55;
    if (streakBoost > 0) streakBoost--;
    const count = rand() < busy ? 1 + Math.floor(rand() ** 2 * 12) : 0;
    days.push({ date: iso(t), count });
  }
  const nonzero = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const q = (p) => nonzero[Math.floor(p * (nonzero.length - 1))];
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  for (const d of days) d.level = d.count === 0 ? 0 : d.count <= q1 ? 1 : d.count <= q2 ? 2 : d.count <= q3 ? 3 : 4;
  const total = days.reduce((s, d) => s + d.count, 0);
  const langs = [...new Set(cfg.projects.map((p) => p.language).filter(Boolean))];
  return {
    login: cfg.username,
    followers: 12,
    totals: { commits: Math.round(total * 0.8), pullRequests: 23, issues: 9, stars: 7, repos: cfg.projects.length + 5 },
    languages: langs.map((name, i) => ({ name, size: Math.round(100000 / (i + 1.4)) })),
    calendar: { total, days },
    history: [],
  };
}
