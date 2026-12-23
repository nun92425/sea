// public/ のフォント・GB動画を src/generatedAssets.js に埋め込む（単一HTML化のため）。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function dataUrl(file, mime) {
  const buf = await readFile(path.join(root, file));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export async function embedAssets() {
  const fonts = [
    ['Shippori Mincho', 400, 'public/fonts/ShipporiMincho-Regular.woff2'],
    ['Shippori Mincho', 600, 'public/fonts/ShipporiMincho-SemiBold.woff2'],
    ['Great Vibes', 400, 'public/fonts/GreatVibes-Regular.woff2'],
  ];
  let css = '';
  for (const [family, weight, file] of fonts) {
    const url = await dataUrl(file, 'font/woff2');
    css += `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:block;src:url("${url}") format("woff2");}\n`;
  }
  const gb = await dataUrl('public/gb/yuragi_gb_720p.webm', 'video/webm');
  const logo = await dataUrl('public/logo/tsuki_logo_6s.webm', 'video/webm');
  const js = `// 自動生成: tools/embed_assets.mjs（編集しない）\nexport const FONT_CSS = ${JSON.stringify(css)};\nexport const GB_VIDEO_DATA_URL = ${JSON.stringify(gb)};\nexport const LOGO_VIDEO_DATA_URL = ${JSON.stringify(logo)};\n`;
  await writeFile(path.join(root, 'src/generatedAssets.js'), js, 'utf8');
  console.log(`[assets] fonts + GB/logo videos embedded (GB ${(gb.length / 1024 / 1024).toFixed(2)} MB, logo ${(logo.length / 1024 / 1024).toFixed(2)} MB)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await embedAssets();
}
