import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { embedAssets } from './tools/embed_assets.mjs';

const root = path.resolve('.');
const outDir = path.join(root, 'dist');

async function bundle() {
  const result = await build({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['chrome100'],
    write: false,
    loader: { '.glsl': 'text' },
    logLevel: 'info',
  });
  const js = result.outputFiles[0].text;
  const template = await readFile(path.join(root, 'index.html'), 'utf8');
  const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
  const html = template.replace('<!--APP_SCRIPT-->', () => `<script>\n${safeJs}\n</script>`);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'index.html'), html, 'utf8');
  return html;
}

await embedAssets();
await bundle();
console.log('Built dist/index.html');
