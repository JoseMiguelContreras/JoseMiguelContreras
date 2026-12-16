// Turns the photo into a GRID x GRID matrix of brightness levels 0..6
// (-1 = background). Uses sharp's attention strategy to find the face.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

export const GRID = 40;
export const LEVELS = 7;

export async function loadPhoto(root, opts = {}) {
  const file = opts.path ? join(root, opts.path) : null;
  if (!file || !existsSync(file)) return { found: false, levels: placeholder() };

  const { data: img, info: meta } = await sharp(file).rotate().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = meta;
  const zoom = Math.min(1, Math.max(0.2, Number(opts.zoom) || 0.62));
  const side = Math.round(Math.min(W, H) * zoom);

  let fx, fy;
  if (opts.focus && Number.isFinite(opts.focus.x) && Number.isFinite(opts.focus.y)) {
    ({ x: fx, y: fy } = opts.focus);
  } else {
    // sharp's attention strategy finds the focal point (skin tones, detail, saturation)
    // (probed at full size: then attentionX/Y are plain photo pixels)
    const probe = Math.min(W, H);
    const { info } = await sharp(img)
      .resize(probe, probe, { fit: 'cover', position: sharp.strategy.attention })
      .raw()
      .toBuffer({ resolveWithObject: true });
    fx = info.attentionX ?? W / 2;
    fy = info.attentionY ?? H / 2;
    // faces sit a little below the most "interesting" point (hair, eyes): nudge down
    fy += side * 0.08;
  }
  const left = Math.round(Math.min(W - side, Math.max(0, fx - side / 2)));
  const top = Math.round(Math.min(H - side, Math.max(0, fy - side / 2)));

  const crop = await sharp(img).extract({ left, top, width: side, height: side }).flatten({ background: '#ffffff' }).toBuffer();

  // Work at `detail` x the grid size and average down: the background is cut at that finer
  // resolution, so silhouette squares never mix in background colour, and every square is the
  // mean of its own sub-pixels (softer than one resampled pixel).
  const S = Math.max(1, Math.min(8, Math.round(Number(opts.detail) || 4)));
  const N = GRID * S;
  const fine = async (buf) =>
    (await sharp(buf).resize(N, N, { kernel: 'mitchell' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
  const colour = await fine(crop);
  const bgFine = opts.removeBackground === false ? new Uint8Array(N * N) : backgroundMask(colour, N, Number(opts.backgroundTolerance) || 40);
  // shades come from a local-contrast (CLAHE) version, so eyes, nose and mouth survive 40x40
  let shadeSrc = crop;
  if (opts.contrast !== false) {
    const win = Math.max(8, Math.round(side / (Number(opts.contrastTiles) || 8)));
    shadeSrc = await sharp(crop).clahe({ width: win, height: win, maxSlope: Math.max(1, Math.round(Number(opts.contrastSlope) || 2)) }).toBuffer();
  }
  // contrastAmount (0-1) blends the local-contrast version with the original, for softer skin
  const amount = opts.contrast === false ? 0 : Math.min(1, Math.max(0, Number.isFinite(Number(opts.contrastAmount)) ? Number(opts.contrastAmount) : 1));
  const local = await fine(shadeSrc);
  const shade = local.map((v, k) => amount * v + (1 - amount) * colour[k]);

  const lum = new Float64Array(GRID * GRID).fill(NaN); // NaN = background
  for (let cy = 0; cy < GRID; cy++) {
    for (let cx = 0; cx < GRID; cx++) {
      let n = 0, sum = 0;
      for (let y = cy * S; y < cy * S + S; y++) {
        for (let x = cx * S; x < cx * S + S; x++) {
          const p = y * N + x;
          if (bgFine[p]) continue;
          n++;
          sum += 0.2126 * shade[p * 3] + 0.7152 * shade[p * 3 + 1] + 0.0722 * shade[p * 3 + 2];
        }
      }
      if (n >= S * S * 0.5) lum[cy * GRID + cx] = sum / n;
    }
  }
  cleanEdges(lum);
  // sharpen (0-1): unsharp mask on the 40x40 brightness, for crisper eyes, brows and mouth
  const k = Math.min(1.5, Math.max(0, Number(opts.sharpen) || 0));
  if (k) {
    const copy = Float64Array.from(lum);
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = y * GRID + x;
        if (Number.isNaN(lum[i])) continue;
        let n = 0, sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
          const v = lum[ny * GRID + nx];
          if (!Number.isNaN(v)) { n++; sum += v; }
        }
        copy[i] = Math.min(255, Math.max(0, lum[i] + k * (lum[i] - sum / n)));
      }
    }
    lum.set(copy);
  }
  const toneRows = Number(opts.toneRows) > 0 && Number(opts.toneRows) < 1 ? Math.round(GRID * Number(opts.toneRows)) : GRID;
  const mix = Number.isFinite(Number(opts.toneMix)) ? Math.min(1, Math.max(0, Number(opts.toneMix))) : 0.55;
  const levels = toLevels(lum, toneRows, mix, opts.dither === true);
  // bodyFloor: lowest level allowed below the head rows, so a dark suit reads as fabric, not a solid block
  const floor = Math.min(LEVELS - 1, Math.max(0, Math.round(Number(opts.bodyFloor) || 0)));
  if (floor) for (let i = toneRows * GRID; i < levels.length; i++) if (levels[i] >= 0) levels[i] = Math.max(floor, levels[i]);
  return { found: true, levels };
}

/** Flood fill (on an n x n RGB buffer) from the border through pixels close to the border colour. */
function backgroundMask(px, n, tol) {
  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const border = [];
  for (let i = 0; i < n; i++) border.push(i, (n - 1) * n + i, i * n, i * n + n - 1);
  const median = [0, 1, 2].map((c) => {
    const v = border.map((i) => px[i * 3 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const mask = new Uint8Array(n * n);
  const queue = border.filter((i) => dist(rgb(i), median) < tol);
  for (const i of queue) mask[i] = 1;
  let count = queue.length;
  while (queue.length) {
    const i = queue.pop();
    const x = i % n, y = (i / n) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const j = ny * n + nx;
      if (mask[j]) continue;
      // the step limit follows smooth gradients without leaking through soft edges
      if (dist(rgb(j), median) < tol * 1.6 && dist(rgb(j), rgb(i)) < tol * 0.35) {
        mask[j] = 1;
        count++;
        queue.push(j);
      }
    }
  }
  // if almost everything matched, the photo has no plain background: keep it all
  return count > n * n * 0.8 ? new Uint8Array(n * n) : mask;
}

/** Drop lone squares on the silhouette edge and fill single-square holes inside it. */
function cleanEdges(lum) {
  const at = (x, y) => (x < 0 || y < 0 || x >= GRID || y >= GRID ? NaN : lum[y * GRID + x]);
  const copy = Float64Array.from(lum);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const nb = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)].filter((v) => !Number.isNaN(v));
      const i = y * GRID + x;
      if (!Number.isNaN(lum[i]) && nb.length <= 1) copy[i] = NaN;
      else if (Number.isNaN(lum[i]) && nb.length === 4) copy[i] = nb.reduce((a, b) => a + b, 0) / 4;
    }
  }
  lum.set(copy);
}

/**
 * Brightness -> levels 0..6. Mixes histogram equalisation (taken from the head rows, so the
 * face gets the full range) with a plain linear stretch, which keeps skin smooth instead of
 * posterised. Optional Floyd-Steinberg dithering spreads the rounding error.
 */
function toLevels(lum, toneRows, mix, dither) {
  let sample = [];
  for (let i = 0; i < toneRows * GRID; i++) if (!Number.isNaN(lum[i])) sample.push(lum[i]);
  if (sample.length < 40) sample = [...lum].filter((v) => !Number.isNaN(v));
  sample.sort((a, b) => a - b);
  const q = (p) => sample[Math.min(sample.length - 1, Math.max(0, Math.floor(p * (sample.length - 1))))];
  const lo = q(0.02), hi = q(0.98);
  const cdf = (v) => {
    let a = 0, b = sample.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (sample[m] <= v) a = m + 1;
      else b = m;
    }
    return a / sample.length;
  };
  const t = Array.from(lum, (v) => (Number.isNaN(v) ? NaN : mix * cdf(v) + (1 - mix) * Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)))));
  const out = new Array(GRID * GRID).fill(-1);
  const err = new Float64Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (Number.isNaN(t[i])) continue;
      const want = t[i] * (LEVELS - 1) + (dither ? err[i] : 0);
      const lv = Math.min(LEVELS - 1, Math.max(0, Math.round(want)));
      out[i] = lv; // 0 = darkest ... 6 = brightest
      if (!dither) continue;
      const e = want - lv;
      const spread = [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]];
      for (const [dx, dy, w] of spread) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < GRID && ny < GRID && !Number.isNaN(t[ny * GRID + nx])) err[ny * GRID + nx] += e * w;
      }
    }
  }
  return out;
}

/** A neutral head-and-shoulders silhouette used until a photo is added. */
function placeholder() {
  const out = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const head = Math.hypot((x - 19.5) / 8.5, (y - 15) / 10);
      const body = Math.hypot((x - 19.5) / 17, (y - 41) / 13);
      if (head <= 1) out.push(Math.max(0, Math.min(6, Math.round(6 - head * 4 - (x - 19.5) / 6))));
      else if (body <= 1 && y > 27) out.push(Math.max(0, Math.min(6, Math.round(4 - body * 3 - (x - 19.5) / 8))));
      else out.push(-1);
    }
  }
  return out;
}
