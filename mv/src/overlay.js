import * as THREE from 'three';

// 2Dキャンバスに歌詞テロップ・トランジションを描き、WebGLのShaderPassで合成する。
// DOMオーバーレイではないので canvas.captureStream の録画にもそのまま写る。
const DESIGN_W = 1920;
const DESIGN_H = 1080;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x) => {
  const t = clamp01(x);
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
};
const bump = (t, center, halfWidth) => {
  const d = Math.abs(t - center) / halfWidth;
  if (d >= 1) return 0;
  const k = 1 - d;
  return k * k * (3 - 2 * k);
};

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function charLayout(ctx, text, letterSpacingPx) {
  const chars = Array.from(text);
  const widths = [];
  let total = 0;
  for (const ch of chars) {
    const w = ctx.measureText(ch).width;
    widths.push(w);
    total += w + letterSpacingPx;
  }
  total -= letterSpacingPx;
  return { chars, widths, total };
}

function drawChars(ctx, layout, x0, y, opts) {
  const { chars, widths, total } = layout;
  const {
    letterSpacingPx,
    alphaAt = () => 1,
    highlightCount = Infinity,
    baseColor = 'rgba(236,247,255,1)',
    highlightColor = 'rgba(255,255,255,1)',
    offsetYAt = () => 0,
    alphaScale = 1,
    backing = false,
    backingBlur = 10,
    backingAlpha = 0.9,
  } = opts;
  const drawOne = (ch, x, y, a, color) => {
    ctx.globalAlpha = Math.min(1, a);
    ctx.fillStyle = color;
    ctx.fillText(ch, x, y);
  };
  let x = x0 - total / 2;
  const n = chars.length;
  // 明るい月や水面の上でも読めるよう、文字の背後に淡い暗い影を落とす
  if (backing) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 8, 20, 0.95)';
    ctx.shadowBlur = backingBlur;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = 'rgba(1, 8, 18, 1)';
    let bx = x0 - total / 2;
    for (let i = 0; i < n; i++) {
      const a = alphaAt(i) * alphaScale * backingAlpha;
      if (a > 0.002) {
        ctx.globalAlpha = Math.min(1, a);
        ctx.fillText(chars[i], bx, y + offsetYAt(i));
      }
      bx += widths[i] + letterSpacingPx;
    }
    ctx.restore();
  }
  // ベース（未ハイライト）
  for (let i = 0; i < n; i++) {
    const a = alphaAt(i) * alphaScale;
    if (a > 0.002 && i >= highlightCount) {
      drawOne(chars[i], x, y + offsetYAt(i), a, baseColor);
    }
    x += widths[i] + letterSpacingPx;
  }
  // ハイライト（カラオケ進行）
  if (highlightCount > 0) {
    x = x0 - total / 2;
    for (let i = 0; i < n; i++) {
      const a = alphaAt(i) * alphaScale;
      if (a > 0.002 && i < highlightCount) {
        drawOne(chars[i], x, y + offsetYAt(i), a, highlightColor);
      }
      x += widths[i] + letterSpacingPx;
    }
  }
  ctx.globalAlpha = 1;
}

function drawWhole(ctx, text, x, y, opts) {
  const { letterSpacing = '0em', alpha = 1 } = opts;
  ctx.save();
  ctx.globalAlpha = alpha;
  try { ctx.letterSpacing = letterSpacing; } catch {}
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

export class OverlayRenderer {
  constructor({ cues, duration, transitions, gbOverlay, thumbAtlas, emblemImage, thumbSequence, finaleOverlay }) {
    this.cues = cues;
    this.duration = duration;
    this.transitions = transitions;
    this.gbOverlay = gbOverlay;
    this.thumbAtlas = thumbAtlas || null;       // { image: HTMLImageElement, meta: {...} }
    this.emblemImage = emblemImage || null;     // HTMLImageElement（クリーンなロゴエンブレム）
    this.thumbSequence = thumbSequence || null;
    this.finaleOverlay = finaleOverlay || null;
    this._emblemGlow = null;
    this._emblemShine = null;
    this._emblemShineCtx = null;
    this._emblemBufW = 0;
    this._emblemBufH = 0;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.premultiplyAlpha = true;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.resize(1920, 1080);
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.texture.needsUpdate = true;
  }

  update(t, duration = this.duration) {
    const ctx = this.ctx;
    const W = DESIGN_W;
    const H = DESIGN_H;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.setTransform(this.width / W, 0, 0, this.height / H, 0, 0);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    this.drawBackdrop(ctx, t, W, H);
    this.drawThumbnailSequence(ctx, t, W, H);
    for (const cue of this.cues) {
      if (t < cue.start || t > cue.end) continue;
      this.drawCue(ctx, cue, t, W, H);
    }

    this.drawGbCaption(ctx, t, W, H);
    this.drawTransitions(ctx, t, W, H, duration);
    this.texture.needsUpdate = true;
  }

  drawBackdrop(ctx, t, W, H) {
    // 1番サビ〜最終行（c1–c7）: 月の照り返し・クジラ・GBの上でも歌詞が読めるよう、歌詞側だけ淡く落とす
    const chorus = smoothstep(66.0, 66.8, t) * (1 - smoothstep(95.2, 95.9, t));
    if (chorus > 0.01) {
      const g = ctx.createRadialGradient(W * 0.30, H * 0.47, 0, W * 0.30, H * 0.47, W * 0.40);
      g.addColorStop(0, `rgba(0, 9, 24, ${(0.50 * chorus).toFixed(3)})`);
      g.addColorStop(0.52, `rgba(0, 9, 24, ${(0.30 * chorus).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 9, 24, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 2番 Aメロ〜Bメロ: 明るい海面でも中央の歌詞が読めるよう、淡い暗幕を敷く
    const dayVerse = smoothstep(108.0, 109.4, t) * (1 - smoothstep(159.0, 160.0, t));
    if (dayVerse > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.43, 0, W * 0.5, H * 0.43, W * 0.48);
      g.addColorStop(0, `rgba(0, 26, 48, ${(0.34 * dayVerse).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(0, 26, 48, ${(0.20 * dayVerse).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 26, 48, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 2番サビ〜ラスサビ: 左側の歌詞を守る
    const dayChorus = smoothstep(159.3, 160.2, t) * (1 - smoothstep(228.5, 229.5, t));
    if (dayChorus > 0.01) {
      const g = ctx.createRadialGradient(W * 0.30, H * 0.47, 0, W * 0.30, H * 0.47, W * 0.43);
      g.addColorStop(0, `rgba(0, 22, 38, ${(0.40 * dayChorus).toFixed(3)})`);
      g.addColorStop(0.52, `rgba(0, 22, 38, ${(0.24 * dayChorus).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 22, 38, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // ブリッジ（夕暮れ）: 中央の歌詞を守る
    const bridge = smoothstep(187.3, 188.2, t) * (1 - smoothstep(199.2, 200.2, t));
    if (bridge > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.43, 0, W * 0.5, H * 0.43, W * 0.44);
      g.addColorStop(0, `rgba(4, 12, 32, ${(0.36 * bridge).toFixed(3)})`);
      g.addColorStop(0.56, `rgba(4, 12, 32, ${(0.20 * bridge).toFixed(3)})`);
      g.addColorStop(1, 'rgba(4, 12, 32, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // サムネイルが画面を覆う間（ブリッジ終盤）は、中央の歌詞の背後を楕円に落として可読性を保つ
    const cardDim = smoothstep(196.4, 197.4, t) * (1 - smoothstep(199.5, 200.35, t));
    if (cardDim > 0.01) {
      ctx.save();
      ctx.translate(W * 0.5, H * 0.42);
      ctx.scale(1, 0.34);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.43);
      g.addColorStop(0, `rgba(2, 8, 24, ${(0.78 * cardDim).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(2, 8, 24, ${(0.44 * cardDim).toFixed(3)})`);
      g.addColorStop(1, 'rgba(2, 8, 24, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(-W, -H * 5, 2 * W, 10 * H);
      ctx.restore();
    }

    // 最終アウトロ: クレジット帯・英語メッセージの背後を落とす
    const credits = smoothstep(228.75, 229.45, t) * (1 - smoothstep(233.05, 233.6, t));
    if (credits > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.68, 0, W * 0.5, H * 0.68, W * 0.52);
      g.addColorStop(0, `rgba(0, 18, 34, ${(0.50 * credits).toFixed(3)})`);
      g.addColorStop(0.58, `rgba(0, 18, 34, ${(0.32 * credits).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 18, 34, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    const thanks = smoothstep(233.35, 234.05, t) * (1 - smoothstep(235.15, 235.75, t));
    if (thanks > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.66, 0, W * 0.5, H * 0.66, W * 0.54);
      g.addColorStop(0, `rgba(0, 18, 34, ${(0.48 * thanks).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(0, 18, 34, ${(0.26 * thanks).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 18, 34, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // サムネイルのパラパラめくり → クリーンなロゴエンブレム
  drawThumbnailSequence(ctx, t, W, H) {
    this.drawThumbFlip(ctx, t, W, H);
    this.drawFinaleOverlay(ctx, t, W, H);
  }

  // ブリッジ終盤〜ラスサビ頭: サムネイルがパラパラとめくられる
  drawThumbFlip(ctx, t, W, H) {
    const seq = this.thumbSequence;
    if (!seq) return;
    if (t < seq.start - 0.02 || t > seq.end + 0.05) return;
    const atlas = this.thumbAtlas;
    if (!atlas || !atlas.image || !atlas.image.complete || !atlas.image.naturalWidth) return;
    const meta = atlas.meta || atlas;
    if (!meta || !meta.count) return;
    const cols = seq.cols || 10;
    const rows = seq.rows || 7;
    const count = meta.count;
    const tileW = meta.tileW;
    const tileH = meta.tileH;
    const atlasCols = meta.cols;
    const cellW = W / cols;
    const cellH = H / rows;
    const cardW = cellW * 1.12;
    const cardH = cardW * 9 / 16;
    const appear = smoothstep(seq.start, seq.start + 0.85, t);
    const resolveK = smoothstep(seq.resolveStart, seq.resolveEnd, t);
    const baseAlpha = appear * (1 - smoothstep(seq.resolveStart + 0.25, seq.resolveEnd + 0.2, t));
    if (baseAlpha <= 0.002) return;

    ctx.save();
    const veil = 0.20 * appear * (1 - resolveK * 0.6);
    if (veil > 0.002) {
      ctx.fillStyle = `rgba(0, 8, 18, ${veil.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const h1 = hash(i * 7.13 + 2.7);
        const h2 = hash(i * 3.71 + 9.1);
        const h3 = hash(i * 5.37 + 4.2);
        const cardStart = seq.start + h1 * 0.95;
        const act = smoothstep(cardStart, cardStart + 0.32, t);
        const alpha = baseAlpha * act * (1 - resolveK * 0.35);
        if (alpha <= 0.002) continue;
        const stagger = (r % 2 === 0) ? 0 : cellW * 0.5;
        const x = (c + 0.5) * cellW + stagger - cellW * 0.25;
        let y = (r + 0.5) * cellH;
        y += (1 - act) * (h2 - 0.5) * 90;
        const scale = (0.94 + 0.06 * act) * (1 - 0.22 * resolveK);
        const speed = 3.0 + h3 * 2.2; // 1秒あたりのめくり速度
        const phase = (t - seq.start) * speed + h1 * 3.1 + r * 0.37 + c * 0.23;
        const sx = Math.max(0.035, Math.abs(Math.cos(phase * Math.PI)));
        const flipIndex = Math.max(0, Math.floor(phase * 2));
        const tile = ((i * 137 + flipIndex * 53) % count + count) % count;
        const sc = tile % atlasCols;
        const sr = Math.floor(tile / atlasCols);
        const srcX = sc * tileW;
        const srcY = sr * tileH;
        const w = cardW * scale * sx;
        const h = cardH * scale;
        const rot = (h2 - 0.5) * 0.10 + Math.sin(t * 0.9 + i) * 0.015 + (1 - sx) * 0.03 * (h3 - 0.5);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.rotate(rot);
        // 影
        ctx.fillStyle = 'rgba(0, 6, 16, 0.32)';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 6, w, h);
        // サムネイル
        ctx.drawImage(atlas.image, srcX, srcY, tileW, tileH, -w / 2, -h / 2, w, h);
        // 真横を向いた瞬間のハイライト
        if (sx < 0.35) {
          ctx.fillStyle = `rgba(255, 248, 228, ${(0.22 * (1 - sx / 0.35)).toFixed(3)})`;
          ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        // 縁取り
        ctx.strokeStyle = 'rgba(255, 247, 228, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(4, 26, 44, 0.65)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-w / 2 - 1.5, -h / 2 - 1.5, w + 3, h + 3);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  ensureEmblemBuffers() {
    const img = this.emblemImage;
    if (!img || !img.complete || img.naturalWidth <= 0 || this._emblemGlow) return;
    const gw = 640;
    const gh = Math.max(1, Math.round(gw * img.naturalHeight / img.naturalWidth));
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = gw;
    glowCanvas.height = gh;
    const g = glowCanvas.getContext('2d');
    try { g.filter = 'blur(10px)'; } catch {}
    g.globalAlpha = 0.92;
    g.drawImage(img, 0, 0, gw, gh);
    try { g.filter = 'none'; } catch {}
    this._emblemGlow = glowCanvas;

    const shineCanvas = document.createElement('canvas');
    shineCanvas.width = gw;
    shineCanvas.height = gh;
    this._emblemShine = shineCanvas;
    this._emblemShineCtx = shineCanvas.getContext('2d');
    this._emblemBufW = gw;
    this._emblemBufH = gh;
  }

  // ラスサビ〜最終アウトロ: 月の浮かぶ海のクリーンなロゴエンブレム
  drawFinaleOverlay(ctx, t, W, H) {
    const fo = this.finaleOverlay;
    if (!fo) return;
    const img = this.emblemImage;
    if (!img || !img.complete || img.naturalWidth <= 0) return;
    if (t < fo.appear - 0.02 || t > fo.end + 0.15) return;

    let cx, cy, width, alpha;
    if (t < fo.finalStart) {
      // ラスサビ中: 左側の歌詞と並べて右側にエンブレムを表示
      const k = smoothstep(fo.appear, fo.chorusStart, t);
      const pop = 1 - easeOutCubic(clamp01((t - fo.appear) / 0.9));
      cx = W * 0.765 + Math.sin(t * 0.4) * 4;
      cy = H * 0.40 + Math.sin(t * 0.55) * 5;
      width = W * 0.47 * (0.86 + 0.14 * k) * (1 - 0.04 * pop) * (1 + 0.004 * Math.sin(t * 2.2));
      alpha = k;
    } else if (t < fo.finalEnd) {
      // 最終行「月の浮かぶ海へ」に向けて中央上部へ移動
      const k = easeInOut((t - fo.finalStart) / Math.max(0.01, fo.finalEnd - fo.finalStart));
      cx = W * (0.765 - 0.265 * k);
      cy = H * (0.40 - 0.115 * k);
      width = W * (0.47 + 0.01 * k);
      alpha = 1;
    } else {
      cx = W * 0.5;
      cy = H * 0.285;
      width = W * 0.48;
      alpha = 1;
    }
    const h = width * (img.naturalHeight / img.naturalWidth);
    const a = clamp01(alpha);
    if (a <= 0.002) return;
    this.ensureEmblemBuffers();

    ctx.save();
    // 背後: 淡い深紺の落とし＋暖色の光輪で、明るい空でも文字が読めるようにする
    const shade = ctx.createRadialGradient(cx, cy, width * 0.06, cx, cy, width * 0.58);
    shade.addColorStop(0, `rgba(4, 20, 52, ${(0.24 * a).toFixed(3)})`);
    shade.addColorStop(0.62, `rgba(4, 20, 52, ${(0.10 * a).toFixed(3)})`);
    shade.addColorStop(1, 'rgba(4, 20, 52, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx - width * 0.62, cy - width * 0.62, width * 1.24, width * 1.24);

    const glow = ctx.createRadialGradient(cx, cy, width * 0.08, cx, cy, width * 0.62);
    glow.addColorStop(0, `rgba(255, 244, 210, ${(0.26 * a).toFixed(3)})`);
    glow.addColorStop(0.5, `rgba(170, 222, 255, ${(0.10 * a).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(170, 222, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - width * 0.64, cy - width * 0.64, width * 1.28, width * 1.28);

    // 水面に広がる淡い波紋
    const rippleT = ((t * 0.34) % 1);
    for (let i = 0; i < 2; i++) {
      const k = (rippleT + i * 0.5) % 1;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.25 * a;
      ctx.strokeStyle = 'rgba(235, 250, 255, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.44, width * (0.20 + 0.30 * k), h * (0.12 + 0.16 * k), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // エンブレム本体（ゆっくり浮遊＋光沢スイープ）
    ctx.translate(cx, cy + Math.sin(t * 0.8) * 3);
    ctx.rotate(Math.sin(t * 0.55) * 0.006);

    if (this._emblemGlow) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp01(a * (0.34 + 0.08 * Math.sin(t * 2.1)));
      ctx.drawImage(this._emblemGlow, -width * 0.53, -h * 0.53, width * 1.06, h * 1.06);
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(img, -width / 2, -h / 2, width, h);
    ctx.restore();

    if (this._emblemShine && this._emblemShineCtx) {
      const sc = this._emblemShineCtx;
      const sw = this._emblemBufW;
      const sh = this._emblemBufH;
      sc.globalCompositeOperation = 'source-over';
      sc.globalAlpha = 1;
      sc.clearRect(0, 0, sw, sh);
      sc.drawImage(img, 0, 0, sw, sh);
      const sweep = ((t * 0.36) % 1.7) - 0.35;
      const sx = sweep * sw;
      const grad = sc.createLinearGradient(sx - 80, 0, sx + 80, sh * 0.3);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.44, 'rgba(255,252,236,0)');
      grad.addColorStop(0.5, 'rgba(255,252,236,0.9)');
      grad.addColorStop(0.56, 'rgba(255,252,236,0)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      sc.globalCompositeOperation = 'source-in';
      sc.fillStyle = grad;
      sc.fillRect(0, 0, sw, sh);
      sc.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp01(a * 0.55);
      ctx.drawImage(this._emblemShine, -width / 2, -h / 2, width, h);
      ctx.restore();
    }

    // 周囲の小さな瞬き
    for (let i = 0; i < 12; i++) {
      const h1 = hash(i * 17.3 + 3.1);
      const h2 = hash(i * 9.7 + 8.4);
      const tw = Math.pow(0.5 + 0.5 * Math.sin(t * (1.4 + h1 * 1.1) + i * 2.13), 7);
      if (tw < 0.02) continue;
      const px = (h1 - 0.5) * width * 0.94;
      const py = (h2 - 0.5) * h * 0.72;
      const r = 2.2 + h2 * 2.4;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp01(a * tw * 0.85);
      ctx.fillStyle = 'rgba(255, 250, 226, 0.95)';
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.28, py - r * 0.28);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px + r * 0.28, py + r * 0.28);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r * 0.28, py + r * 0.28);
      ctx.lineTo(px - r, py);
      ctx.lineTo(px - r * 0.28, py - r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  pulseProgress(cue, local, dur, fallbackFrac = 0.8) {
    if (cue.pulses && cue.pulses.length) {
      let fired = 0;
      for (const p of cue.pulses) if (p <= local + 0.02) fired++;
      return clamp01(fired / cue.pulses.length);
    }
    return clamp01(local / Math.max(0.4, dur * fallbackFrac));
  }

  pulseAt(cue, local) {
    if (!cue.pulses || !cue.pulses.length) return 0;
    let p = 0;
    for (const n of cue.pulses) {
      const dt = local - n;
      if (dt >= -0.01 && dt < 1.0) p += Math.exp(-Math.max(0, dt) * 5.5);
    }
    return Math.min(1.6, p);
  }

  drawCue(ctx, cue, t, W, H) {
    const dur = Math.max(0.01, cue.end - cue.start);
    const local = t - cue.start;
    const p = clamp01(local / dur);
    const fadeInDur = Math.min(0.7, dur * 0.25);
    const fadeOutDur = Math.min(0.55, dur * 0.2);
    const fadeIn = smoothstep(0, fadeInDur, local);
    const fadeOut = 1 - smoothstep(dur - fadeOutDur, dur, local);
    const opacity = fadeIn * fadeOut;
    if (opacity <= 0.001) return;

    const cx = (cue.x ?? 0.5) * W;
    const cy = (cue.y ?? 0.5) * H;
    const pulse = this.pulseAt(cue, local);
    const style = cue.style || 'center';
    const lines = String(cue.text).split('\n');

    // 2番〜ラスサビ用の配色。未指定（1番）は従来の夜の青白い配色のまま。
    const pal = cue.palette || 'night';
    const warm = pal === 'gold' || pal === 'radiant';
    const day = pal === 'bright';
    const dusk = pal === 'dusk';
    const glowShadow = warm ? 'rgba(255,214,140,0.95)'
      : dusk ? 'rgba(255,188,150,0.9)'
      : day ? 'rgba(0,40,68,0.85)'
      : 'rgba(110,205,255,0.8)';
    const glowShadowSoft = warm ? 'rgba(255,214,140,0.9)'
      : dusk ? 'rgba(255,188,150,0.85)'
      : day ? 'rgba(0,40,68,0.8)'
      : 'rgba(100,200,255,0.95)';
    const baseText = warm ? 'rgba(255,246,224,0.9)'
      : day ? 'rgba(244,252,255,0.96)'
      : dusk ? 'rgba(255,240,230,0.92)'
      : 'rgba(190,228,250,0.78)';
    const hiText = warm ? '#fffaf0' : '#ffffff';
    const reflectTint = warm ? 'rgba(255,224,170,1)'
      : dusk ? 'rgba(255,206,176,1)'
      : day ? 'rgba(210,240,255,1)'
      : 'rgba(160,215,255,1)';
    const strongBacking = day || dusk;

    ctx.save();

    if (style === 'title') {
      const size = 142;
      const weight = 400;
      const family = '"Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif';
      ctx.font = `${weight} ${size}px ${family}`;
      const ls = size * 0.19;
      const layouts = lines.map((l) => charLayout(ctx, l, ls));
      const lineH = size * 1.22;
      const scale = 1.055 - 0.055 * easeOutCubic(p) + 0.012 * pulse;
      const blur = (1 - fadeIn) * 16;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
      const grad = ctx.createLinearGradient(0, -size * 0.8, 0, size * 0.8);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, '#e9f7ff');
      grad.addColorStop(1, '#9fd9ff');
      const totalH = layouts.length * lineH;
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        const n = layout.chars.length;
        const alphaAt = (i) => opacity * smoothstep(0, 0.55, local - 0.04 - i * 0.055 - li * 0.08);
        const offAt = (i) => (1 - alphaAt(i)) * 14;
        ctx.save();
        ctx.shadowColor = 'rgba(120,205,255,0.9)';
        ctx.shadowBlur = 30 + 16 * pulse;
        ctx.fillStyle = grad;
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt,
          highlightCount: Infinity,
          baseColor: grad,
          highlightColor: grad,
          offsetYAt: offAt,
          backing: true,
          backingBlur: 16,
          backingAlpha: 0.8,
        });
        ctx.restore();
      });
    } else if (style === 'title-sub') {
      const size = 42;
      const ls = size * 0.48;
      ctx.font = `600 ${size}px "Shippori Mincho", serif`;
      const layout = charLayout(ctx, cue.text, ls);
      const alpha = opacity * smoothstep(0, 0.7, local - 0.35);
      const y = cy + 2 * Math.sin(t * 0.7) * 0.8;
      // 水面の照り返しの上でも読めるよう、淡いガラス調の帯を敷く
      const pillW = layout.total + 92;
      const pillH = 68;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = 'rgba(0, 10, 26, 0.55)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = 'rgba(2, 12, 28, 0.46)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(cx - pillW / 2, y - pillH / 2, pillW, pillH, pillH / 2);
      else ctx.rect(cx - pillW / 2, y - pillH / 2, pillW, pillH);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = 'rgba(176, 224, 255, 0.36)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      ctx.shadowColor = 'rgba(110,200,255,0.95)';
      ctx.shadowBlur = 16;
      drawChars(ctx, layout, cx, y, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: 'rgba(255,255,255,1)',
        highlightColor: 'rgba(255,255,255,1)',
        backing: true,
        backingBlur: 8,
        backingAlpha: 0.7,
      });
    } else if (style === 'reflect') {
      const size = 58;
      const ls = size * 0.14;
      const lineH = size * 1.5;
      ctx.font = `400 ${size}px "Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif`;
      const layouts = lines.map((l) => charLayout(ctx, l, ls));
      const totalH = layouts.length * lineH;
      const baseY = cy + (1 - easeOutCubic(p)) * 14 + Math.sin(t * 0.55 + cue.start) * 2.2;
      const scale = 0.985 + 0.025 * easeOutCubic(p);
      const blur = (1 - fadeIn) * 8;

      const drawBlock = (mode) => {
        ctx.save();
        ctx.translate(cx, baseY);
        ctx.scale(scale, mode === 'reflect' ? -0.62 * scale : scale);
        if (mode === 'reflect') {
          ctx.translate(0, -(totalH * 0.5 + 34) / 0.62);
          ctx.filter = 'blur(3.2px)';
          ctx.globalAlpha = 0.30 * opacity;
          ctx.shadowBlur = 0;
          ctx.fillStyle = reflectTint;
        } else {
          ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
          ctx.shadowColor = glowShadow;
          ctx.shadowBlur = 16 + 10 * pulse;
        }
        layouts.forEach((layout, li) => {
          const y = -totalH / 2 + lineH * (li + 0.5);
          if (mode === 'reflect') {
            drawChars(ctx, layout, 0, y, {
              letterSpacingPx: ls,
              alphaAt: () => 1,
              alphaScale: 0.30 * opacity,
              baseColor: reflectTint,
              highlightColor: reflectTint,
            });
          } else {
            const alphaAt = (i) => opacity * smoothstep(0, 0.45, local - i * 0.018 - li * 0.1);
            const offAt = (i) => (1 - smoothstep(0, 0.45, local - i * 0.018)) * 8;
            ctx.save();
            ctx.shadowColor = glowShadow;
            ctx.shadowBlur = 16 + 12 * pulse;
            drawChars(ctx, layout, 0, y, {
              letterSpacingPx: ls,
              alphaAt,
              baseColor: baseText,
              highlightColor: hiText,
              highlightCount: Math.floor(layout.chars.length * this.pulseProgress(cue, local, dur, 0.7)),
              offsetYAt: offAt,
              backing: true,
              backingBlur: strongBacking ? 15 : 11,
              backingAlpha: strongBacking ? 0.98 : 0.9,
            });
            ctx.restore();
          }
        });
        ctx.restore();
      };
      drawBlock('reflect');
      drawBlock('main');
    } else if (style === 'rise') {
      const size = 58;
      const ls = size * 0.14;
      const lineH = size * 1.5;
      ctx.font = `400 ${size}px "Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif`;
      const layouts = lines.map((l) => charLayout(ctx, l, ls));
      const totalH = layouts.length * lineH;
      const drift = 40 * (1 - easeOutCubic(p)) - 26 * p;
      const blur = (1 - fadeIn) * 7 + smoothstep(dur - fadeOutDur, dur, local) * 5;
      const scale = 0.985 + 0.03 * easeOutCubic(p);
      ctx.translate(cx, cy + drift);
      ctx.scale(scale, scale);
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
      ctx.shadowColor = glowShadow;
      ctx.shadowBlur = 18 + 12 * pulse;
      const progress = this.pulseProgress(cue, local, dur, 0.75);
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        const n = layout.chars.length;
        const alphaAt = (i) => opacity * smoothstep(0, 0.5, local - i * 0.02 - li * 0.12);
        const offAt = (i) => (1 - smoothstep(0, 0.5, local - i * 0.02)) * 10;
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt,
          highlightCount: Math.round(n * progress),
          baseColor: baseText,
          highlightColor: hiText,
          offsetYAt: offAt,
          backing: true,
          backingBlur: strongBacking ? 15 : 11,
          backingAlpha: strongBacking ? 0.98 : 0.9,
        });
      });
    } else if (style === 'center') {
      const size = 66;
      const weight = 600;
      const ls = size * 0.16;
      const lineH = size * 1.55;
      ctx.font = `${weight} ${size}px "Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif`;
      const layouts = lines.map((l) => charLayout(ctx, l, ls));
      const totalH = layouts.length * lineH;
      const scale = 0.965 + 0.055 * easeOutCubic(p) + 0.022 * pulse;
      const blur = (1 - fadeIn) * 5;
      ctx.translate(cx, cy + Math.sin(t * 0.6) * 2);
      ctx.scale(scale, scale);
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
      ctx.shadowColor = glowShadowSoft;
      ctx.shadowBlur = 22 + 16 * pulse;
      const progress = this.pulseProgress(cue, local, dur, 0.8);
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        const n = layout.chars.length;
        const alphaAt = (i) => opacity * smoothstep(0, 0.45, local - i * 0.016 - li * 0.12);
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt,
          highlightCount: Math.round(n * progress),
          baseColor: baseText,
          highlightColor: hiText,
          backing: true,
          backingBlur: strongBacking ? 16 : 12,
          backingAlpha: strongBacking ? 0.98 : 0.92,
        });
      });
    } else if (style === 'glow' || style === 'final') {
      const isFinal = style === 'final';
      const size = isFinal ? 88 : 72;
      const weight = 600;
      const ls = size * (isFinal ? 0.17 : 0.12);
      const lineH = size * 1.48;
      ctx.font = `${weight} ${size}px "Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif`;
      const layouts = lines.map((l) => charLayout(ctx, l, ls));
      const totalH = layouts.length * lineH;
      const scale = (isFinal ? 0.94 + 0.075 * easeOutCubic(p) : 0.96 + 0.05 * easeOutCubic(p)) + 0.03 * pulse;
      const blur = (1 - fadeIn) * 6 + (isFinal ? smoothstep(dur - 0.7, dur, local) * 6 : 0);
      ctx.translate(cx, cy + Math.sin(t * 0.8 + cue.start) * 1.5);
      ctx.scale(scale, scale);
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';

      const progress = this.pulseProgress(cue, local, dur, 0.8);
      const goldStyle = isFinal || warm;
      const haloShadow = goldStyle ? 'rgba(255,225,160,0.95)'
        : dusk ? 'rgba(255,188,150,0.9)'
        : 'rgba(110,210,255,0.95)';
      const haloFill = goldStyle ? 'rgba(255,236,190,0.9)'
        : dusk ? 'rgba(255,216,190,0.88)'
        : 'rgba(150,225,255,0.9)';
      const coreShadow = goldStyle ? 'rgba(255,220,150,0.9)'
        : dusk ? 'rgba(255,190,150,0.9)'
        : 'rgba(100,200,255,0.95)';
      const coreBase = goldStyle ? 'rgba(255,242,210,0.9)'
        : dusk ? 'rgba(255,238,224,0.9)'
        : 'rgba(206,235,252,0.88)';
      const coreHi = goldStyle ? '#fff8e6' : '#ffffff';
      // 全体のグロー（後ろに淡く広がる光）
      ctx.save();
      ctx.shadowColor = haloShadow;
      ctx.shadowBlur = 60 + 30 * pulse;
      ctx.fillStyle = haloFill;
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt: () => 1,
          alphaScale: 0.26 * opacity * (0.7 + 0.3 * pulse),
          baseColor: haloFill,
          highlightColor: haloFill,
        });
      });
      ctx.restore();

      const totalChars = layouts.reduce((a, l) => a + l.chars.length, 0);
      let remaining = Math.round(totalChars * progress);
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        const n = layout.chars.length;
        const hi = Math.min(n, Math.max(0, remaining));
        remaining -= hi;
        const alphaAt = (i) => opacity * smoothstep(0, 0.4, local - i * 0.014 - li * 0.1);
        const offAt = (i) => (1 - smoothstep(0, 0.4, local - i * 0.014 - li * 0.1)) * 9;
        // 未ハイライト
        ctx.save();
        ctx.shadowColor = coreShadow;
        ctx.shadowBlur = 22 + 18 * pulse;
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt,
          highlightCount: hi,
          baseColor: coreBase,
          highlightColor: coreHi,
          offsetYAt: offAt,
          backing: true,
          backingBlur: goldStyle ? 15 : 14,
          backingAlpha: 0.98,
        });
        ctx.restore();
      });
    } else if (style === 'final-echo') {
      const size = 72;
      const ls = size * 0.34;
      const family = '"Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif';
      ctx.font = `600 ${size}px ${family}`;
      const layout = charLayout(ctx, cue.text, ls);
      const alpha = opacity * (0.94 - 0.30 * p);
      const scale = 0.94 + 0.10 * easeOutCubic(p) + 0.025 * pulse;
      const blur = (1 - fadeIn) * 9;
      ctx.translate(cx, cy + Math.sin(t * 0.8) * 1.4);
      ctx.scale(scale, scale);
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
      ctx.shadowColor = 'rgba(255,214,140,0.95)';
      ctx.shadowBlur = 36 + 18 * pulse;
      drawChars(ctx, layout, 0, 0, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: 'rgba(255,246,222,0.95)',
        highlightColor: '#fffaf0',
        backing: true,
        backingBlur: 15,
        backingAlpha: 0.95,
      });
    } else if (style === 'outro-title') {
      const size = 46;
      const ls = size * 0.34;
      ctx.font = `400 ${size}px "Shippori Mincho", serif`;
      const layout = charLayout(ctx, cue.text, ls);
      const alpha = opacity * smoothstep(0, 0.7, local) * 0.88;
      ctx.shadowColor = warm ? 'rgba(255,205,130,0.8)' : 'rgba(130,205,255,0.75)';
      ctx.shadowBlur = 14;
      drawChars(ctx, layout, cx, cy, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: warm ? 'rgba(255,246,224,1)' : 'rgba(235,248,255,1)',
        highlightColor: warm ? 'rgba(255,246,224,1)' : 'rgba(235,248,255,1)',
        backing: true,
        backingBlur: 12,
        backingAlpha: 0.9,
      });
    } else if (style === 'credit') {
      const size = cue.sub ? 28 : 31;
      const ls = size * 0.13;
      ctx.font = `400 ${size}px "Shippori Mincho", "Noto Serif JP", "Yu Mincho", serif`;
      const layout = charLayout(ctx, cue.text, ls);
      const y = cy + (1 - easeOutCubic(p)) * 8;
      const alpha = opacity * (cue.sub ? 0.85 : 0.95);
      ctx.shadowColor = warm ? 'rgba(255,205,130,0.55)' : 'rgba(90, 170, 240, 0.55)';
      ctx.shadowBlur = 8;
      drawChars(ctx, layout, cx, y, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: warm ? 'rgba(255,246,228,1)' : 'rgba(236,247,255,1)',
        highlightColor: warm ? 'rgba(255,246,228,1)' : 'rgba(236,247,255,1)',
        backing: true,
        backingBlur: cue.sub ? 12 : 14,
        backingAlpha: 0.95,
      });
    } else if (style === 'cursive') {
      const size = 128;
      const scale = 0.93 + 0.07 * easeOutCubic(p) + 0.012 * pulse;
      const blur = (1 - fadeIn) * 10;
      ctx.translate(cx, cy + Math.sin(t * 0.5) * 2);
      ctx.scale(scale, scale);
      ctx.font = `400 ${size}px "Great Vibes", "Brush Script MT", cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
      const grad = ctx.createLinearGradient(0, -size * 0.7, 0, size * 0.7);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, warm ? '#fff2d8' : '#e9f8ff');
      grad.addColorStop(1, warm ? '#ffd08a' : '#a8dcff');
      // 暗い縁取り（月明かりの上でも輪郭を保つ）
      ctx.save();
      ctx.shadowColor = 'rgba(0, 8, 20, 0.95)';
      ctx.shadowBlur = 18 + 6 * pulse;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = `rgba(0, 8, 20, ${(0.72 * opacity).toFixed(3)})`;
      ctx.strokeText(cue.text, 0, 0);
      ctx.restore();
      // グロー
      ctx.save();
      ctx.shadowColor = warm ? 'rgba(255,205,130,0.95)' : 'rgba(120,210,255,0.95)';
      ctx.shadowBlur = 30 + 12 * pulse;
      ctx.globalAlpha = opacity * 0.85;
      ctx.fillStyle = grad;
      ctx.fillText(cue.text, 0, 0);
      ctx.restore();
      // 芯
      ctx.save();
      ctx.shadowColor = 'rgba(255,255,255,0.75)';
      ctx.shadowBlur = 8;
      ctx.globalAlpha = opacity;
      ctx.fillStyle = grad;
      ctx.fillText(cue.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  drawGbCaption(ctx, t, W, H) {
    const gb = this.gbOverlay;
    if (!gb) return;
    const a = smoothstep(0, 0.8, t - gb.start) * (1 - smoothstep(gb.end - 1.2, gb.end, t));
    if (a <= 0.003) return;
    const size = 21;
    ctx.save();
    ctx.font = `400 ${size}px "Shippori Mincho", "Noto Serif JP", serif`;
    try { ctx.letterSpacing = `${size * 0.08}px`; } catch {}
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = a * 0.62;
    ctx.shadowColor = 'rgba(0, 12, 28, 0.95)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = 'rgba(226, 244, 255, 1)';
    ctx.fillText('公式ダンス映像：ゆらぎゆら「月の浮かぶ海」GB', W - 52, H - 44);
    ctx.restore();
  }

  drawBubbles(ctx, t, alpha, seed = 0, count = 34) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const rx = hash(i * 3.1 + seed);
      const speed = 0.32 + hash(i * 5.7 + seed) * 0.55;
      const life = 1.35 + hash(i * 7.3 + seed) * 0.9;
      const phase = (t * speed + hash(i * 9.1 + seed)) % life;
      const k = phase / life;
      const x = rx * DESIGN_W + Math.sin(t * 1.7 + i * 2.3) * 28;
      const y = DESIGN_H * 1.08 - k * DESIGN_H * 1.16;
      const r = 4 + hash(i * 11.3 + seed) * 16 + k * 8;
      const a = alpha * (0.18 + 0.55 * Math.sin(Math.PI * k));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(205,242,255,${(a * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = `rgba(150,220,255,${(a * 0.16).toFixed(3)})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${(a * 0.65).toFixed(3)})`;
      ctx.fill();
    }
    ctx.restore();
  }

  drawTransitions(ctx, t, W, H, duration) {
    const fadeIn = 1 - smoothstep(0, 1.6, t);
    const fadeOut = smoothstep(Math.max(this.duration - 1.9, this.duration - 2.2), duration, t);
    const veil = Math.max(fadeIn, fadeOut);
    if (veil > 0.001) {
      ctx.fillStyle = `rgba(0,0,0,${veil.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 水面→深海（30.42s）
    const dive = bump(t, this.transitions.dive, 1.0);
    if (dive > 0.002) {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.48, 0, W * 0.5, H * 0.48, W * 0.72);
      grad.addColorStop(0, `rgba(18,72,110,${(dive * 0.72).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(4,22,42,${(dive * 0.94).toFixed(3)})`);
      grad.addColorStop(1, `rgba(0,4,10,${(dive * 0.99).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      this.drawBubbles(ctx, t, dive * 0.9, 11.0, 30);
      // 水面が割れるようなリング
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const ring = (1 - dive) * 1.0;
      for (let i = 0; i < 3; i++) {
        const rr = 120 + ring * 780 + i * 90;
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.48, rr, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(150,225,255,${(dive * (0.35 - i * 0.08)).toFixed(3)})`;
        ctx.lineWidth = 3 - i * 0.6;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 深海→サビの水面（66.46s）
    const rise = bump(t, this.transitions.rise, 1.35);
    if (rise > 0.002) {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.44, 0, W * 0.5, H * 0.44, W * 0.7);
      grad.addColorStop(0, `rgba(255,255,255,${(rise * 0.96).toFixed(3)})`);
      grad.addColorStop(0.25, `rgba(196,240,255,${(rise * 0.78).toFixed(3)})`);
      grad.addColorStop(0.6, `rgba(70,165,235,${(rise * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(4,20,48,0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(230,250,255,${(rise * 0.30).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      this.drawBubbles(ctx, t, rise * 0.95, 29.0, 40);
    }

    // サビ→アウトロ（95.0s）の静かなディップ
    const outroDip = bump(t, this.transitions.outro, 0.9);
    if (outroDip > 0.002) {
      ctx.fillStyle = `rgba(0,5,12,${(outroDip * 0.42).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 1番アウトロ→2番の夜明け（明るい新シーンへの切り替えを朝焼けの光で包む）
    // 1番アウトロ（暗転）の最後だけ朝焼けの光が差し込み、明るい新シーンへつなぐ
    const bs = this.transitions.brightStart;
    if (bs) {
      const rise = smoothstep(bs - 0.22, bs + 0.05, t);
      const fall = 1 - smoothstep(bs + 0.32, bs + 1.0, t);
      const brightStart = rise * fall;
      if (brightStart > 0.002) {
        const g = ctx.createRadialGradient(W * 0.5, H * 0.56, 0, W * 0.5, H * 0.56, W * 0.64);
        g.addColorStop(0, `rgba(255,238,202,${(brightStart * 0.66).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(255,206,150,${(brightStart * 0.26).toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,190,130,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    }

    // 2番〜ラスサビの控えめな光のブルーム
    const blooms = [
      ['toVerse2', 0.85, 255, 224, 178, 0.34],
      ['toChorus2', 0.95, 255, 222, 150, 0.46],
      ['toBridge', 1.0, 255, 170, 128, 0.40],
      ['toLastChorus', 1.15, 255, 242, 206, 0.60],
      ['toFinalOutro', 1.1, 255, 214, 150, 0.42],
    ];
    for (const [key, half, r, g, b, strength] of blooms) {
      const at = this.transitions[key];
      if (!at) continue;
      const v = bump(t, at, half);
      if (v <= 0.002) continue;
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.56, 0, W * 0.5, H * 0.56, W * 0.74);
      grad.addColorStop(0, `rgba(${r},${g},${b},${(v * strength).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${r},${g},${b},${(v * strength * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
  }
}

// オーバーレイキャンバスをシーンに合成するShaderPass
export const OverlayShader = {
  uniforms: {
    tDiffuse: { value: null },
    tOverlay: { value: null },
    uOpacity: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform sampler2D tOverlay;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec4 ov = texture2D(tOverlay, vUv);
      float a = clamp(ov.a * uOpacity, 0.0, 1.0);
      // 2Dキャンバスは乗算済みアルファでアップロードされる場合があるため、
      // 加算寄りの合成でグローを活かしつつ白飛びを抑える。
      vec3 rgb = base.rgb * (1.0 - a) + ov.rgb;
      gl_FragColor = vec4(rgb, base.a);
    }
  `,
};
