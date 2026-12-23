import * as THREE from 'three';
import { createWhale, updateWhale } from './whale.js';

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
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uMoonGlow;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;

    float h = pow(clamp(1.0 - max(y, 0.0), 0.0, 1.0), 3.0);
    vec3 col = mix(uZenithColor, uHorizonColor, h);
    col = mix(col, vec3(0.003, 0.010, 0.024), smoothstep(0.0, -0.22, y));

    // 月のハロー
    float md = max(dot(dir, normalize(uMoonDir)), 0.0);
    col += uMoonColor * pow(md, 160.0) * 0.42 * uMoonGlow;
    col += uMoonColor * pow(md, 12.0) * 0.065 * uMoonGlow;
    col += uMoonColor * pow(md, 3.0) * 0.018 * uMoonGlow;

    // 星空（球面グリッド）
    vec2 sph = vec2(atan(dir.z, dir.x), asin(clamp(y, -1.0, 1.0)));
    vec2 grid = sph * vec2(90.0, 45.0);
    vec2 id = floor(grid);
    vec2 f = fract(grid) - 0.5;
    float rnd = hash21(id);
    vec2 off = (vec2(hash21(id + 17.0), hash21(id + 43.0)) - 0.5) * 0.7;
    float star = step(0.978, rnd) * smoothstep(0.075, 0.0, length(f - off));
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + rnd * 3.0) + rnd * 40.0);
    col += vec3(0.72, 0.86, 1.0) * star * twinkle * 1.9 * smoothstep(-0.02, 0.18, y);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const moonVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const moonFragment = /* glsl */ `
  precision highp float;
  uniform float uPhase;
  uniform float uIntensity;
  uniform vec3 uMoonColor;
  varying vec2 vUv;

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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + 13.1;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float disk = smoothstep(1.0, 0.985, r);

    // 満ち欠け: uPhase 0=新月, 0.5=半月, 1=満月
    float term = cos(clamp(uPhase, 0.0, 1.0) * 3.14159265) * sqrt(max(0.0, 1.0 - p.y * p.y));
    float lit = smoothstep(term - 0.015, term + 0.015, p.x);

    // 月面のクレーター風のムラ
    float n = fbm(p * 3.2 + 4.0);
    float maria = smoothstep(0.48, 0.68, fbm(p * 2.1 + 11.0));
    float surface = 0.78 + 0.22 * n - 0.16 * maria;

    float halo = exp(-max(r - 1.0, 0.0) * 6.0) * 0.20
               + exp(-max(r - 1.0, 0.0) * 22.0) * 0.34;

    float a = disk * lit + (1.0 - disk) * halo * smoothstep(2.8, 1.0, r);
    vec3 col = uMoonColor * surface * disk * lit * 1.22 * uIntensity;
    col += uMoonColor * halo * 0.18 * uIntensity * (1.0 - disk);

    gl_FragColor = vec4(col, a);
  }
`;

const waterVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vXZ;

  float waveHeight(vec2 p, float t) {
    float h = 0.0;
    h += sin(p.x * 0.33 + t * 0.62) * 0.13;
    h += sin(p.y * 0.41 - t * 0.50 + p.x * 0.12) * 0.10;
    h += sin((p.x + p.y) * 0.75 + t * 1.00) * 0.035;
    h += sin(p.x * 1.70 - p.y * 0.90 + t * 1.60) * 0.012;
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
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uMoonIntensity;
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
    g.x += cos(p.x * 0.33 + t * 0.62) * 0.13 * 0.33;
    float a2 = p.y * 0.41 - t * 0.50 + p.x * 0.12;
    g.x += cos(a2) * 0.10 * 0.12;
    g.y += cos(a2) * 0.10 * 0.41;
    float a3 = (p.x + p.y) * 0.75 + t * 1.00;
    g += cos(a3) * 0.035 * vec2(0.75, 0.75);
    float a4 = p.x * 1.70 - p.y * 0.90 + t * 1.60;
    g.x += cos(a4) * 0.012 * 1.70;
    g.y -= cos(a4) * 0.012 * 0.90;
    float a5 = p.x * 0.11 + p.y * 0.90 + t * 0.35;
    g.x += cos(a5) * 0.05 * 0.11;
    g.y += cos(a5) * 0.05 * 0.90;
    return g;
  }

  vec3 skyColor(vec3 d) {
    float y = clamp(d.y, 0.0, 1.0);
    float h = pow(1.0 - y, 3.0);
    vec3 col = mix(uZenithColor, uHorizonColor, h);
    float md = max(dot(d, normalize(uMoonDir)), 0.0);
    col += uMoonColor * pow(md, 64.0) * 0.55 * uMoonIntensity;
    col += uMoonColor * pow(md, 8.0) * 0.10 * uMoonIntensity;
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
    R.y = abs(R.y) + 0.02;
    R = normalize(R);

    vec3 sky = skyColor(R);
    vec3 deep = uDeepColor * (0.75 + 0.35 * noise(vXZ * 0.35 + uTime * 0.03));
    vec3 col = mix(deep, sky, clamp(fresnel * 1.2 + 0.06, 0.0, 1.0));

    // 月の道（スペキュラ＋きらめき）
    float md = max(dot(R, normalize(uMoonDir)), 0.0);
    float sparkle = 0.72 + 0.62 * noise(vXZ * 2.6 + vec2(uTime * 0.17, -uTime * 0.13));
    float spec = pow(md, 380.0) * 2.7 + pow(md, 70.0) * 0.34 + pow(md, 16.0) * 0.06;
    col += uMoonColor * spec * sparkle * uMoonIntensity;

    // 波紋のハイライト
    col += mix(uMoonColor, vec3(0.65, 0.90, 1.0), 0.35) * rippleGlow * (0.35 + 0.55 * uMoonIntensity);

    // 遠景を地平線に溶かす
    float dist = length(vWorldPos.xz - uCameraPos.xz);
    float fog = smoothstep(130.0, 290.0, dist);
    col = mix(col, uHorizonColor * 0.72, fog);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const splashVertex = /* glsl */ `
  uniform float uAge;
  uniform float uPixelRatio;
  attribute vec3 aVelocity;
  attribute float aSeed;
  attribute float aSize;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    float age = max(uAge, 0.0);
    vec3 p = position + aVelocity * age + vec3(0.0, -3.2, 0.0) * age * age;
    p.x += sin(age * 1.7 + aSeed * 19.0) * 0.35 * min(age, 1.5);
    p.z += cos(age * 1.3 + aSeed * 23.0) * 0.25 * min(age, 1.5);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float life = smoothstep(4.2, 0.0, age) * smoothstep(-0.05, 0.12, uAge);
    vAlpha = life;
    vSeed = aSeed;
    gl_PointSize = clamp(aSize * (92.0 / max(-mv.z, 0.1)) * uPixelRatio, 1.0, 9.0 * uPixelRatio);
  }
`;

const splashFragment = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float core = smoothstep(1.0, 0.0, d);
    float glow = pow(core, 3.0);
    vec3 col = mix(vec3(0.72, 0.92, 1.0), vec3(1.0, 0.98, 0.90), 0.35 + 0.4 * vSeed);
    gl_FragColor = vec4(col * (0.55 + 0.65 * glow), vAlpha * (0.12 * core + 0.50 * glow));
  }
`;

function createSplash() {
  const count = 700;
  const rnd = mulberry32(20261221);
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const rad = Math.pow(rnd(), 0.65) * 3.0;
    const x = Math.cos(a) * rad;
    const z = -7.5 + Math.sin(a) * rad * 0.65;
    const y = 0.1 + rnd() * 0.2;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const up = 2.8 + rnd() * 9.5;
    const out = 0.5 + rnd() * 3.2;
    velocities[i * 3] = Math.cos(a) * out + (rnd() - 0.5) * 0.6;
    velocities[i * 3 + 1] = up;
    velocities[i * 3 + 2] = Math.sin(a) * out * 0.5 + (rnd() - 0.5) * 0.5;
    seeds[i] = rnd();
    sizes[i] = 0.7 + rnd() * 2.2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAge: { value: -1 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: splashVertex,
    fragmentShader: splashFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  return points;
}

export class OceanScene {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1500);
    this.camera.position.set(0, 1.5, 9);
    this.camera.lookAt(0, 5.0, -28);

    this.moonDir = new THREE.Vector3(0.0, 0.22, -1.0).normalize();
    this.moonColor = new THREE.Color(0.82, 0.92, 1.0);
    this.zenith = new THREE.Color(0.008, 0.020, 0.055);
    this.horizon = new THREE.Color(0.035, 0.090, 0.155);
    this.deep = new THREE.Color(0.006, 0.022, 0.052);

    // 空
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMoonDir: { value: this.moonDir.clone() },
        uMoonColor: { value: this.moonColor.clone() },
        uMoonGlow: { value: 1.0 },
        uZenithColor: { value: this.zenith.clone() },
        uHorizonColor: { value: this.horizon.clone() },
      },
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // 月
    const moonMat = new THREE.ShaderMaterial({
      uniforms: {
        uPhase: { value: 0.2 },
        uIntensity: { value: 0.9 },
        uMoonColor: { value: this.moonColor.clone() },
      },
      vertexShader: moonVertex,
      fragmentShader: moonFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), moonMat);
    this.moon.scale.setScalar(15);
    this.moon.position.copy(this.moonDir).multiplyScalar(120);
    this.moon.frustumCulled = false;
    this.scene.add(this.moon);

    // 水面
    const waterGeo = new THREE.PlaneGeometry(620, 620, 180, 180);
    waterGeo.rotateX(-Math.PI / 2);
    const rippleUniforms = Array.from({ length: RIPPLE_SLOTS }, () => new THREE.Vector4(0, 0, -999, 0));
    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uMoonDir: { value: this.moonDir.clone() },
        uMoonColor: { value: this.moonColor.clone() },
        uMoonIntensity: { value: 0.6 },
        uDeepColor: { value: this.deep.clone() },
        uZenithColor: { value: this.zenith.clone() },
        uHorizonColor: { value: this.horizon.clone() },
        uRipples: { value: rippleUniforms },
      },
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
    });
    this.water = new THREE.Mesh(waterGeo, waterMat);
    this.water.frustumCulled = false;
    this.scene.add(this.water);

    // サビのクジラ
    this.whale = createWhale({
      color: 0x02070d,
      belly: 0x061622,
      rimColor: 0x9fdcff,
      opacity: 0,
      tailAmp: 0.10,
      depthWrite: true,
    });
    this.whale.scale.set(20, 10, 1);
    this.whale.visible = false;
    this.scene.add(this.whale);

    // 水飛沫・光の粒
    this.splash = createSplash();
    this.scene.add(this.splash);

    this._tmpLook = new THREE.Vector3();
    this._whalePos = new THREE.Vector3();
  }

  setPixelRatio(ratio) {
    this.splash.material.uniforms.uPixelRatio.value = ratio;
  }

  update(t, { sectionId = 'intro', section = null, activeRipples = [], breach = null } = {}) {
    const cam = this.camera;
    const waterU = this.water.material.uniforms;
    const skyU = this.sky.material.uniforms;
    const moonU = this.moon.material.uniforms;
    const sStart = section?.start ?? 0;
    const sEnd = section?.end ?? 12;

    // --- 月の満ち欠け ---
    let phase;
    let moonIntensity;
    let moonGlow;
    if (sectionId === 'intro') {
      phase = 0.16 + 0.06 * smoothstep(sStart, sEnd, t);
      moonIntensity = 0.74;
      moonGlow = 0.78;
    } else if (sectionId === 'verseA') {
      phase = 0.22 + 0.14 * smoothstep(sStart, sEnd, t);
      moonIntensity = 0.82;
      moonGlow = 0.86;
    } else if (sectionId === 'chorus') {
      phase = 1.0 - 0.015 * smoothstep(sStart, sEnd, t);
      moonIntensity = 1.05;
      moonGlow = 1.12;
    } else {
      // outro: 満月から欠けていく
      phase = 0.98 * (1.0 - smoothstep(sStart, sEnd, t)) + 0.06;
      moonIntensity = 0.94 - 0.48 * smoothstep(sStart, sEnd, t);
      moonGlow = 1.0 - 0.62 * smoothstep(sStart, sEnd, t);
    }

    moonU.uPhase.value = phase;
    moonU.uIntensity.value = moonIntensity;
    skyU.uTime.value = t;
    skyU.uMoonGlow.value = moonGlow;
    waterU.uTime.value = t;
    waterU.uMoonIntensity.value = 0.28 + 0.82 * phase * (moonIntensity / 1.05);
    waterU.uCameraPos.value.copy(cam.position);

    // --- 月はカメラに正対させる ---
    this.moon.quaternion.copy(cam.quaternion);

    // --- 波紋 ---
    for (let i = 0; i < RIPPLE_SLOTS; i++) {
      const r = activeRipples[i];
      if (r) waterU.uRipples.value[i].set(r.x, r.z, r.startTime, r.amp);
      else waterU.uRipples.value[i].set(0, 0, -999, 0);
    }

    // --- カメラワーク ---
    if (sectionId === 'intro') {
      const k = smoothstep(sStart, sEnd, t);
      cam.position.set(Math.sin(t * 0.25) * 0.18, 1.55 - 0.12 * k, 9.8 - 1.3 * k);
      this._tmpLook.set(0, 4.9, -28);
    } else if (sectionId === 'verseA') {
      const k = smoothstep(sStart, sEnd, t);
      cam.position.set(Math.sin(t * 0.22) * 0.32, 1.42 - 0.10 * k, 8.3 - 3.4 * k);
      this._tmpLook.set(0.15 * Math.sin(t * 0.18), 4.9, -28);
    } else if (sectionId === 'chorus') {
      const k = smoothstep(sStart, sEnd, t);
      let apex = 0;
      if (breach) {
        apex = smoothstep(breach.start, breach.apex, t) * (1.0 - smoothstep(breach.apex, breach.end, t));
      }
      cam.position.set(Math.sin(t * 0.2) * 0.28, 1.05 + 0.35 * k, 9.3 - 2.2 * k);
      this._tmpLook.set(0, 5.8 + 4.2 * apex, -28);
    } else {
      const k = smoothstep(sStart, sEnd, t);
      cam.position.set(Math.sin(t * 0.16) * 0.2, 1.55 + 0.35 * k, 8.8 + 4.8 * k);
      this._tmpLook.set(0, 5.0, -30);
    }
    cam.lookAt(this._tmpLook);
    cam.rotateZ(Math.sin(t * 0.21) * 0.004);

    // --- サビのクジラのブリーチング ---
    if (sectionId === 'chorus' && breach) {
      const { start, apex, end, splash } = breach;
      const visible = t >= start && t <= end + 0.5;
      this.whale.visible = visible;
      if (visible) {
        const pre = Math.min(1, Math.max(0, (t - start) / (apex - start)));
        const post = Math.min(1, Math.max(0, (t - apex) / (end - apex)));
        const easePre = 1 - Math.pow(1 - pre, 2.2);
        const easePost = post * post * (3 - 2 * post);
        let x, y, rot;
        if (t <= apex) {
          x = -16 + 16 * easePre;
          y = -6 + 16.5 * easePre;
          rot = 0.78 - 0.48 * easePre;
        } else {
          x = 0 + 14 * easePost;
          y = 10.5 - 15.5 * easePost;
          rot = 0.30 - 0.88 * easePost;
        }
        const fadeIn = smoothstep(start, start + 1.2, t);
        const fadeOut = 1 - smoothstep(end - 1.5, end + 0.4, t);
        const opacity = Math.min(fadeIn, fadeOut);
        this.whale.position.set(x, y, -27);
        this.whale.rotation.set(0, 0, rot);
        this.whale.scale.set(21, 10.5, 1);
        updateWhale(this.whale, { time: t, opacity, tailAmp: 0.11 });
      }
      // 水飛沫
      const age = t - splash;
      this.splash.visible = age >= 0 && age < 4.4;
      this.splash.material.uniforms.uAge.value = age;
    } else {
      this.whale.visible = false;
      this.splash.visible = false;
    }

    // アウトロ: 遠ざかるクジラの尾びれ
    if (sectionId === 'outro') {
      const fade = 1 - smoothstep(sStart + 0.55 * (sEnd - sStart), sStart + 0.95 * (sEnd - sStart), t);
      if (fade > 0.01) {
        this.whale.visible = true;
        this.whale.position.set(8.5, -1.8 - 0.8 * smoothstep(sStart, sEnd, t), -34);
        this.whale.rotation.set(0, 0, -0.62);
        this.whale.scale.set(11, 5.5, 1);
        updateWhale(this.whale, { time: t, opacity: 0.65 * fade, tailAmp: 0.08 });
      } else if (this.whale.visible) {
        this.whale.visible = false;
      }
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
