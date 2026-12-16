// Turns a project logo (any image sharp can read) into two small PNGs embedded as data URIs,
// one per theme: the plain background becomes transparent, black/grey parts take the theme's
// text colour (dark on light cards, light on dark cards) and coloured parts keep their colour.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const SIZE = 128;

export async function loadLogo(root, path, textColors) {
  const file = path ? join(root, path) : null;
  if (!file || !existsSync(file)) return null;
  const { data, info } = await sharp(file)
    .flatten({ background: '#ffffff' })
    .trim({ background: '#ffffff', threshold: 12 })
    .resize(SIZE, SIZE, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = {};
  for (const [mode, hex] of Object.entries(textColors)) {
    const ink = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const rgba = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < info.width * info.height; i++) {
      const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      let px;
      if (sat < 40) {
        // greyscale: white is the background, black is the mark -> theme ink with matching opacity
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        px = [...ink, Math.round(255 * (1 - lum / 255))];
      } else px = [r, g, b, 255]; // coloured parts keep their own colour
      rgba.set(px, i * 4);
    }
    const png = await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9, palette: true }).toBuffer();
    out[mode] = `data:image/png;base64,${png.toString('base64')}`;
  }
  return out;
}
