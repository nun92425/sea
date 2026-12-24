import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { embedAssets } from './tools/embed_assets.mjs';

const root = path.resolve('.');
const withThumbs = process.argv.includes('--with-thumbs');
const outDir = path.join(root, withThumbs ? 'dist-local' : 'dist');
const localAssetsPath = path.join(root, 'src/generatedAssets.local.js');

async function bundle() {
  const plugins = withThumbs ? [{
    name: 'local-thumb-assets',
    setup(b) {
      // 公開用の generatedAssets.js はサムネイルを含めず、ローカル完全版だけ別ファイルへ差し替える
      b.onResolve({ filter: /^\.\/generatedAssets\.js$/ }, (args) =>
        args.importer === path.join(root, 'src/main.js') ? { path: localAssetsPath } : undefined
      );
    },
  }] : [];
  const result = await build({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['chrome100'],
    write: false,
    loader: { '.glsl': 'text' },
    logLevel: 'info',
    plugins,
  });
  const js = result.outputFiles[0].text;
  const template = await readFile(path.join(root, 'index.html'), 'utf8');
  const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
  const html = template.replace('<!--APP_SCRIPT-->', () => `<script>\n${safeJs}\n</script>`);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'index.html'), html, 'utf8');
  return html;
}

if (withThumbs) {
  await embedAssets({ includeThumbs: true, outFile: 'src/generatedAssets.local.js' });
} else {
  await embedAssets({ includeThumbs: false });
}
await bundle();
console.log(`Built ${path.relative(root, path.join(outDir, 'index.html'))}`);
