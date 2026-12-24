// public/ のフォント・GB動画・ロゴ動画（および任意でサムネイル）を src/generatedAssets.js に埋め込む（単一HTML化のため）。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function dataUrl(file, mime) {
  const buf = await readFile(path.join(root, file));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export async function embedAssets({ includeThumbs = false, outFile = 'src/generatedAssets.js' } = {}) {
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
  // ラスサビ〜最終アウトロのクリーンなロゴエンブレム（サムネイル非依存・公開版にも含める）
  const finaleEmblem = await dataUrl('public/logo/finale_emblem.webp', 'image/webp');

  // サムネイル素材は権利条件の確認待ちのため、公開用ビルドでは常に除外する。
  // ローカル録画用の完全版は --with-thumbs で dist-local/ に出力する。
  let atlas = '';
  let thumbMeta = null;
  if (includeThumbs) {
    try {
      atlas = await dataUrl('public/thumbs/atlas.webp', 'image/webp');
      const metaRaw = JSON.parse(await readFile(path.join(root, 'public/thumbs/meta.json'), 'utf8'));
      thumbMeta = {
        count: metaRaw.count,
        cols: metaRaw.atlas.cols,
        rows: metaRaw.atlas.rows,
        tileW: metaRaw.atlas.tileW,
        tileH: metaRaw.atlas.tileH,
        atlasW: metaRaw.atlas.width,
        atlasH: metaRaw.atlas.height,
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new Error('サムネイル素材が見つかりません: mv/public/thumbs/（権利条件を確認のうえ、ローカルに配置してください）');
      }
      throw err;
    }
  }

  const js = `// 自動生成: tools/embed_assets.mjs（編集しない）\nexport const FONT_CSS = ${JSON.stringify(css)};\nexport const GB_VIDEO_DATA_URL = ${JSON.stringify(gb)};\nexport const LOGO_VIDEO_DATA_URL = ${JSON.stringify(logo)};\nexport const FINALE_EMBLEM_DATA_URL = ${JSON.stringify(finaleEmblem)};\nexport const THUMB_ATLAS_DATA_URL = ${JSON.stringify(atlas)};\nexport const THUMB_META = ${JSON.stringify(thumbMeta)};\n`;
  const outPath = path.isAbsolute(outFile) ? outFile : path.join(root, outFile);
  await writeFile(outPath, js, 'utf8');
  if (thumbMeta) {
    console.log(`[assets] fonts + GB/logo videos + finale emblem + thumbnails embedded -> ${outFile} (GB ${(gb.length / 1024 / 1024).toFixed(2)} MB, logo ${(logo.length / 1024 / 1024).toFixed(2)} MB, emblem ${(finaleEmblem.length / 1024 / 1024).toFixed(2)} MB, atlas ${(atlas.length / 1024 / 1024).toFixed(2)} MB)`);
  } else {
    console.log(`[assets] fonts + GB/logo videos + finale emblem embedded -> ${outFile} (GB ${(gb.length / 1024 / 1024).toFixed(2)} MB, logo ${(logo.length / 1024 / 1024).toFixed(2)} MB, emblem ${(finaleEmblem.length / 1024 / 1024).toFixed(2)} MB; thumbnails omitted)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const includeThumbs = process.argv.includes('--with-thumbs');
  const outIdx = process.argv.indexOf('--out');
  const outFile = outIdx >= 0 ? process.argv[outIdx + 1] : 'src/generatedAssets.js';
  await embedAssets({ includeThumbs, outFile });
}
