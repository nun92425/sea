import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import {
  DURATION,
  sections,
  lyrics,
  ripples,
  RIPPLE_LIFE,
  whaleBreach,
  whaleShadow,
  gbOverlay,
  logoOverlay,
  transitions,
  thumbSequence,
  finaleOverlay,
  novaCues,
  getSection,
} from './timeline.js';
import { OceanScene } from './scenes/ocean.js';
import { DeepSeaScene } from './scenes/deepSea.js';
import { BrightSeaScene } from './scenes/brightSea.js';
import { OverlayRenderer, OverlayShader } from './overlay.js';
import {
  FONT_CSS,
  GB_VIDEO_DATA_URL,
  LOGO_VIDEO_DATA_URL,
  FINALE_EMBLEM_DATA_URL,
  THUMB_ATLAS_DATA_URL,
  THUMB_META,
} from './generatedAssets.js';
import { AudioEngine } from './audio.js';
import { MvRecorder, downloadBlob } from './recorder.js';

const params = new URLSearchParams(location.search);
const clean = params.get('clean') === '1';
const lowQuality = params.get('quality') === 'low';
if (clean) document.body.classList.add('clean');

// ---------------------------------------------------------------- DOM
const canvas = document.getElementById('mv-canvas');
const hud = document.getElementById('hud');
const hudSection = document.getElementById('hud-section');
const hudTime = document.getElementById('hud-time');
const hudProgress = document.getElementById('hud-progress');
const hudState = document.getElementById('hud-state');
const hudBar = document.getElementById('hud-bar');
const hudPlay = document.getElementById('hud-play');
const hudRes = document.getElementById('hud-res');
const hudRec = document.getElementById('hud-rec');
const hudAudio = document.getElementById('hud-audio');
const audioFileInput = document.getElementById('audio-file');

// ---------------------------------------------------------------- fonts
const fontStyle = document.createElement('style');
fontStyle.textContent = FONT_CSS;
document.head.appendChild(fontStyle);
const fontsReady = Promise.all([
  document.fonts.load('400 64px "Shippori Mincho"', '月の浮かぶ海'),
  document.fonts.load('600 64px "Shippori Mincho"', '月の浮かぶ海'),
  document.fonts.load('400 64px "Great Vibes"', 'Thank you, Yuragi Yura.'),
]).catch(() => {});

// ---------------------------------------------------------------- resolution
const RES_PRESETS = {
  '4k': [3840, 2160],
  '2160': [3840, 2160],
  '1440': [2560, 1440],
  '2k': [2560, 1440],
  '1080': [1920, 1080],
  '720': [1280, 720],
  '540': [960, 540],
};

function pickResolution() {
  const key = (params.get('res') || '').toLowerCase();
  if (RES_PRESETS[key]) return RES_PRESETS[key].slice();
  const w = parseInt(params.get('w') || '', 10);
  const h = parseInt(params.get('h') || '', 10);
  if (w > 0 && h > 0) return [Math.min(3840, w), Math.min(2160, h)];
  if (lowQuality) return [1280, 720];
  return [1920, 1080];
}

let [resW, resH] = pickResolution();

function bitrateForHeight(h) {
  if (h >= 2160) return 42_000_000;
  if (h >= 1440) return 20_000_000;
  if (h >= 1080) return 11_000_000;
  if (h >= 720) return 6_000_000;
  return 4_000_000;
}

function resLabel(h) {
  if (h >= 2160) return '4K';
  if (h >= 1440) return '1440p';
  if (h >= 1080) return '1080p';
  if (h >= 720) return '720p';
  return '540p';
}

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(1);
renderer.setSize(resW, resH, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x01040a, 1);

const ocean = new OceanScene();
const deepSea = new DeepSeaScene();
const brightSea = new BrightSeaScene({ novaCues });
const aspect = 16 / 9;
ocean.resize(aspect);
deepSea.resize(aspect);
brightSea.resize(aspect);

function applySceneScale() {
  const pr = resH / 1080;
  ocean.setPixelRatio(pr);
  deepSea.setPixelRatio(pr);
  brightSea.setPixelRatio(pr);
}
applySceneScale();

// ---------------------------------------------------------------- thumbnail atlas + finale emblem
function startImageLoad(src) {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  return img;
}
function imageReady(img) {
  return new Promise((resolve) => {
    if (img.complete && img.naturalWidth > 0) {
      resolve(img);
      return;
    }
    img.addEventListener('load', () => resolve(img), { once: true });
    img.addEventListener('error', () => resolve(null), { once: true });
  });
}
const thumbAtlasImage = THUMB_ATLAS_DATA_URL ? startImageLoad(THUMB_ATLAS_DATA_URL) : null;
const finaleEmblemImage = FINALE_EMBLEM_DATA_URL ? startImageLoad(FINALE_EMBLEM_DATA_URL) : null;
const thumbsReady = Promise.all([
  thumbAtlasImage ? imageReady(thumbAtlasImage) : Promise.resolve(null),
  finaleEmblemImage ? imageReady(finaleEmblemImage) : Promise.resolve(null),
]);

// ---------------------------------------------------------------- composer
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1);
composer.setSize(resW, resH);

const renderPass = new RenderPass(ocean.scene, ocean.camera);
composer.addPass(renderPass);

const bloomBase = {
  strength: lowQuality ? 0.24 : 0.40,
  radius: 0.68,
  threshold: 0.84,
};
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(resW, resH),
  bloomBase.strength,
  bloomBase.radius,
  bloomBase.threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---------------------------------------------------------------- opening logo video (6s loop, full-screen title ident)
const logoVideo = document.createElement('video');
logoVideo.muted = true;
logoVideo.defaultMuted = true;
logoVideo.playsInline = true;
logoVideo.setAttribute('playsinline', '');
logoVideo.loop = true;
logoVideo.preload = 'auto';
logoVideo.src = LOGO_VIDEO_DATA_URL;

let logoReady = false;
const logoReadyPromise = new Promise((resolve) => {
  const done = () => {
    if (logoVideo.videoWidth > 0) {
      logoReady = true;
      try { logoVideo.currentTime = 0; } catch {}
      resolve(true);
    }
  };
  if (logoVideo.readyState >= 1) done();
  else logoVideo.addEventListener('loadedmetadata', done, { once: true });
  logoVideo.addEventListener('error', () => resolve(false), { once: true });
  setTimeout(() => resolve(logoReady), 6000);
});

const logoTexture = new THREE.VideoTexture(logoVideo);
logoTexture.minFilter = THREE.LinearFilter;
logoTexture.magFilter = THREE.LinearFilter;
logoTexture.generateMipmaps = false;
logoTexture.colorSpace = THREE.NoColorSpace;

const LogoShader = {
  uniforms: {
    tDiffuse: { value: null },
    tLogo: { value: logoTexture },
    uActive: { value: 0 },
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
    uniform sampler2D tLogo;
    uniform float uActive;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;
      if (uActive > 0.002) {
        vec3 logo = texture2D(tLogo, vUv).rgb;
        col = mix(col, logo, clamp(uActive, 0.0, 1.0));
      }
      gl_FragColor = vec4(col, base.a);
    }
  `,
};
const logoPass = new ShaderPass(LogoShader);
logoPass.uniforms.tLogo.value = logoTexture;
composer.addPass(logoPass);

// ---------------------------------------------------------------- GB overlay (official dance clip, chroma-keyed)
const gbVideo = document.createElement('video');
gbVideo.muted = true;
gbVideo.defaultMuted = true;
gbVideo.playsInline = true;
gbVideo.setAttribute('playsinline', '');
gbVideo.preload = 'auto';
gbVideo.src = GB_VIDEO_DATA_URL;

let gbReady = false;
const gbReadyPromise = new Promise((resolve) => {
  const done = () => {
    if (gbVideo.videoWidth > 0) {
      gbReady = true;
      try { gbVideo.currentTime = 0; } catch {}
      resolve(true);
    }
  };
  if (gbVideo.readyState >= 1) done();
  else gbVideo.addEventListener('loadedmetadata', done, { once: true });
  gbVideo.addEventListener('error', () => resolve(false), { once: true });
  setTimeout(() => resolve(gbReady), 5000);
});

const gbTexture = new THREE.VideoTexture(gbVideo);
gbTexture.minFilter = THREE.LinearFilter;
gbTexture.magFilter = THREE.LinearFilter;
gbTexture.generateMipmaps = false;
gbTexture.colorSpace = THREE.NoColorSpace;

const GbShader = {
  uniforms: {
    tDiffuse: { value: null },
    tGb: { value: gbTexture },
    uActive: { value: 0 },
    // 画面内の配置（UV, 原点左下）: 中央x, 中央y, 幅, 高さ
    uRect: { value: new THREE.Vector4(0.80, 0.50, 0.396, 0.86) },
    // 元動画(1080x1920)の切り出し: u0, vTop, u1, vBottom（v は上から）
    uCrop: { value: new THREE.Vector4(0.0, 0.135, 1.0, 0.823) },
    uKey: { value: new THREE.Vector3(20 / 255, 1.0, 8 / 255) },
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
    uniform sampler2D tGb;
    uniform float uActive;
    uniform vec4 uRect;
    uniform vec4 uCrop;
    uniform vec3 uKey;
    varying vec2 vUv;

    vec2 srcUv(vec2 local) {
      float u = mix(uCrop.x, uCrop.z, clamp(local.x, 0.0, 1.0));
      // uCrop.y/w は動画の上端からの割合。テクスチャUVは v=1 が上端。
      float yFromTop = mix(uCrop.y, uCrop.w, 1.0 - clamp(local.y, 0.0, 1.0));
      return vec2(u, 1.0 - yFromTop);
    }

    vec4 keyedPixel(vec2 uv) {
      vec3 c = texture2D(tGb, uv).rgb;
      float d = c.g - max(c.r, c.b);
      float a = 1.0 - smoothstep(0.05, 0.72, d);
      vec3 fg = (c - (1.0 - a) * uKey) / max(a, 0.06);
      fg = clamp(fg, 0.0, 1.35);
      float gd = fg.g - max(fg.r, fg.b);
      fg.g -= max(0.0, gd) * 0.9;
      // 白飛びを抑え、月夜の海に馴染ませるクールグレード
      fg = fg / (1.0 + 0.16 * fg);
      fg *= 0.92;
      fg = mix(fg, fg * vec3(0.93, 0.99, 1.08), 0.36);
      return vec4(fg, a);
    }

    float keyedAlpha(vec2 uv) {
      vec3 c = texture2D(tGb, uv).rgb;
      float d = c.g - max(c.r, c.b);
      return 1.0 - smoothstep(0.05, 0.72, d);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      if (uActive > 0.002) {
        vec2 local = (vUv - (uRect.xy - uRect.zw * 0.5)) / uRect.zw;
        float inX = smoothstep(-0.012, 0.012, local.x) * (1.0 - smoothstep(0.988, 1.012, local.x));
        float inY = smoothstep(-0.012, 0.012, local.y) * (1.0 - smoothstep(0.988, 1.012, local.y));
        float inside = inX * inY;

        vec2 cuv = srcUv(local);
        vec4 k = keyedPixel(cuv);

        // シルエットの外側に淡い青白い光をまとわせる
        vec2 px = vec2(0.006, 0.008);
        float halo = 0.0;
        halo += keyedAlpha(srcUv(local + vec2(px.x, 0.0)));
        halo += keyedAlpha(srcUv(local - vec2(px.x, 0.0)));
        halo += keyedAlpha(srcUv(local + vec2(0.0, px.y)));
        halo += keyedAlpha(srcUv(local - vec2(0.0, px.y)));
        halo += keyedAlpha(srcUv(local + px));
        halo += keyedAlpha(srcUv(local - px));
        halo += keyedAlpha(srcUv(local + vec2(px.x, -px.y)));
        halo += keyedAlpha(srcUv(local + vec2(-px.x, px.y)));
        halo /= 8.0;
        float glow = clamp(halo - k.a * 0.55, 0.0, 1.0);

        float a = k.a * inside * uActive;
        col = mix(col, k.rgb, a);
        col += vec3(0.55, 0.84, 1.0) * glow * inside * uActive * 0.34;
      }

      gl_FragColor = vec4(col, base.a);
    }
  `,
};
const gbPass = new ShaderPass(GbShader);
composer.addPass(gbPass);

// ---------------------------------------------------------------- text / transition overlay (2D canvas -> ShaderPass)
const overlay = new OverlayRenderer({
  cues: lyrics,
  duration: DURATION,
  transitions,
  gbOverlay,
  thumbAtlas: thumbAtlasImage && THUMB_META ? { image: thumbAtlasImage, meta: THUMB_META } : null,
  emblemImage: finaleEmblemImage,
  thumbSequence,
  finaleOverlay,
});
overlay.resize(resW, resH);
const overlayPass = new ShaderPass(OverlayShader);
overlayPass.uniforms.tOverlay.value = overlay.texture;
composer.addPass(overlayPass);

// ---------------------------------------------------------------- film grain / vignette / chromatic aberration
const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(resW, resH) },
    uGrain: { value: lowQuality ? 0.022 : 0.038 },
    uVignette: { value: lowQuality ? 0.22 : 0.34 },
    uAberration: { value: lowQuality ? 0.0008 : 0.0014 },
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
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uAberration;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 dir = uv - 0.5;
      float d = length(dir);
      vec2 ca = dir * uAberration * d;

      vec3 col;
      col.r = texture2D(tDiffuse, uv + ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - ca).b;

      col *= 1.0 - uVignette * smoothstep(0.28, 0.86, d);
      float n = hash(uv * uResolution + fract(uTime) * 100.0) - 0.5;
      col += n * uGrain;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
const filmPass = new ShaderPass(FilmShader);
filmPass.renderToScreen = true;
composer.addPass(filmPass);

// ---------------------------------------------------------------- timeline state
const baseDuration = DURATION;
const fixedDuration = parseFloat(params.get('duration') || '');
const audioOffset = parseFloat(params.get('offset') || '') || 0;
const audioEngine = new AudioEngine();
audioEngine.offset = audioOffset;
let totalDuration = Number.isFinite(fixedDuration) && fixedDuration > 0 ? fixedDuration : baseDuration;
overlay.duration = totalDuration;

function applyDurationFromAudio() {
  if (Number.isFinite(fixedDuration) && fixedDuration > 0) return;
  const ad = audioEngine.duration;
  if (ad && ad - audioOffset > totalDuration) {
    totalDuration = ad - audioOffset;
  }
  const outro = sections[sections.length - 1];
  outro.end = Math.max(baseDuration, totalDuration);
  overlay.duration = totalDuration;
}
applyDurationFromAudio();

let currentTime = Math.max(0, Math.min(totalDuration, parseFloat(params.get('t') || '0')));
let playing = params.get('paused') !== '1';
let lastFrame = performance.now();
const loop = params.get('loop') === '1';

// ---------------------------------------------------------------- audio
let audioRequested = false;
let audioLabel = '音源なし';
let autoStopRecording = false;
let stoppingRecording = false;

function setAudioStatus(text, hasAudio) {
  if (!hudAudio) return;
  hudAudio.textContent = text;
  hudAudio.style.color = hasAudio ? '#bff3ff' : 'rgba(255, 214, 170, 0.9)';
  hudAudio.style.borderColor = hasAudio ? 'rgba(130, 220, 255, 0.45)' : 'rgba(255, 190, 120, 0.45)';
}

async function loadAudioUrl(url, label = '外部音源') {
  try {
    await audioEngine.load(url);
    audioRequested = true;
    audioLabel = label;
    setAudioStatus(`音源: ${label}`, true);
    applyDurationFromAudio();
    audioEngine.seek(currentTime);
    if (playing) {
      try {
        await audioEngine.play();
      } catch {
        playing = false;
        updateHud(currentTime);
      }
    }
    return true;
  } catch (err) {
    console.warn(err.message || err);
    if (label !== '自動検出') setAudioStatus(`読込失敗: ${label}`, false);
    return false;
  }
}

async function autoDetectAudio() {
  if (params.get('noaudio') === '1') return;
  const explicit = params.get('audio');
  if (explicit) {
    await loadAudioUrl(explicit, explicit.split('/').pop());
    return;
  }
  const candidates = ['audio/song.wav', 'audio/song.mp3', 'song.wav', 'song.mp3'];
  for (const url of candidates) {
    const ok = await loadAudioUrl(url, url.split('/').pop());
    if (ok) return;
  }
  setAudioStatus('音源なし（内部クロック）', false);
}
autoDetectAudio();

// ドラッグ＆ドロップで音源を読み込む
window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('audio/')) {
    const url = URL.createObjectURL(file);
    loadAudioUrl(url, file.name);
  }
});
audioFileInput?.addEventListener('change', () => {
  const file = audioFileInput.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  loadAudioUrl(url, file.name);
  audioFileInput.value = '';
});

// ---------------------------------------------------------------- recorder
const recorder = new MvRecorder(canvas, {
  fps: 30,
  audioEngine,
  videoBitsPerSecond: bitrateForHeight(resH),
});

function recordingFileName() {
  return `tsuki-no-ukabu-umi_${resLabel(resH)}_${resW}x${resH}.webm`;
}

function refreshRecorderBitrate() {
  recorder.videoBitsPerSecond = bitrateForHeight(resH);
}

function updateHud(t) {
  const section = getSection(t);
  hudSection.textContent = section.label;
  hudTime.textContent = `${t.toFixed(2)}s / ${totalDuration.toFixed(2)}s`;
  hudProgress.style.width = `${Math.min(100, (t / totalDuration) * 100).toFixed(2)}%`;
  const rec = recorder.recording;
  hudState.textContent = rec ? 'REC' : playing ? 'PLAYING' : 'PAUSED';
  hudState.style.color = rec ? '#ff8a8a' : '';
  if (hudPlay) hudPlay.textContent = playing ? '⏸' : '▶';
  if (hudRec) {
    hudRec.textContent = rec ? '■ 停止' : '● 録画';
    hudRec.classList.toggle('recording', rec);
  }
}

function updateOverlays(t) {
  // 2Dオーバーレイ（歌詞・トランジション）は overlayPass で合成するため、ここでは状態のみ更新。
  // 旧DOMオーバーレイは clean モードで非表示、通常モードでも使わない。
}

// ---------------------------------------------------------------- GB video sync
function gbAlphaAt(t) {
  if (!gbOverlay) return 0;
  const { start, end, fadeIn, fadeOut } = gbOverlay;
  const inA = smoothstep(0, fadeIn, t - start);
  const outA = 1 - smoothstep(end - fadeOut, end, t);
  return Math.max(0, Math.min(1, inA * outA));
}

function gbTargetTime(t) {
  const offset = gbOverlay.videoOffset || 0;
  const dur = (gbVideo.duration && Number.isFinite(gbVideo.duration) ? gbVideo.duration : gbOverlay.videoDuration) - 0.06;
  return Math.max(0, Math.min(dur, t - gbOverlay.start + offset));
}

// ---------------------------------------------------------------- opening logo sync
function logoAlphaAt(t) {
  if (!logoOverlay) return 0;
  const { start, end, fadeOut } = logoOverlay;
  const inA = start <= 0 ? 1 : smoothstep(start, start + 0.4, t);
  const outA = 1 - smoothstep(end - fadeOut, end, t);
  return Math.max(0, Math.min(1, inA * outA));
}

function logoActiveAt(t) {
  return !!logoOverlay && t >= logoOverlay.start - 0.05 && t <= logoOverlay.end + 0.05;
}

function logoTargetTime(t) {
  const dur = logoVideo.duration && Number.isFinite(logoVideo.duration) ? logoVideo.duration : logoOverlay.videoDuration;
  const safeEnd = Math.max(0.1, dur - 0.04);
  const raw = t - logoOverlay.start;
  const target = logoOverlay.loop ? ((raw % dur) + dur) % dur : Math.max(0, Math.min(safeEnd, raw));
  return Math.min(target, safeEnd);
}

function updateLogoVideo(t, isPlaying) {
  const active = logoActiveAt(t);
  if (active && logoReady) {
    const dur = logoVideo.duration && Number.isFinite(logoVideo.duration) ? logoVideo.duration : logoOverlay.videoDuration;
    const target = logoTargetTime(t);
    if (isPlaying) {
      if (logoVideo.paused) {
        try {
          logoVideo.currentTime = target;
          logoVideo.play().catch(() => {});
        } catch {}
      } else if (Math.abs(logoVideo.currentTime - target) > 0.25) {
        // ループ跨ぎの瞬間だけは補正しない（映像が先に末尾→先頭へ回り込むため）
        const wrappedBack = target < 0.4 && logoVideo.currentTime > dur - 0.5;
        const wrappedForward = target > dur - 0.4 && logoVideo.currentTime < 0.4;
        if (!wrappedBack && !wrappedForward) {
          try { logoVideo.currentTime = target; } catch {}
        }
      }
    } else {
      if (!logoVideo.paused) logoVideo.pause();
      if (Math.abs(logoVideo.currentTime - target) > 0.015) {
        try { logoVideo.currentTime = target; } catch {}
      }
    }
  } else if (!logoVideo.paused) {
    logoVideo.pause();
  }
  if (logoTexture && logoVideo.readyState >= 2) logoTexture.needsUpdate = true;
  return active && logoReady ? logoAlphaAt(t) : 0;
}

function gbActiveAt(t) {
  return !!gbOverlay && t >= gbOverlay.start - 0.25 && t <= gbOverlay.end + 0.15;
}

function updateGbVideo(t, isPlaying) {
  const active = gbActiveAt(t);
  if (active && gbReady) {
    const target = gbTargetTime(t);
    if (isPlaying) {
      if (gbVideo.paused) {
        try {
          gbVideo.currentTime = target;
          gbVideo.play().catch(() => {});
        } catch {}
      } else if (Math.abs(gbVideo.currentTime - target) > 0.14) {
        try { gbVideo.currentTime = target; } catch {}
      }
    } else {
      if (!gbVideo.paused) gbVideo.pause();
      if (Math.abs(gbVideo.currentTime - target) > 0.02) {
        try { gbVideo.currentTime = target; } catch {}
      }
    }
  } else if (!gbVideo.paused) {
    gbVideo.pause();
  }
  if (gbTexture && gbVideo.readyState >= 2) gbTexture.needsUpdate = true;
  return active && gbReady ? gbAlphaAt(t) : 0;
}

// ---------------------------------------------------------------- controls
function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function bump(t, center, halfWidth) {
  const d = Math.abs(t - center) / halfWidth;
  if (d >= 1) return 0;
  const k = 1 - d;
  return k * k * (3 - 2 * k);
}

function getActiveRipples(t) {
  const active = [];
  for (const r of ripples) {
    const age = t - r.t;
    if (age >= 0 && age < RIPPLE_LIFE) {
      active.push({ x: r.x, z: r.z, startTime: r.t, amp: r.amp });
    }
  }
  active.sort((a, b) => b.startTime - a.startTime);
  return active.slice(0, 8);
}

function setTime(t) {
  currentTime = Math.max(0, Math.min(totalDuration, t));
  if (audioEngine.hasAudio) audioEngine.seek(currentTime);
}

function play() {
  if (playing) return;
  if (currentTime >= totalDuration - 0.02) setTime(0);
  playing = true;
  lastFrame = performance.now();
  if (audioEngine.hasAudio) {
    audioEngine.seek(currentTime);
    audioEngine.play().catch(() => {
      playing = false;
      updateHud(currentTime);
    });
  }
}

function pause() {
  if (!playing) return;
  playing = false;
  if (audioEngine.hasAudio) audioEngine.pause();
  if (!gbVideo.paused) gbVideo.pause();
}

function togglePlay() {
  if (recorder.recording) return;
  playing ? pause() : play();
}

function seekVideoAndWait(video, target) {
  return new Promise((resolve) => {
    let done = false;
    const fin = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (Math.abs(video.currentTime - target) < 0.015 && video.readyState >= 2) {
      fin();
      return;
    }
    video.addEventListener('seeked', fin, { once: true });
    setTimeout(fin, 1500);
    try { video.currentTime = target; } catch { fin(); }
  });
}

async function seekAndWait(t) {
  setTime(t);
  await Promise.all([gbReadyPromise, logoReadyPromise, thumbsReady]);
  const waits = [];
  if (gbReady && gbActiveAt(t)) waits.push(seekVideoAndWait(gbVideo, gbTargetTime(t)));
  if (logoReady && logoActiveAt(t)) waits.push(seekVideoAndWait(logoVideo, logoTargetTime(t)));
  await Promise.all(waits);
  await fontsReady;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function startAutoRecording() {
  if (!recorder.supported) {
    alert('このブラウザは MediaRecorder / captureStream に対応していません。Chrome 最新版でお試しください。');
    return;
  }
  if (recorder.recording || stoppingRecording) return;
  pause();
  setTime(0);
  await Promise.all([gbReadyPromise, logoReadyPromise, thumbsReady]);
  await fontsReady;
  autoStopRecording = true;
  recorder.videoBitsPerSecond = bitrateForHeight(resH);
  recorder.start();
  play();
  updateHud(currentTime);
}

async function finishRecording(download = true) {
  if (stoppingRecording) return null;
  stoppingRecording = true;
  autoStopRecording = false;
  try {
    const blob = await recorder.stop();
    if (blob && download) downloadBlob(blob, recordingFileName());
    return blob;
  } finally {
    stoppingRecording = false;
    updateHud(currentTime);
  }
}

async function toggleRecording() {
  if (recorder.recording) {
    await finishRecording(true);
  } else {
    await startAutoRecording();
  }
}

hudBar.addEventListener('click', (e) => {
  if (recorder.recording) return;
  const rect = hudBar.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  setTime(ratio * totalDuration);
});
hudPlay?.addEventListener('click', () => togglePlay());
hudRec?.addEventListener('click', () => toggleRecording());
document.getElementById('hud-audio-btn')?.addEventListener('click', () => audioFileInput?.click());

hudRes?.addEventListener('change', () => {
  if (recorder.recording) {
    hudRes.value = resSelectValue(resH);
    return;
  }
  const preset = RES_PRESETS[hudRes.value];
  if (!preset) return;
  applyResolution(preset[0], preset[1]);
  const url = new URL(location.href);
  url.searchParams.set('res', hudRes.value);
  history.replaceState(null, '', url);
});

function resSelectValue(h) {
  if (h >= 2160) return '4k';
  if (h >= 1440) return '1440';
  if (h >= 1080) return '1080';
  if (h >= 720) return '720';
  return '540';
}

function applyResolution(w, h) {
  resW = w;
  resH = h;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  overlay.resize(w, h);
  filmPass.uniforms.uResolution.value.set(w, h);
  applySceneScale();
  refreshRecorderBitrate();
  if (hudRes) hudRes.value = resSelectValue(h);
}
if (hudRes) hudRes.value = resSelectValue(resH);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.code === 'ArrowLeft') {
    if (!recorder.recording) setTime(currentTime - 2);
  } else if (e.code === 'ArrowRight') {
    if (!recorder.recording) setTime(currentTime + 2);
  } else if (e.key === 'r' || e.key === 'R') {
    if (recorder.recording) return;
    setTime(0);
    if (!playing) play();
  } else if (e.key === 'f' || e.key === 'F') {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  } else if (e.key === 'h' || e.key === 'H') {
    hud?.classList.toggle('hidden');
  }
});

// ---------------------------------------------------------------- frame loop
function renderFrame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  if (playing) {
    if (audioEngine.hasAudio) {
      currentTime = audioEngine.getTime();
    } else {
      currentTime += dt;
    }
    if (currentTime >= totalDuration) {
      if (autoStopRecording && recorder.recording) {
        currentTime = totalDuration;
        finishRecording(true);
      }
      if (loop && !recorder.recording) {
        setTime(0);
        if (audioEngine.hasAudio) {
          audioEngine.seek(0);
          audioEngine.play().catch(() => {});
        }
        try { gbVideo.currentTime = 0; } catch {}
        try { logoVideo.currentTime = 0; } catch {}
      } else {
        currentTime = Math.min(currentTime, totalDuration);
        playing = false;
        if (audioEngine.hasAudio) audioEngine.pause();
        if (!gbVideo.paused) gbVideo.pause();
      }
    }
  }

  const t = currentTime;
  const section = getSection(t);
  const isDeep = section.scene === 'deepSea';
  const isBright = section.scene === 'brightSea';
  const activeScene = isDeep ? deepSea : isBright ? brightSea : ocean;

  if (isDeep) {
    deepSea.update(t, { sectionId: section.id, section, shadow: whaleShadow });
  } else if (isBright) {
    brightSea.update(t, {
      sectionId: section.id,
      section,
      activeRipples: getActiveRipples(t),
    });
  } else {
    ocean.update(t, {
      sectionId: section.id,
      section,
      activeRipples: getActiveRipples(t),
      breach: whaleBreach,
    });
  }

  renderPass.scene = activeScene.scene;
  renderPass.camera = activeScene.camera;

  // 明るい海は白飛びしやすいため、ブルームを控えめにする（1番は従来どおり）
  if (isBright) {
    bloomPass.strength = lowQuality ? 0.10 : 0.14;
    bloomPass.radius = 0.50;
    bloomPass.threshold = 1.0;
    renderer.toneMappingExposure = 0.96;
  } else {
    bloomPass.strength = bloomBase.strength;
    bloomPass.radius = bloomBase.radius;
    bloomPass.threshold = bloomBase.threshold;
    renderer.toneMappingExposure = 1.05;
  }

  overlay.update(t, totalDuration);
  updateOverlays(t);
  updateHud(t);

  const logoAlpha = updateLogoVideo(t, playing);
  logoPass.uniforms.uActive.value = logoAlpha;

  const gbAlpha = updateGbVideo(t, playing);
  gbPass.uniforms.uActive.value = gbAlpha;

  filmPass.uniforms.uTime.value = t;
  filmPass.uniforms.uResolution.value.set(resW, resH);
  composer.render(dt);

  requestAnimationFrame(renderFrame);
}

// ---------------------------------------------------------------- debug / automation API
window.__mv = {
  get duration() { return totalDuration; },
  baseDuration,
  sections,
  seek: (t) => setTime(t),
  seekAndWait,
  play,
  pause,
  togglePlay,
  getTime: () => currentTime,
  get playing() { return playing; },
  recorder,
  gbVideo,
  gbReadyPromise,
  thumbsReady,
  logoVideo,
  logoReadyPromise,
  fontsReady,
  startRecording: () => startAutoRecording(),
  stopRecording: () => finishRecording(false),
  finishRecording: () => finishRecording(true),
  loadAudioUrl,
  applyResolution,
  get resolution() { return [resW, resH]; },
  get audioEngine() { return audioEngine; },
  gbAlphaAt,
  logoAlphaAt,
  get scene() { return getSection(currentTime).scene; },
  brightSea,
  overlay,
};

lastFrame = performance.now();
requestAnimationFrame(renderFrame);
