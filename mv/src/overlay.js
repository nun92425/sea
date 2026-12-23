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
  constructor({ cues, duration, transitions, gbOverlay }) {
    this.cues = cues;
    this.duration = duration;
    this.transitions = transitions;
    this.gbOverlay = gbOverlay;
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
    for (const cue of this.cues) {
      if (t < cue.start || t > cue.end) continue;
      this.drawCue(ctx, cue, t, W, H);
    }

    this.drawGbCaption(ctx, t, W, H);
    this.drawTransitions(ctx, t, W, H, duration);
    this.texture.needsUpdate = true;
  }

  drawBackdrop(ctx, t, W, H) {
    // サビ〜最終行（c1–c7）: 月の照り返し・クジラ・GBの上でも歌詞が読めるよう、歌詞側だけ淡く落とす
    const chorus = smoothstep(66.0, 66.8, t) * (1 - smoothstep(95.2, 95.9, t));
    if (chorus > 0.01) {
      const g = ctx.createRadialGradient(W * 0.30, H * 0.47, 0, W * 0.30, H * 0.47, W * 0.40);
      g.addColorStop(0, `rgba(0, 9, 24, ${(0.50 * chorus).toFixed(3)})`);
      g.addColorStop(0.52, `rgba(0, 9, 24, ${(0.30 * chorus).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 9, 24, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // アウトロのクレジット帯と英語メッセージの背後を淡く落として可読性を確保
    const outro = smoothstep(97.4, 98.2, t) * (1 - smoothstep(101.7, 102.5, t));
    if (outro > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.46, W * 0.48);
      g.addColorStop(0, `rgba(0, 8, 20, ${(0.56 * outro).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(0, 8, 20, ${(0.38 * outro).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 8, 20, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    const thanks = smoothstep(101.95, 102.75, t) * (1 - smoothstep(105.2, 105.9, t));
    if (thanks > 0.01) {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, W * 0.52);
      g.addColorStop(0, `rgba(0, 8, 20, ${(0.46 * thanks).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(0, 8, 20, ${(0.24 * thanks).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0, 8, 20, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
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
          ctx.fillStyle = 'rgba(160,215,255,1)';
        } else {
          ctx.filter = blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : 'none';
          ctx.shadowColor = 'rgba(110,195,255,0.75)';
          ctx.shadowBlur = 16 + 10 * pulse;
        }
        layouts.forEach((layout, li) => {
          const y = -totalH / 2 + lineH * (li + 0.5);
          if (mode === 'reflect') {
            drawChars(ctx, layout, 0, y, {
              letterSpacingPx: ls,
              alphaAt: () => 1,
              alphaScale: 0.30 * opacity,
              baseColor: 'rgba(160,215,255,1)',
              highlightColor: 'rgba(160,215,255,1)',
            });
          } else {
            const alphaAt = (i) => opacity * smoothstep(0, 0.45, local - i * 0.018 - li * 0.1);
            const offAt = (i) => (1 - smoothstep(0, 0.45, local - i * 0.018)) * 8;
            ctx.save();
            ctx.shadowColor = 'rgba(110,195,255,0.8)';
            ctx.shadowBlur = 16 + 12 * pulse;
            drawChars(ctx, layout, 0, y, {
              letterSpacingPx: ls,
              alphaAt,
              baseColor: 'rgba(184,222,248,0.78)',
              highlightColor: 'rgba(255,255,255,1)',
              highlightCount: Math.floor(layout.chars.length * this.pulseProgress(cue, local, dur, 0.7)),
              offsetYAt: offAt,
              backing: true,
              backingBlur: 11,
              backingAlpha: 0.9,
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
      ctx.shadowColor = 'rgba(100,210,255,0.8)';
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
          baseColor: 'rgba(182,220,246,0.78)',
          highlightColor: 'rgba(255,255,255,1)',
          offsetYAt: offAt,
          backing: true,
          backingBlur: 11,
          backingAlpha: 0.9,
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
      ctx.shadowColor = 'rgba(125,220,255,0.95)';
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
          baseColor: 'rgba(190,228,250,0.78)',
          highlightColor: '#ffffff',
          backing: true,
          backingBlur: 12,
          backingAlpha: 0.92,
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
      // 全体のグロー（後ろに淡く広がる光）
      ctx.save();
      ctx.shadowColor = isFinal ? 'rgba(255,225,160,0.95)' : 'rgba(110,210,255,0.95)';
      ctx.shadowBlur = 60 + 30 * pulse;
      ctx.fillStyle = isFinal ? 'rgba(255,236,190,0.9)' : 'rgba(150,225,255,0.9)';
      layouts.forEach((layout, li) => {
        const y = -totalH / 2 + lineH * (li + 0.5);
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt: () => 1,
          alphaScale: 0.26 * opacity * (0.7 + 0.3 * pulse),
          baseColor: isFinal ? 'rgba(255,236,190,0.9)' : 'rgba(150,225,255,0.9)',
          highlightColor: isFinal ? 'rgba(255,236,190,0.9)' : 'rgba(150,225,255,0.9)',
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
        ctx.shadowColor = isFinal ? 'rgba(255,220,150,0.9)' : 'rgba(100,200,255,0.95)';
        ctx.shadowBlur = 22 + 18 * pulse;
        drawChars(ctx, layout, 0, y, {
          letterSpacingPx: ls,
          alphaAt,
          highlightCount: hi,
          baseColor: isFinal ? 'rgba(255,242,210,0.88)' : 'rgba(206,235,252,0.88)',
          highlightColor: isFinal ? '#fff8e6' : '#ffffff',
          offsetYAt: offAt,
          backing: true,
          backingBlur: isFinal ? 15 : 14,
          backingAlpha: 0.98,
        });
        ctx.restore();
      });
    } else if (style === 'outro-title') {
      const size = 46;
      const ls = size * 0.34;
      ctx.font = `400 ${size}px "Shippori Mincho", serif`;
      const layout = charLayout(ctx, cue.text, ls);
      const alpha = opacity * smoothstep(0, 0.7, local) * 0.88;
      ctx.shadowColor = 'rgba(130,205,255,0.75)';
      ctx.shadowBlur = 14;
      drawChars(ctx, layout, cx, cy, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: 'rgba(235,248,255,1)',
        highlightColor: 'rgba(235,248,255,1)',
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
      ctx.shadowColor = 'rgba(90, 170, 240, 0.55)';
      ctx.shadowBlur = 8;
      drawChars(ctx, layout, cx, y, {
        letterSpacingPx: ls,
        alphaAt: () => alpha,
        baseColor: 'rgba(236,247,255,1)',
        highlightColor: 'rgba(236,247,255,1)',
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
      grad.addColorStop(0.55, '#e9f8ff');
      grad.addColorStop(1, '#a8dcff');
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
      ctx.shadowColor = 'rgba(120,210,255,0.95)';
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
