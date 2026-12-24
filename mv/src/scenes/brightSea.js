import * as THREE from 'three';
import { createNovaSilhouette, updateNovaSilhouette } from './nova.js';

const RIPPLE_SLOTS = 8;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));

// 2番〜ラスサビ用の明るい海のパレット。時間キーで滑らかに補間する。
const PALETTES = {
  dawn: {
    zenith: [0.012, 0.05, 0.26], horizon: [0.72, 0.36, 0.16], sun: [1.0, 0.64, 0.32],
    deep: [0.008, 0.09, 0.20], sunDir: [0.22, 0.09, -1], sunIntensity: 0.86, glow: 0.86, stars: 0.08,
  },
  morning: {
    zenith: [0.015, 0.10, 0.52], horizon: [0.32, 0.60, 0.86], sun: [1.0, 0.84, 0.54],
    deep: [0.008, 0.14, 0.28], sunDir: [0.32, 0.24, -1], sunIntensity: 0.82, glow: 0.80, stars: 0.0,
  },
  daylight: {
    zenith: [0.012, 0.11, 0.58], horizon: [0.36, 0.65, 0.90], sun: [1.0, 0.90, 0.68],
    deep: [0.007, 0.17, 0.32], sunDir: [0.20, 0.36, -1], sunIntensity: 0.88, glow: 0.85, stars: 0.0,
  },
  sunny: {
    zenith: [0.02, 0.15, 0.64], horizon: [0.42, 0.70, 0.92], sun: [1.0, 0.88, 0.58],
    deep: [0.008, 0.20, 0.36], sunDir: [0.26, 0.40, -1], sunIntensity: 0.95, glow: 0.95, stars: 0.0,
  },
  dusk: {
    zenith: [0.02, 0.04, 0.20], horizon: [0.66, 0.24, 0.09], sun: [1.0, 0.48, 0.20],
    deep: [0.012, 0.055, 0.16], sunDir: [-0.24, 0.08, -1], sunIntensity: 0.82, glow: 0.92, stars: 0.60,
  },
  radiant: {
    zenith: [0.01, 0.11, 0.64], horizon: [0.88, 0.46, 0.13], sun: [1.0, 0.78, 0.42],
    deep: [0.006, 0.18, 0.40], sunDir: [0.18, 0.32, -1], sunIntensity: 0.92, glow: 0.95, stars: 0.0,
  },
  golden: {
    zenith: [0.014, 0.06, 0.34], horizon: [0.86, 0.42, 0.12], sun: [1.0, 0.62, 0.24],
    deep: [0.008, 0.08, 0.22], sunDir: [0.02, 0.14, -1], sunIntensity: 0.85, glow: 0.90, stars: 0.18,
  },
};


const MOOD_KEYS = [
  { t: 0, mood: 'dawn' },
  { t: 106.17, mood: 'dawn' },
  { t: 108.125, mood: 'morning' },
  { t: 123.125, mood: 'daylight' },
  { t: 159.792, mood: 'sunny' },
  { t: 187.708, mood: 'dusk' },
  { t: 199.792, mood: 'radiant' },
  { t: 228.708, mood: 'golden' },
  { t: 235.8, mood: 'golden' },
];

function lerpArray(a, b, k) {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
function lerpNum(a, b, k) {
  return a + (b - a) * k;
}

function paletteAt(t) {
  let idx = 0;
  for (let i = 0; i < MOOD_KEYS.length; i++) {
    if (t >= MOOD_KEYS[i].t - 0.001) idx = i;
  }
  const cur = MOOD_KEYS[idx];
  const prev = MOOD_KEYS[Math.max(0, idx - 1)];
  const from = PALETTES[prev.mood];
  const to = PALETTES[cur.mood];
  const k = idx === 0 ? 1 : smoothstep(0, 2.2, t - cur.t);
  return {
    zenith: lerpArray(from.zenith, to.zenith, k),
    horizon: lerpArray(from.horizon, to.horizon, k),
    sun: lerpArray(from.sun, to.sun, k),
    deep: lerpArray(from.deep, to.deep, k),
    sunDir: lerpArray(from.sunDir, to.sunDir, k),
    sunIntensity: lerpNum(from.sunIntensity, to.sunIntensity, k),
    glow: lerpNum(from.glow, to.glow, k),
    stars: lerpNum(from.stars, to.stars, k),
  };
}

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform float uSunGlow;
  uniform float uStars;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + 17.3;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;
    float h = pow(clamp(1.0 - max(y, 0.0), 0.0, 1.0), 3.6);
    vec3 col = mix(uZenithColor, uHorizonColor, h);
    col = mix(col, uHorizonColor * 0.42 + vec3(0.01, 0.05, 0.10), smoothstep(0.0, -0.25, y));

    // 太陽のハロー（芯は明るく、広がりは控えめに）
    float md = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(md, 420.0) * 0.90 * uSunGlow;
    col += uSunColor * pow(md, 42.0) * 0.18 * uSunGlow;
    col += uSunColor * pow(md, 6.0) * 0.032 * uSunGlow;

    // 青空に浮かぶ白い雲（影とハイライトで立体感を出す）
    vec2 cuv = dir.xz / max(dir.y + 0.22, 0.08);
    float cl = fbm(cuv * 0.62 + vec2(uTime * 0.010, 0.0));
    float cl2 = fbm(cuv * 1.35 - vec2(uTime * 0.016, 3.0));
    float density = cl * 0.72 + cl2 * 0.28;
    float cloud = smoothstep(0.55, 0.71, density);
    cloud *= smoothstep(-0.02, 0.17, y) * (1.0 - smoothstep(0.60, 0.97, y) * 0.45);
    float lit = smoothstep(0.53, 0.79, cl2);
    vec3 cloudCol = mix(vec3(0.68, 0.76, 0.88), mix(vec3(0.90, 0.93, 0.98), uSunColor + 0.10, 0.38), lit);
    col = mix(col, cloudCol, cloud * 0.66);

    // 夕暮れ用の淡い星
    vec2 sph = vec2(atan(dir.z, dir.x), asin(clamp(y, -1.0, 1.0)));
    vec2 grid = sph * vec2(90.0, 45.0);
    vec2 id = floor(grid);
    vec2 f = fract(grid) - 0.5;
    float rnd = hash21(id);
    vec2 off = (vec2(hash21(id + 17.0), hash21(id + 43.0)) - 0.5) * 0.7;
    float star = step(0.982, rnd) * smoothstep(0.075, 0.0, length(f - off));
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + rnd * 3.0) + rnd * 40.0);
    col += vec3(0.86, 0.94, 1.0) * star * twinkle * 1.35 * smoothstep(0.02, 0.30, y) * uStars;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const sunVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const sunFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float disk = smoothstep(0.78, 0.72, r);
    float halo = exp(-max(r - 0.72, 0.0) * 5.0) * 0.30 + exp(-max(r - 0.72, 0.0) * 13.0) * 0.22;
    float a = disk + (1.0 - disk) * halo * smoothstep(1.0, 0.65, r);
    vec3 col = uSunColor * (disk * 1.15 + halo * 0.62) * uSunIntensity;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * 0.88);
  }
`;

const waterVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vXZ;

  float waveHeight(vec2 p, float t) {
    float h = 0.0;
    h += sin(p.x * 0.33 + t * 0.62) * 0.12;
    h += sin(p.y * 0.41 - t * 0.50 + p.x * 0.12) * 0.09;
    h += sin((p.x + p.y) * 0.75 + t * 1.00) * 0.035;
    h += sin(p.x * 1.70 - p.y * 0.90 + t * 1.60) * 0.014;
    h += sin(p.x * 0.11 + p.y * 0.90 + t * 0.35) * 0.05;
    return h;
  }

  void main() {
    vec3 p = position;
    p.y += waveHeight(p.xz, uTime);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vXZ = p.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const waterFragment = /* glsl */ `
  precision highp float;
  #define RIPPLE_SLOTS ${RIPPLE_SLOTS}

  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uDeepColor;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec4 uRipples[RIPPLE_SLOTS];

  varying vec3 vWorldPos;
  varying vec2 vXZ;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  vec2 waveGrad(vec2 p, float t) {
    vec2 g = vec2(0.0);
    g.x += cos(p.x * 0.33 + t * 0.62) * 0.12 * 0.33;
    float a2 = p.y * 0.41 - t * 0.50 + p.x * 0.12;
    g.x += cos(a2) * 0.09 * 0.12;
    g.y += cos(a2) * 0.09 * 0.41;
    float a3 = (p.x + p.y) * 0.75 + t * 1.00;
    g += cos(a3) * 0.035 * vec2(0.75, 0.75);
    float a4 = p.x * 1.70 - p.y * 0.90 + t * 1.60;
    g.x += cos(a4) * 0.014 * 1.70;
    g.y -= cos(a4) * 0.014 * 0.90;
    float a5 = p.x * 0.11 + p.y * 0.90 + t * 0.35;
    g.x += cos(a5) * 0.05 * 0.11;
    g.y += cos(a5) * 0.05 * 0.90;
    return g;
  }

  vec3 skyColor(vec3 d) {
    float y = clamp(d.y, 0.0, 1.0);
    float h = pow(1.0 - y, 2.6);
    vec3 col = mix(uZenithColor, uHorizonColor, h);
    float md = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(md, 64.0) * 0.62 * uSunIntensity;
    col += uSunColor * pow(md, 8.0) * 0.12 * uSunIntensity;
    return col;
  }

  void main() {
    vec2 g = waveGrad(vXZ, uTime);
    float rippleGlow = 0.0;

    for (int i = 0; i < RIPPLE_SLOTS; i++) {
      vec4 rp = uRipples[i];
      float age = uTime - rp.z;
      if (age > 0.0 && age < 8.0 && rp.w > 0.001) {
        vec2 delta = vXZ - rp.xy;
        float r = length(delta);
        float speed = 1.55;
        float radius = age * speed;
        float width = 0.55 + age * 0.20;
        float env = exp(-age * 0.55) * rp.w;
        float front = exp(-pow((r - radius) / width, 2.0));
        float k = 5.0;
        float phase = (r - radius) * k;
        float wave = sin(phase) * front * env;
        vec2 dir = delta / max(r, 0.001);
        g += dir * cos(phase) * k * front * env * 0.075;
        rippleGlow += front * env * 0.9 + max(wave, 0.0) * env * 0.25;
      }
    }

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 V = normalize(uCameraPos - vWorldPos);
    float ndv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndv, 5.0);

    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.03;
    R = normalize(R);

    vec3 sky = skyColor(R);
    vec3 deep = uDeepColor * (0.72 + 0.38 * noise(vXZ * 0.35 + uTime * 0.04));

    // 明るい水面のコースティック風のゆらぎ
    float caustic = pow(max(0.0, sin(vXZ.x * 0.85 + uTime * 0.8 + sin(vXZ.y * 0.5)) * sin(vXZ.y * 0.75 - uTime * 0.6)), 4.0);
    deep += vec3(0.50, 0.88, 0.94) * caustic * 0.10;

    vec3 col = mix(deep, sky, clamp(fresnel * 1.10 + 0.09, 0.0, 1.0));

    // 太陽の道（スペキュラ＋きらめき）
    float md = max(dot(R, normalize(uSunDir)), 0.0);
    float sparkle = 0.70 + 0.65 * noise(vXZ * 2.4 + vec2(uTime * 0.20, -uTime * 0.15));
    float spec = pow(md, 420.0) * 3.0 + pow(md, 90.0) * 0.46 + pow(md, 18.0) * 0.10;
    col += uSunColor * spec * sparkle * uSunIntensity;

    // 波紋のハイライト
    col += mix(uSunColor, vec3(0.72, 0.95, 1.0), 0.35) * rippleGlow * (0.42 + 0.62 * uSunIntensity);

    // 白いきらめき
    float glint = smoothstep(0.982, 1.0, noise(vXZ * 4.6 + vec2(uTime * 0.31, uTime * 0.19)));
    col += uSunColor * glint * (0.35 + 0.35 * uSunIntensity);

    // 遠景を地平線に溶かす
    float dist = length(vWorldPos.xz - uCameraPos.xz);
    float fog = smoothstep(120.0, 300.0, dist);
    col = mix(col, uHorizonColor * 0.72, fog * 0.92);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const motesVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSeed;
  attribute float aSize;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    vec3 p = position;
    p.y = mod(p.y + uTime * (0.14 + aSeed * 0.20) + 18.0, 18.0) - 1.0;
    p.x += sin(uTime * 0.25 + aSeed * 37.0) * 0.8;
    p.z += cos(uTime * 0.19 + aSeed * 29.0) * 0.6;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * (140.0 / max(-mv.z, 0.1)) * uPixelRatio, 1.0, 10.0 * uPixelRatio);
    float distFade = smoothstep(52.0, 5.0, -mv.z);
    float nearFade = smoothstep(1.0, 5.0, -mv.z);
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.2 + aSeed * 2.2) + aSeed * 40.0);
    vAlpha = distFade * nearFade * (0.24 + 0.46 * aSeed) * twinkle;
    vSeed = aSeed;
  }
`;

const motesFragment = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float core = smoothstep(1.0, 0.0, d);
    vec3 col = mix(vec3(1.0, 0.92, 0.72), vec3(0.80, 0.96, 1.0), vSeed);
    gl_FragColor = vec4(col, vAlpha * core * core);
  }
`;

function createMotes() {
  const count = 1000;
  const rnd = mulberry32(20261223);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rnd() - 0.5) * 54;
    positions[i * 3 + 1] = rnd() * 18 - 1;
    positions[i * 3 + 2] = -42 + rnd() * 52;
    seeds[i] = rnd();
    sizes[i] = 0.55 + rnd() * 1.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: motesVertex,
    fragmentShader: motesFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

export class BrightSeaScene {
  constructor({ novaCues = [] } = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1500);
    this.camera.position.set(0, 2.3, 10.5);
    this.camera.lookAt(0, 4.8, -30);

    this.sunDir = new THREE.Vector3(0.2, 0.35, -1).normalize();
    this.sunColor = new THREE.Color(1.0, 0.94, 0.78);
    this.zenith = new THREE.Color(0.12, 0.45, 0.86);
    this.horizon = new THREE.Color(0.9, 0.96, 1.0);
    this.deep = new THREE.Color(0.03, 0.38, 0.48);

    // 空
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir.clone() },
        uSunColor: { value: this.sunColor.clone() },
        uZenithColor: { value: this.zenith.clone() },
        uHorizonColor: { value: this.horizon.clone() },
        uSunGlow: { value: 1.0 },
        uStars: { value: 0.0 },
      },
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // 太陽
    const sunMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunColor: { value: this.sunColor.clone() },
        uSunIntensity: { value: 1.0 },
      },
      vertexShader: sunVertex,
      fragmentShader: sunFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunMat);
    this.sun.scale.setScalar(18);
    this.sun.frustumCulled = false;
    this.scene.add(this.sun);

    // 水面
    const waterGeo = new THREE.PlaneGeometry(620, 620, 160, 160);
    waterGeo.rotateX(-Math.PI / 2);
    const rippleUniforms = Array.from({ length: RIPPLE_SLOTS }, () => new THREE.Vector4(0, 0, -999, 0));
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uSunDir: { value: this.sunDir.clone() },
        uSunColor: { value: this.sunColor.clone() },
        uSunIntensity: { value: 1.0 },
        uDeepColor: { value: this.deep.clone() },
        uZenithColor: { value: this.zenith.clone() },
        uHorizonColor: { value: this.horizon.clone() },
        uRipples: { value: rippleUniforms },
      },
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
    });
    this.water = new THREE.Mesh(waterGeo, this.waterMat);
    this.water.frustumCulled = false;
    this.scene.add(this.water);

    // 光の粒
    this.motes = createMotes();
    this.scene.add(this.motes);

    // NOVA シルエット（キューごとに1メッシュ）
    const paletteByType = {
      // 夜色のシルエットに、種類ごとの差し色を加える
      mendako: { color: 0x2a2c78, belly: 0x6c4da6, accent: 0xff8fb2, rimColor: 0xffe7c6 },
      turtle:  { color: 0x155e5b, belly: 0x2f917c, accent: 0xffd27a, rimColor: 0xfff0c8 },
      otter:   { color: 0x573128, belly: 0xd9a97c, accent: 0xffa88c, rimColor: 0xfff0cc },
    };
    this.nova = novaCues.map((cue, i) => {
      const pal = paletteByType[cue.type] || paletteByType.mendako;
      const mesh = createNovaSilhouette(cue.type, { ...pal, opacity: 0 });
      this.scene.add(mesh);
      return { cue, mesh, index: i };
    });

    this._tmpLook = new THREE.Vector3();
    this._tmpColor = new THREE.Color();
  }

  setPixelRatio(ratio) {
    this.motes.material.uniforms.uPixelRatio.value = ratio;
  }

  update(t, { sectionId = 'verse2A', section = null, activeRipples = [] } = {}) {
    const cam = this.camera;
    const pal = paletteAt(t);
    const sStart = section?.start ?? 106.17;
    const sEnd = section?.end ?? 112;
    const k = smoothstep(sStart, sEnd, t);

    // パレットを uniform へ反映
    this.sunDir.set(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]).normalize();
    this.sunColor.setRGB(pal.sun[0], pal.sun[1], pal.sun[2]);
    this.zenith.setRGB(pal.zenith[0], pal.zenith[1], pal.zenith[2]);
    this.horizon.setRGB(pal.horizon[0], pal.horizon[1], pal.horizon[2]);
    this.deep.setRGB(pal.deep[0], pal.deep[1], pal.deep[2]);

    const skyU = this.sky.material.uniforms;
    skyU.uTime.value = t;
    skyU.uSunDir.value.copy(this.sunDir);
    skyU.uSunColor.value.copy(this.sunColor);
    skyU.uZenithColor.value.copy(this.zenith);
    skyU.uHorizonColor.value.copy(this.horizon);
    skyU.uSunGlow.value = pal.glow;
    skyU.uStars.value = pal.stars;

    const sunU = this.sun.material.uniforms;
    sunU.uSunColor.value.copy(this.sunColor);
    sunU.uSunIntensity.value = pal.sunIntensity;

    // カメラワーク（2番〜ラスサビで少しずつ寄り引き・見上げを変える）
    if (sectionId === 'interlude2' || sectionId === 'verse2A') {
      cam.position.set(Math.sin(t * 0.20) * 0.42, 2.35 + 0.12 * Math.sin(t * 0.17), 10.4 - 1.1 * k);
      this._tmpLook.set(0.2 * Math.sin(t * 0.15), 5.0, -30);
    } else if (sectionId === 'verse2B') {
      cam.position.set(Math.sin(t * 0.17) * 0.55, 2.25 + 0.15 * Math.sin(t * 0.13 + 1.0), 10.2 - 2.0 * k);
      this._tmpLook.set(0.35 * Math.sin(t * 0.12), 4.5, -30);
    } else if (sectionId === 'chorus2') {
      cam.position.set(Math.sin(t * 0.21) * 0.48, 2.15 + 0.38 * k, 10.3 - 1.7 * k);
      this._tmpLook.set(0.2 * Math.sin(t * 0.16), 5.3 + 0.5 * Math.sin(t * 0.18), -30);
    } else if (sectionId === 'bridge') {
      cam.position.set(Math.sin(t * 0.16) * 0.35, 2.55 + 0.15 * k, 10.4 + 0.8 * k);
      this._tmpLook.set(0, 6.1, -30);
    } else if (sectionId === 'lastChorus') {
      cam.position.set(Math.sin(t * 0.19) * 0.46, 2.25 + 0.42 * k, 10.6 - 2.2 * k);
      this._tmpLook.set(0.15 * Math.sin(t * 0.14), 5.6 + 0.5 * Math.sin(t * 0.16), -30);
    } else {
      // finalOutro
      cam.position.set(Math.sin(t * 0.14) * 0.30, 2.55 + 0.55 * k, 10.4 + 3.0 * k);
      this._tmpLook.set(0, 5.3, -30);
    }
    cam.lookAt(this._tmpLook);
    cam.rotateZ(Math.sin(t * 0.18) * 0.0035);
    cam.updateMatrixWorld();

    this.sun.position.copy(this.sunDir).multiplyScalar(120);
    this.sun.quaternion.copy(cam.quaternion);

    const waterU = this.waterMat.uniforms;
    waterU.uTime.value = t;
    waterU.uCameraPos.value.copy(cam.position);
    waterU.uSunDir.value.copy(this.sunDir);
    waterU.uSunColor.value.copy(this.sunColor);
    waterU.uSunIntensity.value = pal.sunIntensity;
    waterU.uDeepColor.value.copy(this.deep);
    waterU.uZenithColor.value.copy(this.zenith);
    waterU.uHorizonColor.value.copy(this.horizon);

    for (let i = 0; i < RIPPLE_SLOTS; i++) {
      const r = activeRipples[i];
      if (r) waterU.uRipples.value[i].set(r.x, r.z, r.startTime, r.amp);
      else waterU.uRipples.value[i].set(0, 0, -999, 0);
    }

    const motesU = this.motes.material.uniforms;
    motesU.uTime.value = t;

    // NOVA シルエットの配置・フェード
    for (const item of this.nova) {
      const { cue, mesh, index } = item;
      const active = t >= cue.start - 0.35 && t <= cue.end + 0.35;
      if (!active) {
        mesh.visible = false;
        continue;
      }
      const p = clamp01((t - cue.start) / Math.max(0.01, cue.end - cue.start));
      const fadeIn = smoothstep(0, 0.95, t - cue.start);
      const fadeOut = 1 - smoothstep(cue.end - 0.95, cue.end, t);
      const opacity = cue.opacity * Math.min(fadeIn, fadeOut);
      if (opacity <= 0.002) {
        mesh.visible = false;
        continue;
      }
      const x = cue.x + cue.driftX * p + Math.sin(t * 0.23 + index * 1.7) * 0.18;
      const y = cue.y + cue.driftY * p + Math.sin(t * 0.58 + index * 1.3) * cue.bob;
      const z = cue.z;
      mesh.position.set(x, y, z);
      mesh.rotation.set(0, 0, cue.rot + Math.sin(t * 0.32 + index * 0.9) * 0.035);
      mesh.scale.set(cue.scale, cue.scale, 1);
      updateNovaSilhouette(mesh, { time: t + index * 7.3, opacity });
      mesh.visible = true;
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
