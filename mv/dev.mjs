import { context } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { embedAssets } from './tools/embed_assets.mjs';

const root = path.resolve('.');
const outDir = path.join(root, 'dist');
const port = Number(process.env.PORT || 5173);

async function writeHtml(js) {
  const template = await readFile(path.join(root, 'index.html'), 'utf8');
  const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
  const html = template.replace('<!--APP_SCRIPT-->', () => `<script>\n${safeJs}\n</script>`);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'index.html'), html, 'utf8');
}

await embedAssets();

const ctx = await context({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome100'],
  write: false,
  loader: { '.glsl': 'text' },
  plugins: [
    {
      name: 'inline-html',
      setup(build) {
        build.onEnd(async (result) => {
          if (result.errors.length || !result.outputFiles?.length) return;
          await writeHtml(result.outputFiles[0].text);
          console.log(`[dev] rebuilt ${new Date().toLocaleTimeString()}`);
        });
      },
    },
  ],
});

await ctx.watch();
await ctx.rebuild();

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let filePath = path.join(outDir, urlPath === '/' ? 'index.html' : urlPath);
    if (!filePath.startsWith(outDir)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const data = await readFile(filePath);
    const ext = path.extname(filePath);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.wav': 'audio/wav',
      '.mp3': 'audio/mpeg',
      '.woff2': 'font/woff2',
      '.webm': 'video/webm',
      '.mp4': 'video/mp4',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.txt': 'text/plain; charset=utf-8',
    };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

server.listen(port, () => {
  console.log(`MV previz: http://localhost:${port}`);
});
