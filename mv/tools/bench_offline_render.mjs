// オフラインレンダーの簡易ベンチマーク（1フレームずつ制御して描画時間を実測）
//
// 使い方（Playwright をインストールした任意のディレクトリから）:
//   node bench_offline_render.mjs 1080 2,10,32,70,93.5,104
//   node bench_offline_render.mjs 4k   2,10,32,70,93.5,104
//
// 環境変数:
//   MV_HTML=/path/to/mv/dist/index.html  対象HTML（省略時は ../dist/index.html）
//   USE_ACCELERATED_2D=1                 --disable-accelerated-2d-canvas を外す（比較用・非常に遅い）
//   SAVE_PNG=1                           最初のサンプルだけ PNG を /tmp に保存
//   RESULTS_JSON=/path/result.json       計測結果を JSON に保存
//
// 重要:
//   - SwiftShader 環境で Canvas2D の blur フィルタが極端に遅くなるため、
//     --disable-accelerated-2d-canvas を付けると 1080p/4K とも大幅に速くなる。
//   - ページ内の連続 rAF ループは止め、requestAnimationFrame をキュー化して
//     1回だけステップ実行する（__mv.seekAndWait は 3 rAF 待つので使わない）。
//   - 描画後は gl.readPixels で同期・読み出しまでを計測する。

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const resKey = process.argv[2] || '1080';
const samples = (process.argv[3] || '2,10,32,70,93.5,104').split(',').map(Number);
const htmlPath = process.env.MV_HTML || fileURLToPath(new URL('../dist/index.html', import.meta.url));
const disable2dAccel = process.env.USE_ACCELERATED_2D !== '1';
const savePng = process.env.SAVE_PNG === '1';
const resultsJson = process.env.RESULTS_JSON || '';

const args = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--disable-gpu-sandbox',
  '--disable-dev-shm-usage',
  '--allow-file-access-from-files',
  '--autoplay-policy=no-user-gesture-required',
];
if (disable2dAccel) args.push('--disable-accelerated-2d-canvas');

const browser = await chromium.launch({ headless: true, channel: 'chromium', args });
const page = await browser.newPage();
page.setDefaultTimeout(300000);
page.on('pageerror', (err) => console.error('[pageerror]', err.message));

// rAF をキュー化して、任意のタイミングで 1 フレームだけ実行できるようにする
await page.addInitScript(() => {
  const q = [];
  let nextId = 1;
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    q.push({ id, cb });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const i = q.findIndex((x) => x.id === id);
    if (i >= 0) q.splice(i, 1);
  };
  window.__rafQueue = q;
  window.__stepFrame = (now) => {
    const batch = q.splice(0, q.length);
    for (const item of batch) item.cb(now ?? performance.now());
    return batch.length;
  };
});

const url = pathToFileURL(htmlPath).href + '?res=' + encodeURIComponent(resKey) + '&paused=1&noaudio=1&clean=1';
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
const loadMs = Date.now() - t0;
await page.evaluate(async () => {
  await window.__mv.fontsReady;
  await Promise.all([window.__mv.gbReadyPromise, window.__mv.logoReadyPromise]);
});
const info = await page.evaluate(() => {
  const c = document.getElementById('mv-canvas');
  const gl = c.getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    res: window.__mv.resolution,
    canvas: [c.width, c.height],
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    duration: window.__mv.duration,
  };
});
console.log('loaded', (loadMs / 1000).toFixed(2), 's', JSON.stringify({ ...info, disable2dAccel }));

async function measure(t, save = false) {
  // 時刻をセットし、アクティブなロゴ/GB動画をシークしてフォント読込完了まで待つ
  await page.evaluate(async (tt) => {
    const mv = window.__mv;
    mv.seek(tt);
    const waits = [];
    const seekTo = (video, target) => new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      if (Math.abs(video.currentTime - target) < 0.015 && video.readyState >= 2) { fin(); return; }
      video.addEventListener('seeked', fin, { once: true });
      setTimeout(fin, 1500);
      try { video.currentTime = target; } catch { fin(); }
    });
    // ロゴ: 0〜6.05s（6秒ループ）
    if (tt >= -0.05 && tt <= 6.05) {
      const v = mv.logoVideo;
      const dur = v.duration && Number.isFinite(v.duration) ? v.duration : 6.0;
      const safeEnd = Math.max(0.1, dur - 0.04);
      waits.push(seekTo(v, Math.min((((tt % dur) + dur) % dur), safeEnd)));
    }
    // 公式GB: 66.21〜98.13s
    if (tt >= 66.21 && tt <= 98.13) {
      const v = mv.gbVideo;
      const dur = (v.duration && Number.isFinite(v.duration) ? v.duration : 31.5) - 0.06;
      waits.push(seekTo(v, Math.max(0, Math.min(dur, tt - 66.46))));
    }
    await Promise.all(waits);
    await mv.fontsReady;
    await new Promise((r) => setTimeout(r, 0));
  }, t);

  const r = await page.evaluate((savePng) => {
    const c = document.getElementById('mv-canvas');
    const gl = c.getContext('webgl2');
    const w = c.width, h = c.height;
    const p0 = performance.now();
    const n = window.__stepFrame();          // 1フレームだけ描画
    const p1 = performance.now();
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf); // 同期＋読み出し
    const p2 = performance.now();
    let data = null;
    if (savePng) data = c.toDataURL('image/png');
    const p3 = performance.now();
    return { stepMs: p1 - p0, renderMs: p2 - p1, pngMs: p3 - p2, bytes: buf.length, n, data };
  }, save);

  let pngBytes = 0;
  if (r.data) {
    const buf = Buffer.from(r.data.slice(r.data.indexOf(',') + 1), 'base64');
    pngBytes = buf.length;
    const fn = path.join('/tmp', `mv_bench_${resKey}_t${t}.png`);
    fs.writeFileSync(fn, buf);
    console.log('saved', fn, `(${(pngBytes / 1048576).toFixed(2)} MB)`);
  }
  return { t, stepMs: r.stepMs, renderMs: r.renderMs, pngMs: r.pngMs, bytes: r.bytes, pngBytes };
}

console.log('warmup...');
await measure(samples[0], false);
const results = [];
for (let i = 0; i < samples.length; i++) {
  const t = samples[i];
  const r = await measure(t, savePng && i === 0);
  const total = (r.stepMs + r.renderMs) / 1000;
  console.log(
    `t=${String(t).padStart(5)}s  step=${(r.stepMs / 1000).toFixed(3)}s  ` +
    `render+read=${(r.renderMs / 1000).toFixed(2)}s  total=${total.toFixed(2)}s` +
    (r.pngMs > 0.5 ? `  png=${(r.pngMs / 1000).toFixed(2)}s` : '')
  );
  results.push(r);
}
const totalSec = results.reduce((a, r) => a + (r.stepMs + r.renderMs) / 1000, 0);
console.log('avg sample total', (totalSec / results.length).toFixed(2), 's/frame');
if (resultsJson) {
  fs.writeFileSync(resultsJson, JSON.stringify({ resKey, info, disable2dAccel, loadMs, results }, null, 2));
  console.log('wrote', resultsJson);
}
await browser.close();
