// Checks every card: well-formed XML, GitHub-safe (no scripts, no outside files,
// no event handlers), embedded font present, and that librsvg (via sharp) can draw it.
// Also checks README.md image references and alt text.
// Optional: node profile/check.mjs <dir> also saves a PNG of each card's resting state there.
import { readdir, readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cardsDir = join(root, 'profile', 'cards');
const pngDir = process.argv[2];
if (pngDir) await mkdir(pngDir, { recursive: true });

/** Minimal XML well-formedness check: tags nest, attributes are quoted and unique, entities are valid. */
function wellFormed(xml) {
  const stack = [];
  let i = 0;
  const entity = /&(?:[a-zA-Z][a-zA-Z0-9]*|#[0-9]+|#x[0-9a-fA-F]+);/y;
  const checkText = (s, at) => {
    for (let k = s.indexOf('&'); k !== -1; k = s.indexOf('&', k + 1)) {
      entity.lastIndex = k;
      if (!entity.test(s)) throw new Error(`bad entity at ${at + k}`);
    }
  };
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      checkText(xml.slice(i), i);
      break;
    }
    checkText(xml.slice(i, lt), i);
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt);
      if (end === -1) throw new Error('unclosed comment');
      i = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt);
      if (end === -1) throw new Error('unclosed CDATA');
      i = end + 3;
    } else if (xml.startsWith('<?', lt)) {
      i = xml.indexOf('?>', lt) + 2;
    } else {
      const gt = xml.indexOf('>', lt);
      if (gt === -1) throw new Error(`unclosed tag at ${lt}`);
      const tag = xml.slice(lt + 1, gt);
      if (tag.startsWith('/')) {
        const name = tag.slice(1).trim();
        const open = stack.pop();
        if (open !== name) throw new Error(`</${name}> closes <${open}> at ${lt}`);
      } else {
        const self = tag.endsWith('/');
        const body = self ? tag.slice(0, -1) : tag;
        const m = /^([A-Za-z_][\w:.-]*)/.exec(body);
        if (!m) throw new Error(`bad tag name at ${lt}`);
        let rest = body.slice(m[1].length);
        const seen = new Set();
        const attr = /^\s+([A-Za-z_][\w:.-]*)\s*=\s*("[^"<]*"|'[^'<]*')/;
        let a;
        while ((a = attr.exec(rest))) {
          if (seen.has(a[1])) throw new Error(`duplicate attribute ${a[1]} in <${m[1]}>`);
          seen.add(a[1]);
          checkText(a[2], lt);
          rest = rest.slice(a[0].length);
        }
        if (rest.trim()) throw new Error(`bad attributes in <${m[1]}>: ${rest.trim().slice(0, 40)}`);
        if (!self) stack.push(m[1]);
      }
      i = gt + 1;
    }
  }
  if (stack.length) throw new Error(`unclosed <${stack.pop()}>`);
}

function githubSafe(svg) {
  const problems = [];
  if (/<script/i.test(svg)) problems.push('contains <script>');
  if (/<foreignObject/i.test(svg)) problems.push('contains <foreignObject>');
  if (/\son[a-z]+\s*=/i.test(svg)) problems.push('has an event handler attribute');
  if (/:hover/.test(svg)) problems.push('uses :hover');
  // only in-document references, or images embedded as data URIs
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*"([^"]*)"/g)) if (!m[1].startsWith('#') && !/^data:image\/(png|jpeg|webp);base64,/.test(m[1])) problems.push(`outside reference ${m[1].slice(0, 40)}`);
  for (const m of svg.matchAll(/url\(\s*([^)]*)\)/g)) {
    const u = m[1].replace(/['"]/g, '');
    if (!u.startsWith('#') && !u.startsWith('data:')) problems.push(`outside url(${u.slice(0, 40)})`);
  }
  if (!/@font-face\{font-family:'JBM'/.test(svg)) problems.push('no embedded JetBrains Mono');
  if (!/@media \(prefers-reduced-motion:reduce\)/.test(svg)) problems.push('no reduced-motion rule');
  if (!/@keyframes/.test(svg)) problems.push('no keyframes');
  // entrances play once and then stay still: no infinite loops or repeated blinking
  const plain = svg.replace(/url\(data:[^)]*\)|href="data:[^"]*"/g, ''); // embedded font/images left out
  if (/infinite|animation-iteration-count/.test(plain)) problems.push('has a repeating animation');
  for (const m of plain.matchAll(/animation:([^;}]*)/g)) if (!/\s1\s+both\s*$|^none!important$/.test(m[1].trim())) problems.push(`animation not played exactly once: ${m[1].trim().slice(0, 50)}`);
  return problems;
}

let failed = 0;
const files = (await readdir(cardsDir)).filter((f) => f.endsWith('.svg')).sort();
for (const f of files) {
  const svg = await readFile(join(cardsDir, f), 'utf8');
  const problems = [];
  try {
    wellFormed(svg);
  } catch (e) {
    problems.push(`not well-formed XML: ${e.message}`);
  }
  problems.push(...githubSafe(svg));
  const m = /<svg[^>]*width="(\d+)" height="(\d+)"/.exec(svg);
  try {
    const img = sharp(Buffer.from(svg), { density: 72 });
    const meta = await img.metadata();
    if (m && (meta.width !== +m[1] || meta.height !== +m[2])) problems.push(`renders at ${meta.width}x${meta.height}`);
    if (pngDir) await img.png().toFile(join(pngDir, f.replace(/\.svg$/, '.png')));
  } catch (e) {
    problems.push(`librsvg could not render it: ${e.message}`);
  }
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${f.padEnd(24)} ${m ? `${m[1]}x${m[2]}` : '?'} ${(svg.length / 1024).toFixed(1)} KB${problems.length ? '\n     - ' + problems.join('\n     - ') : ''}`);
}

// README: every card referenced, both modes exist, every image has alt text
const readme = await readFile(join(root, 'README.md'), 'utf8');
const imgs = [...readme.matchAll(/<img ([^>]*)>/g)].map((m) => m[1]);
const readmeProblems = [];
for (const attrs of imgs) {
  const src = /src="([^"?]+)(?:\?[^"]*)?"/.exec(attrs)?.[1]; // the ?v=<version> cache-buster is not part of the path
  const alt = /alt="([^"]*)"/.exec(attrs)?.[1];
  if (!alt || !alt.trim()) readmeProblems.push(`missing alt for ${src}`);
  if (!src || !existsSync(join(root, src))) readmeProblems.push(`missing file ${src}`);
  const dark = src?.replace('-light.svg', '-dark.svg');
  if (!readme.includes(`srcset="${dark}`) || !existsSync(join(root, dark))) readmeProblems.push(`no dark version for ${src}`);
}
console.log(`${readmeProblems.length ? 'FAIL' : 'ok  '} README.md: ${imgs.length} images${readmeProblems.length ? '\n     - ' + readmeProblems.join('\n     - ') : ''}`);
if (readmeProblems.length) failed++;

console.log(failed ? `\n${failed} problem file(s).` : `\nAll ${files.length} cards are valid.`);
process.exit(failed ? 1 : 0);
