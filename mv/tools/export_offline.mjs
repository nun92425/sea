#!/usr/bin/env node
// フル版MVをヘッドレス Chromium で 1 フレームずつ描画し、ffmpeg へストリームして MP4 を書き出す。
// 分割チャンク + 再開対応。実行中にエージェント/ターミナルが切れても、別プロセスとして続行できる。
//
// 使い方:
//   cd /workspaces/sea
//   PLAYWRIGHT_BROWSERS_PATH=/tmp/mvbench/browsers \
//     node mv/tools/export_offline.mjs --res 1080 --out mv/out/export-1080p
//   # 音声も同時に mux する場合:
//   ... --audio /path/to/full_audio.wav --offset 0
//   # 無音で書き出し済みの video_only.mp4 に後から音声だけ足す場合:
//   ... --out mv/out/export-1080p --mux-only --audio /path/to/full_audio.wav --offset 0
//
// 主なオプション:
//   --res 1080|720|540|1440|4k   解像度（既定 1080）
//   --out DIR                    出力先（既定 mv/out/export-<res>）
//   --html FILE                  対象HTML（既定 mv/dist-local/index.html）
//   --duration SEC               尺（既定 235.8）
//   --fps N                      フレームレート（既定 30）
//   --chunk-frames N             1チャンクのフレーム数（既定 300 = 10秒）
//   --audio FILE                 音声ファイル（WAV/MP3など。無指定なら無音版）
//   --offset SEC                 音源先頭のオフセット秒（既定 0）
//   --crf N / --preset NAME      libx264 設定（既定 16 / medium）
//   --mux-only                   既存のチャンク/動画に音声だけmux
//   --force                      チャンクを削除して最初から再描画
//   --help                       ヘルプ
//
// Playwright はリポジトリ内・/tmp/mvbench 等から自動検出し、ブラウザは
// /tmp/mvbench/browsers があれば自動で使う。詳細な手順はルートの 書き出し手順.md を参照。

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mvRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(mvRoot, '..');

// Playwright はリポジトリ外（/tmp/mvbench 等）に入っている場合があるため動的に探す。
// 環境変数 PLAYWRIGHT_MODULE で index.mjs のパスを明示することも可能。
async function loadChromium() {
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/tmp/mvbench/browsers')) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = '/tmp/mvbench/browsers';
  }
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright',
    path.join(mvRoot, 'node_modules', 'playwright', 'index.mjs'),
    path.join(repoRoot, 'node_modules', 'playwright', 'index.mjs'),
    '/tmp/mvbench/node_modules/playwright/index.mjs',
  ].filter(Boolean);
  let lastErr = null;
  for (const cand of candidates) {
    try {
      const mod = await import(cand);
      if (mod?.chromium) return mod.chromium;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    'playwright が見つかりません。`cd /tmp/mvbench && npm install playwright` を実行するか、' +
      'PLAYWRIGHT_MODULE=/path/to/node_modules/playwright/index.mjs を指定してください' +
      (lastErr ? `（最後のエラー: ${lastErr.message}）` : ''),
  );
}

const RES_PRESETS = {
  '540': [960, 540],
  '720': [1280, 720],
  '1080': [1920, 1080],
  '1440': [2560, 1440],
  '4k': [3840, 2160],
};

function usage() {
  console.log(`使い方: node mv/tools/export_offline.mjs [options]

  --res 1080|720|540|1440|4k   解像度（既定 1080）
  --out DIR                    出力先（既定 mv/out/export-<res>）
  --html FILE                  対象HTML（既定 mv/dist-local/index.html）
  --duration SEC               尺（既定 235.8）
  --fps N                      fps（既定 30）
  --chunk-frames N             1チャンクのフレーム数（既定 300）
  --audio FILE                 音声ファイル（無指定なら無音版 final_silent.mp4）
  --offset SEC                 音源先頭オフセット秒（既定 0）
  --crf N / --preset NAME      x264 設定（既定 16 / medium）
  --mux-only                   既存の video_only.mp4 に音声のみ mux
  --force                      既存チャンクを削除して最初から描画
  --help                       このヘルプ`);
}

function parseArgs(argv) {
  const opt = {
    res: '1080',
    out: '',
    html: '',
    duration: 235.8,
    fps: 30,
    chunkFrames: 300,
    audio: '',
    offset: 0,
    crf: 16,
    preset: 'medium',
    muxOnly: false,
    force: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} には値が必要です`);
      return argv[++i];
    };
    if (a === '--help' || a === '-h') {
      opt.help = true;
    } else if (a === '--res') opt.res = next().toLowerCase();
    else if (a === '--out') opt.out = next();
    else if (a === '--html') opt.html = next();
    else if (a === '--duration') opt.duration = Number(next());
    else if (a === '--fps') opt.fps = Number(next());
    else if (a === '--chunk-frames') opt.chunkFrames = Number(next());
    else if (a === '--audio') opt.audio = next();
    else if (a === '--offset') opt.offset = Number(next());
    else if (a === '--crf') opt.crf = Number(next());
    else if (a === '--preset') opt.preset = next();
    else if (a === '--mux-only') opt.muxOnly = true;
    else if (a === '--force') opt.force = true;
    else throw new Error(`不明なオプション: ${a}`);
  }
  return opt;
}

function findFfmpeg(explicit = '') {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  if (process.env.FFMPEG) candidates.push(process.env.FFMPEG);
  candidates.push('ffmpeg');
  for (const c of candidates) {
    const r = spawnSync(c, ['-version'], { stdio: 'ignore' });
    if (!r.error && r.status === 0) return c;
  }
  try {
    const r = spawnSync('python3', ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' });
    if (r.status === 0) {
      const p = r.stdout.trim();
      if (p) {
        const t = spawnSync(p, ['-version'], { stdio: 'ignore' });
        if (!t.error && t.status === 0) return p;
      }
    }
  } catch {}
  throw new Error('ffmpeg が見つかりません。PATH に追加するか環境変数 FFMPEG で指定してください');
}

function runFfmpeg(ffmpeg, args, label = 'ffmpeg') {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => { err = (err + d.toString()).slice(-6000); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} が失敗 (exit ${code}):\n${err}`));
    });
  });
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

async function statSafe(p) {
  try { return await fsp.stat(p); } catch { return null; }
}

function fmtDur(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '?';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}時間${String(m).padStart(2, '0')}分` : `${m}分${String(r).padStart(2, '0')}秒`;
}

function nowIso() { return new Date().toISOString(); }

const opt = parseArgs(process.argv.slice(2));
if (opt.help) { usage(); process.exit(0); }

const resKey = opt.res === '2160' ? '4k' : opt.res;
if (!RES_PRESETS[resKey]) throw new Error(`未対応の解像度: ${opt.res}（540 / 720 / 1080 / 1440 / 4k）`);
const [width, height] = RES_PRESETS[resKey];
if (!(opt.duration > 0)) throw new Error('--duration は正の秒数で指定してください');
if (!(opt.fps > 0)) throw new Error('--fps は正の数で指定してください');
if (!(opt.chunkFrames >= 1)) throw new Error('--chunk-frames は 1 以上にしてください');
if (!(opt.offset >= 0)) throw new Error('--offset は 0 以上にしてください');

const outDir = path.resolve(repoRoot, opt.out || path.join('mv', 'out', `export-${resKey}`));
const htmlPath = path.resolve(repoRoot, opt.html || path.join('mv', 'dist-local', 'index.html'));
const chunksDir = path.join(outDir, 'chunks');
const videoOnlyPath = path.join(outDir, 'video_only.mp4');
const finalPath = path.join(outDir, 'final.mp4');
const silentPath = path.join(outDir, 'final_silent.mp4');
const concatListPath = path.join(outDir, 'concat.txt');
const jobPath = path.join(outDir, 'job.json');
const progressPath = path.join(outDir, 'progress.json');
const logPath = path.join(outDir, 'export.log');
const ffmpeg = findFfmpeg();

const totalFrames = Math.ceil(Number((opt.duration * opt.fps).toFixed(6)));
const totalChunks = Math.ceil(totalFrames / opt.chunkFrames);

async function log(msg) {
  const line = `[${nowIso()}] ${msg}`;
  console.log(line);
  try { await fsp.mkdir(outDir, { recursive: true }); await fsp.appendFile(logPath, line + '\n'); } catch {}
}

async function writeProgress(extra = {}) {
  const data = { ...progressState, ...extra, updatedAt: nowIso() };
  progressState = data;
  try {
    await fsp.mkdir(outDir, { recursive: true });
    await fsp.writeFile(progressPath + '.tmp', JSON.stringify(data, null, 2) + '\n');
    await fsp.rename(progressPath + '.tmp', progressPath);
  } catch {}
}

let progressState = {
  status: 'starting',
  res: resKey,
  width,
  height,
  fps: opt.fps,
  duration: opt.duration,
  totalFrames,
  renderedFrames: 0,
  completedChunks: 0,
  totalChunks,
  outDir,
  startedAt: nowIso(),
};

async function maybeWriteJob(htmlStat) {
  const job = {
    version: 1,
    res: resKey, width, height, fps: opt.fps, duration: opt.duration,
    totalFrames, chunkFrames: opt.chunkFrames, crf: opt.crf, preset: opt.preset,
    html: htmlStat ? { path: htmlPath, size: htmlStat.size, mtimeMs: Math.floor(htmlStat.mtimeMs) } : null,
  };
  if (await exists(jobPath)) {
    const old = JSON.parse(await fsp.readFile(jobPath, 'utf8'));
    const keys = ['res', 'width', 'height', 'fps', 'duration', 'totalFrames', 'chunkFrames', 'crf', 'preset'];
    const diffs = keys.filter((k) => old[k] !== job[k]);
    if (htmlStat && old.html && (old.html.size !== job.html.size || old.html.mtimeMs !== job.html.mtimeMs)) {
      diffs.push('html(変更あり)');
    }
    if (diffs.length && !opt.force) {
      throw new Error(`既存の出力設定と一致しません（${diffs.join(', ')}）。--out を変えるか --force を付けてください: ${outDir}`);
    }
    if (diffs.length && opt.force) await fsp.writeFile(jobPath, JSON.stringify(job, null, 2) + '\n');
  } else {
    await fsp.writeFile(jobPath, JSON.stringify(job, null, 2) + '\n');
  }
  return job;
}

async function ensureChunksForConcat() {
  for (let i = 0; i < totalChunks; i++) {
    const chunkPath = path.join(chunksDir, `chunk_${String(i).padStart(4, '0')}.mp4`);
    const donePath = chunkPath + '.done';
    if (!(await exists(donePath)) || !(await exists(chunkPath))) {
      throw new Error(`チャンクが未完成です: ${path.basename(chunkPath)}（同じコマンドで再実行すると途中から再開します）`);
    }
  }
}

async function concatChunks() {
  await ensureChunksForConcat();
  const lines = [];
  for (let i = 0; i < totalChunks; i++) {
    const p = path.join(chunksDir, `chunk_${String(i).padStart(4, '0')}.mp4`);
    lines.push(`file '${p.replace(/'/g, "'\\''")}'`);
  }
  await fsp.writeFile(concatListPath, lines.join('\n') + '\n', 'utf8');
  await runFfmpeg(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', concatListPath,
    '-c', 'copy', '-movflags', '+faststart', videoOnlyPath,
  ], 'concat');
  const st = await statSafe(videoOnlyPath);
  if (!st || st.size < 1000) throw new Error('concat 後の video_only.mp4 が空です');
  return st;
}

async function muxAudio(audioPath) {
  if (!(await exists(audioPath))) throw new Error(`音声ファイルが見つかりません: ${audioPath}`);
  if (!(await exists(videoOnlyPath))) await concatChunks();
  await runFfmpeg(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', videoOnlyPath,
    '-ss', String(opt.offset), '-i', audioPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2',
    '-t', String(opt.duration), '-movflags', '+faststart', finalPath,
  ], 'mux');
  const st = await statSafe(finalPath);
  if (!st || st.size < 1000) throw new Error('mux 後の final.mp4 が空です');
  return st;
}

async function main() {
  await fsp.mkdir(outDir, { recursive: true });

  if (opt.muxOnly) {
    if (!opt.audio) throw new Error('--mux-only には --audio FILE が必要です');
    await writeProgress({ status: 'muxing', startedAt: nowIso() });
    await log(`mux-only: ${videoOnlyPath} + ${opt.audio} (offset=${opt.offset}s)`);
    const st = await muxAudio(path.resolve(process.cwd(), opt.audio));
    await writeProgress({ status: 'done', finalVideo: finalPath, finalBytes: st.size, hasAudio: true });
    await log(`完了: ${finalPath} (${(st.size / 1024 / 1024).toFixed(1)} MB)`);
    return;
  }

  await maybeWriteJob(null);

  if (!(await exists(htmlPath))) {
    throw new Error(`対象HTMLが見つかりません: ${htmlPath}\n完全版は \`cd mv && node build.mjs --with-thumbs\` で生成してください`);
  }
  const htmlStat = await fsp.stat(htmlPath);
  const htmlBuffer = await fsp.readFile(htmlPath);
  await maybeWriteJob(htmlStat);

  if (opt.force && (await exists(chunksDir))) {
    await fsp.rm(chunksDir, { recursive: true, force: true });
  }
  await fsp.mkdir(chunksDir, { recursive: true });

  let completedBefore = 0;
  for (let i = 0; i < totalChunks; i++) {
    const chunkPath = path.join(chunksDir, `chunk_${String(i).padStart(4, '0')}.mp4`);
    if ((await exists(chunkPath + '.done')) && (await statSafe(chunkPath))?.size > 1000) completedBefore++;
  }

  const startedMs = Date.now();
  const frameBytes = width * height * 4;
  let renderedFrames = completedBefore * opt.chunkFrames;
  if (renderedFrames > totalFrames) renderedFrames = totalFrames;
  let completedChunks = completedBefore;
  const audioPath = opt.audio ? path.resolve(process.cwd(), opt.audio) : '';
  if (audioPath && !(await exists(audioPath))) throw new Error(`音声ファイルが見つかりません: ${audioPath}`);

  await writeProgress({
    status: 'rendering', renderedFrames, completedChunks,
    percent: +(renderedFrames / totalFrames * 100).toFixed(2),
    startedAt: new Date(startedMs).toISOString(),
    message: `ffmpeg=${ffmpeg} html=${htmlPath}`,
  });
  await log(`開始: res=${resKey} (${width}x${height}) ${opt.fps}fps ${totalFrames}フレーム / ${totalChunks}チャンク (${opt.chunkFrames}フレームずつ) out=${outDir}`);
  await log(`既存の完了チャンク: ${completedBefore}/${totalChunks}（不足分のみ描画します）`);
  if (!audioPath) await log('音声未指定: 無音版 final_silent.mp4 を書き出します（後から --mux-only で音声を追加可能）');

  // HTTP server: index.html を配信し、ページから POST /frame された RGBA 生フレームを ffmpeg へ流す
  let writeSink = null;
  let sinkError = null;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(htmlBuffer);
      return;
    }
    if (req.method === 'POST' && u.pathname === '/frame') {
      const parts = [];
      req.on('data', (c) => parts.push(c));
      req.on('end', async () => {
        try {
          if (!writeSink) throw new Error('active frame sink がありません');
          const buf = Buffer.concat(parts);
          if (buf.length !== frameBytes) throw new Error(`フレームサイズ不一致: ${buf.length} != ${frameBytes}`);
          await writeSink(buf);
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('ok');
        } catch (err) {
          sinkError = err;
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end(String(err?.message || err));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const chromium = await loadChromium();
  const browserArgs = [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-accelerated-2d-canvas',
  ];
  let browser = null;
  try {
    browser = await chromium.launch({ headless: true, channel: 'chromium', args: browserArgs });

    for (let ci = 0; ci < totalChunks; ci++) {
      const chunkPath = path.join(chunksDir, `chunk_${String(ci).padStart(4, '0')}.mp4`);
      const donePath = chunkPath + '.done';
      if ((await exists(donePath)) && (await statSafe(chunkPath))?.size > 1000) {
        continue;
      }
      await fsp.rm(donePath, { force: true });
      await fsp.rm(chunkPath, { force: true });
      const frameStart = ci * opt.chunkFrames;
      const frameEnd = Math.min(totalFrames, frameStart + opt.chunkFrames);
      const chunkFrames = frameEnd - frameStart;

      const chunkStartMs = Date.now();
      log(`チャンク ${ci + 1}/${totalChunks} 開始: frame ${frameStart}..${frameEnd - 1} (${chunkFrames}フレーム)`);

      const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(opt.fps),
        '-i', 'pipe:0',
        '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
        '-c:v', 'libx264', '-preset', opt.preset, '-crf', String(opt.crf),
        '-r', String(opt.fps),
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
        chunkPath,
      ];
      const proc = spawn(ffmpeg, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
      let ffErr = '';
      proc.stderr.on('data', (d) => { ffErr = (ffErr + d.toString()).slice(-4000); });
      const ffDone = new Promise((resolve, reject) => {
        proc.on('error', reject);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg chunk ${ci} 失敗 (exit ${code}):\n${ffErr}`));
        });
      });
      sinkError = null;
      writeSink = (buf) => new Promise((resolve, reject) => {
        if (!proc.stdin.writable) { reject(new Error('ffmpeg stdin が閉じています')); return; }
        proc.stdin.write(buf, (err) => (err ? reject(err) : resolve()));
      });

      let page = null;
      try {
        page = await browser.newPage();
        page.setDefaultTimeout(300000);
        page.on('pageerror', (err) => console.error('[pageerror]', err.message));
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
          window.__stepFrame = (now) => {
            const batch = q.splice(0, q.length);
            for (const item of batch) item.cb(now ?? performance.now());
            return batch.length;
          };
        });
        const url = `${baseUrl}/index.html?res=${encodeURIComponent(resKey)}&paused=1&noaudio=1&clean=1&duration=${encodeURIComponent(opt.duration)}`;
        await page.goto(url, { waitUntil: 'load', timeout: 120000 });
        const info = await page.evaluate(async () => {
          await window.__mv.fontsReady;
          await Promise.all([window.__mv.gbReadyPromise, window.__mv.logoReadyPromise, window.__mv.thumbsReady]);
          return {
            resolution: window.__mv.resolution,
            canvas: [document.getElementById('mv-canvas').width, document.getElementById('mv-canvas').height],
            duration: window.__mv.duration,
            renderer: (() => {
              const gl = document.getElementById('mv-canvas').getContext('webgl2');
              const ext = gl.getExtension('WEBGL_debug_renderer_info');
              return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
            })(),
          };
        });
        if (info.canvas[0] !== width || info.canvas[1] !== height) {
          throw new Error(`キャンバス解像度不一致: ${info.canvas.join('x')} != ${width}x${height}`);
        }
        if (ci === 0) await log(`ページ読込OK: canvas=${info.canvas.join('x')} renderer=${info.renderer}`);

        await page.evaluate(({ frameEndpoint }) => {
          const mv = window.__mv;
          const c = document.getElementById('mv-canvas');
          const gl = c.getContext('webgl2');
          const w = c.width, h = c.height;
          const buf = new Uint8Array(w * h * 4);
          if (typeof window.__stepFrame !== 'function') throw new Error('__stepFrame がありません');

          function seekVideo(video, target) {
            return new Promise((resolve) => {
              let done = false;
              let timer = null;
              const fin = () => {
                if (done) return;
                done = true;
                if (timer) clearTimeout(timer);
                video.removeEventListener('seeked', fin);
                resolve();
              };
              if (Math.abs(video.currentTime - target) < 0.004 && video.readyState >= 2) { fin(); return; }
              timer = setTimeout(fin, 1500);
              video.addEventListener('seeked', fin, { once: true });
              try { video.currentTime = target; } catch { fin(); }
            });
          }

          window.__offlineCapture = async (t) => {
            mv.seek(t);
            const waits = [];
            // ロゴ映像（0〜6.05s、6秒ループ）
            if (t >= -0.05 && t <= 6.05) {
              const v = mv.logoVideo;
              const dur = v.duration && Number.isFinite(v.duration) ? v.duration : 6.0;
              const safeEnd = Math.max(0.1, dur - 0.04);
              const target = Math.min((((t % dur) + dur) % dur), safeEnd);
              waits.push(seekVideo(v, target));
            }
            // 公式GB映像（66.21〜98.13s）
            if (t >= 66.21 && t <= 98.13) {
              const v = mv.gbVideo;
              const dur = (v.duration && Number.isFinite(v.duration) ? v.duration : 31.5) - 0.06;
              const target = Math.max(0, Math.min(dur, t - 66.46));
              waits.push(seekVideo(v, target));
            }
            await Promise.all(waits);
            await new Promise((r) => setTimeout(r, 0));
            const stepped = window.__stepFrame();
            if (stepped < 1) throw new Error('renderFrame が実行されませんでした');
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            const res = await fetch(frameEndpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: buf,
            });
            if (!res.ok) throw new Error(`frame POST 失敗: ${res.status} ${await res.text().catch(() => '')}`);
          };
        }, { frameEndpoint: `${baseUrl}/frame` });

        for (let f = frameStart; f < frameEnd; f++) {
          const t = f / opt.fps;
          await page.evaluate((tt) => window.__offlineCapture(tt), t);
          if (sinkError) throw sinkError;
          renderedFrames++;
          if ((f - frameStart) % 15 === 14 || f === frameEnd - 1) {
            const elapsed = (Date.now() - startedMs) / 1000;
            const doneNow = renderedFrames;
            const speed = elapsed / Math.max(1, doneNow - completedBefore * opt.chunkFrames);
            const eta = (totalFrames - doneNow) * speed;
            await writeProgress({
              status: 'rendering',
              renderedFrames: doneNow,
              completedChunks,
              percent: +(doneNow / totalFrames * 100).toFixed(2),
              elapsedSec: Math.round(elapsed),
              secPerFrame: +speed.toFixed(2),
              etaSec: Math.round(eta),
              etaText: fmtDur(eta),
            });
            if (f === frameEnd - 1 || (f - frameStart) % 30 === 29) {
              console.log(`[render] ${doneNow}/${totalFrames} (${(doneNow / totalFrames * 100).toFixed(1)}%) ${speed.toFixed(2)} s/frame ETA ${fmtDur(eta)}`);
            }
          }
        }
        await page.close();
        page = null;
        proc.stdin.end();
        await ffDone;
        const st = await statSafe(chunkPath);
        if (!st || st.size < 1000) throw new Error(`チャンク出力が空です: ${chunkPath}`);
        await fsp.writeFile(donePath, 'ok\n');
        completedChunks++;
        const chunkSec = (Date.now() - chunkStartMs) / 1000;
        await writeProgress({
          status: 'rendering', renderedFrames, completedChunks,
          percent: +(renderedFrames / totalFrames * 100).toFixed(2),
        });
        await log(`チャンク ${ci + 1}/${totalChunks} 完了: ${chunkSec.toFixed(1)} 秒 (${(chunkSec / chunkFrames).toFixed(2)} s/frame), ${(st.size / 1024 / 1024).toFixed(1)} MB`);
      } catch (err) {
        try { if (page) await page.close(); } catch {}
        try { proc.stdin.destroy(); proc.kill('SIGKILL'); } catch {}
        await ffDone.catch(() => {});
        throw err;
      }
    }

    await log('全チャンク完了。video_only.mp4 に連結します...');
    await writeProgress({ status: 'concatenating', renderedFrames: totalFrames, completedChunks, percent: 100 });
    const vo = await concatChunks();
    await log(`video_only.mp4 完了: ${(vo.size / 1024 / 1024).toFixed(1)} MB`);

    let finalOut = silentPath;
    let hasAudio = false;
    if (audioPath) {
      await writeProgress({ status: 'muxing', finalVideo: finalPath, hasAudio: true });
      await log(`音声を mux します: ${audioPath} (offset=${opt.offset}s)`);
      const st = await muxAudio(audioPath);
      finalOut = finalPath;
      hasAudio = true;
      await log(`final.mp4 完了: ${(st.size / 1024 / 1024).toFixed(1)} MB`);
    } else {
      await fsp.copyFile(videoOnlyPath, silentPath);
      await log(`音声なしのため final_silent.mp4 を保存: ${silentPath}`);
    }
    const elapsed = (Date.now() - startedMs) / 1000;
    const outStat = await statSafe(finalOut);
    await writeProgress({
      status: 'done',
      renderedFrames: totalFrames,
      completedChunks,
      percent: 100,
      elapsedSec: Math.round(elapsed),
      elapsedText: fmtDur(elapsed),
      finalVideo: finalOut,
      finalBytes: outStat?.size || 0,
      hasAudio,
    });
    await log(`完了: ${finalOut} / 合計 ${fmtDur(elapsed)}（音声: ${hasAudio ? 'あり' : 'なし'}）`);
  } finally {
    try { server.close(); } catch {}
    try { if (browser) await browser.close(); } catch {}
  }
}

main().catch(async (err) => {
  try {
    await writeProgress({ status: 'error', error: String(err?.message || err) });
    await log(`エラー: ${String(err?.stack || err)}`);
  } catch {}
  console.error(err);
  process.exit(1);
});
