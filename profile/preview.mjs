// Local preview: shows README.md in light and dark side by side, each at the
// width GitHub gives a profile README. Run: npm run preview
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 4173;
const README_WIDTH = 838; // content width of a profile README on github.com (desktop)

const tidy = (html) => html.replace(/<a href=/g, '<a target="_blank" rel="noopener" href=').replace(/<!--[\s\S]*?-->/g, '');

// forced light or dark: the <source> is dropped and every image points at that mode's file
function panel(readme, mode) {
  const html = tidy(readme.replace(/<source [^>]*>/g, '').replace(/-light\.svg(\?v=[0-9a-f]+)?"/g, `-${mode}.svg"`));
  return `<section class="${mode}"><h2>${mode === 'light' ? 'claro' : 'oscuro'}</h2><article>${html}</article></section>`;
}

// automatic: the README exactly as GitHub gets it, so <picture> picks the file from the system/browser theme
function autoPanel(readme) {
  return `<section class="auto"><h2>automático · sigue el tema de tu sistema o navegador, como en GitHub</h2><article>${tidy(readme)}</article></section>`;
}

async function page() {
  const readme = await readFile(join(root, 'README.md'), 'utf8');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Vista previa del README del perfil</title>
<style>
  body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#e8e8e8}
  main{display:flex;flex-wrap:wrap;gap:24px;justify-content:center;padding:24px}
  section{border-radius:8px;padding:16px 24px 24px;box-sizing:content-box;width:${README_WIDTH}px}
  section.light{background:#ffffff;color:#1f2328;border:1px solid #d1d9e0}
  section.dark{background:#0d1117;color:#f0f6fc;border:1px solid #3d444d}
  section.auto{background:#ffffff;color:#1f2328;border:2px solid #1c66d6}
  @media (prefers-color-scheme: dark){section.auto{background:#0d1117;color:#f0f6fc}}
  h2{margin:0 0 12px;font-size:12px;text-transform:uppercase;letter-spacing:.08em;opacity:.6}
  article p{margin:0 0 16px}
  img{max-width:100%;box-sizing:content-box;vertical-align:middle}
</style></head><body><main>${autoPanel(readme)}${panel(readme, 'light')}${panel(readme, 'dark')}</main></body></html>`;
}

const types = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.html': 'text/html; charset=utf-8' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': types['.html'], 'Cache-Control': 'no-store' });
      return res.end(await page());
    }
    const file = normalize(join(root, decodeURIComponent(url.pathname)));
    const ext = file.slice(file.lastIndexOf('.'));
    if (!file.startsWith(join(root, 'profile') + sep) || !types[ext]) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[ext], 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Vista previa: http://127.0.0.1:${port}/`));
