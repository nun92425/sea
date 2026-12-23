import * as THREE from 'three';
import { createWhale, updateWhale } from './whale.js';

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

const snowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSeed;
  attribute float aSize;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    vec3 p = position;
    p.y = mod(p.y - uTime * (0.12 + aSeed * 0.22) + 28.0, 28.0) - 10.0;
    p.x += sin(uTime * 0.22 + aSeed * 37.0) * 0.7;
    p.z += cos(uTime * 0.17 + aSeed * 29.0) * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * (150.0 / max(-mv.z, 0.1)) * uPixelRatio, 1.0, 10.0 * uPixelRatio);
    float distFade = smoothstep(50.0, 5.0, -mv.z);
    float nearFade = smoothstep(1.0, 6.0, -mv.z);
    vAlpha = distFade * nearFade * (0.18 + 0.42 * aSeed);
    vSeed = aSeed;
  }
`;

const snowFragment = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float core = smoothstep(1.0, 0.0, d);
    vec3 col = mix(vec3(0.55, 0.82, 1.0), vec3(0.95, 0.99, 1.0), vSeed);
    gl_FragColor = vec4(col, vAlpha * core * core);
  }
`;

const shaftVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const shaftFragment = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uSeed;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    float x = smoothstep(0.0, 0.38, vUv.x) * (1.0 - smoothstep(0.58, 1.0, vUv.x));
    float y = pow(max(1.0 - vUv.y, 0.0), 1.35);
    float shimmer = 0.72 + 0.28 * sin(uTime * 0.45 + uSeed * 9.0 + vUv.y * 7.0);
    float a = x * y * shimmer * uOpacity;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

const jellyVertex = /* glsl */ `
  varying vec2 vUv;
  varying float vDepth;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const jellyFragment = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uPhase;
  uniform float uPulse;
  uniform float uIntensity;
  uniform float uSeed;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;
  varying float vDepth;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float pulse = 0.5 + 0.5 * sin(uTime * uPulse + uPhase);
    float squash = 1.0 - 0.12 * pulse;

    vec2 q = p;
    q.y -= 0.22;
    q.y /= squash;
    vec2 br = vec2(0.52, 0.34);
    float d = length(q / br) - 1.0;

    float rimY = 0.02 + 0.035 * sin(p.x * 18.0 + uTime * 1.8 + uPhase);
    float bell = smoothstep(0.06, -0.02, d) * smoothstep(rimY - 0.035, rimY + 0.035, p.y);

    float rim = smoothstep(0.14, 0.0, abs(d)) * bell;
    float inner = smoothstep(1.0, 0.0, length(q / br));

    float tent = 0.0;
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float x0 = -0.34 + fi * 0.17;
      float sway = sin(p.y * 9.0 + uTime * 1.6 + fi * 1.7 + uSeed * 5.0)
                 * (0.05 + 0.06 * max(rimY - p.y, 0.0));
      float line = abs(p.x - x0 - sway);
      float thick = 0.012 + 0.008 * smoothstep(-0.8, 0.0, p.y);
      tent += smoothstep(thick, 0.0, line) * smoothstep(-0.95, 0.0, p.y);
    }

    float arm = abs(p.x - sin(p.y * 7.0 + uTime * 1.3 + uSeed * 3.0) * 0.08) - 0.035;
    float arms = smoothstep(0.02, 0.0, arm)
               * smoothstep(rimY - 0.02, rimY - 0.15, p.y)
               * smoothstep(-0.85, -0.1, p.y);

    float below = smoothstep(rimY + 0.02, rimY - 0.02, p.y);
    float alpha = max(bell * (0.32 + 0.50 * inner + 0.85 * rim),
                      below * (tent * 0.72 + arms * 0.50));

    vec3 col = mix(uColorA, uColorB, clamp(smoothstep(-0.2, 0.8, p.y) + 0.22 * sin(uSeed * 10.0), 0.0, 1.0));
    col *= 0.68 + 0.52 * pulse;
    col += vec3(1.0) * rim * 0.42;

    float depthFade = smoothstep(52.0, 5.0, vDepth);
    alpha *= uIntensity * (0.52 + 0.48 * pulse) * depthFade;

    gl_FragColor = vec4(col, alpha);
  }
`;

function createSnow() {
  const count = 1900;
  const rnd = mulberry32(424242);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rnd() - 0.5) * 46;
    positions[i * 3 + 1] = rnd() * 28 - 10;
    positions[i * 3 + 2] = -40 + rnd() * 50;
    seeds[i] = rnd();
    sizes[i] = 0.55 + rnd() * 1.55;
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
    vertexShader: snowVertex,
    fragmentShader: snowFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

function createShafts() {
  const group = new THREE.Group();
  const shafts = [];
  const rnd = mulberry32(777);
  const geo = new THREE.PlaneGeometry(10, 38);
  for (let i = 0; i < 7; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: rnd() },
        uOpacity: { value: 0.07 + rnd() * 0.07 },
        uColor: { value: new THREE.Color(0.25, 0.62, 0.95) },
      },
      vertexShader: shaftVertex,
      fragmentShader: shaftFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(-14 + i * 4.6 + (rnd() - 0.5) * 2, 8 + rnd() * 3, -20 - rnd() * 14);
    mesh.rotation.z = -0.24 + rnd() * 0.16;
    mesh.rotation.y = (rnd() - 0.5) * 0.3;
    mesh.frustumCulled = false;
    group.add(mesh);
    shafts.push(mesh);
  }
  return { group, shafts };
}

function createJellyfish({
  colorA = 0x54d6ff,
  colorB = 0x9a7dff,
  pulse = 1.7,
  phase = 0,
  seed = 0,
  intensity = 1,
} = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uPhase: { value: phase },
    uPulse: { value: pulse },
    uIntensity: { value: intensity },
    uSeed: { value: seed },
    uColorA: { value: new THREE.Color(colorA) },
    uColorB: { value: new THREE.Color(colorB) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: jellyVertex,
    fragmentShader: jellyFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.frustumCulled = false;
  return mesh;
}

export class DeepSeaScene {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x041521);
    this.scene.fog = new THREE.FogExp2(0x051a27, 0.028);
    this.camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 220);
    this.camera.position.set(0, 4.5, 10);
    this.camera.lookAt(0, -1, -12);

    this.snow = createSnow();
    this.scene.add(this.snow);

    const { group: shaftGroup, shafts } = createShafts();
    this.shafts = shafts;
    this.scene.add(shaftGroup);

    // クラゲ群
    this.jellies = [];
    const addJelly = (x, y, z, w, h, opts) => {
      const mesh = createJellyfish(opts);
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, 1);
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.jellies.push({ mesh, base: new THREE.Vector3(x, y, z), ...opts });
    };

    addJelly(-3.0, 1.2, -2.4, 3.4, 4.5, { colorA: 0x56d8ff, colorB: 0x9b7cff, pulse: 1.35, phase: 0.4, seed: 0.12, intensity: 0.88 });
    addJelly(3.1, 0.0, -4.2, 2.5, 3.4, { colorA: 0x6ee7ff, colorB: 0x6f8cff, pulse: 1.75, phase: 1.8, seed: 0.37, intensity: 0.78 });
    addJelly(-0.8, 3.4, -7.0, 1.9, 2.6, { colorA: 0x9c8cff, colorB: 0x5fd9ff, pulse: 2.1, phase: 2.9, seed: 0.61, intensity: 0.68 });

    const rnd = mulberry32(9090);
    for (let i = 0; i < 11; i++) {
      const x = (rnd() - 0.5) * 18;
      const y = -2.5 + rnd() * 7.5;
      const z = -10 - rnd() * 16;
      const s = 0.85 + rnd() * 1.2;
      addJelly(x, y, z, s * 1.5, s * 2.0, {
        colorA: rnd() > 0.5 ? 0x55d8ff : 0x7a9cff,
        colorB: rnd() > 0.5 ? 0x9d7bff : 0x5fe5ff,
        pulse: 1.1 + rnd() * 1.7,
        phase: rnd() * 6.28,
        seed: rnd(),
        intensity: 0.32 + rnd() * 0.28,
      });
    }

    // クジラ
    this.whale = createWhale({
      color: 0x071d2b,
      belly: 0x0d3142,
      rimColor: 0x4aa8d8,
      opacity: 0,
      tailAmp: 0.11,
      depthWrite: true,
    });
    this.whale.scale.set(16, 8, 1);
    this.whale.visible = false;
    this.scene.add(this.whale);

    this._tmpLook = new THREE.Vector3();
  }

  setPixelRatio(ratio) {
    this.snow.material.uniforms.uPixelRatio.value = ratio;
  }

  update(t, { sectionId = 'verseB', section = null, shadow = null } = {}) {
    const cam = this.camera;
    const uTime = t;
    const sStart = section?.start ?? 38;
    const sEnd = section?.end ?? 62;

    this.snow.material.uniforms.uTime.value = uTime;
    for (const s of this.shafts) s.material.uniforms.uTime.value = uTime;

    // クラゲの脈動・漂い・ビルボード
    const jellyFade = sectionId === 'preChorus' ? 1 - 0.55 * smoothstep(sStart, sEnd, t) : 1;
    for (const j of this.jellies) {
      j.mesh.material.uniforms.uTime.value = uTime;
      j.mesh.material.uniforms.uIntensity.value = (j.intensity ?? 1) * jellyFade;
      const drift = Math.sin(t * 0.28 + j.base.x * 0.7 + j.base.z * 0.3);
      j.mesh.position.set(
        j.base.x + Math.sin(t * 0.19 + j.base.y) * 0.35,
        j.base.y + drift * 0.28 + Math.sin(t * 0.11 + j.base.x) * 0.15,
        j.base.z
      );
      j.mesh.quaternion.copy(cam.quaternion);
    }

    // カメラ
    if (sectionId === 'verseB') {
      const k = smoothstep(sStart, sEnd, t);
      cam.position.set(Math.sin(t * 0.17) * 0.55, 4.8 - 4.0 * k, 10.0 - 6.2 * k);
      this._tmpLook.set(0.2 * Math.sin(t * 0.15), -0.9 - 0.3 * k, -12);
    } else {
      const k = smoothstep(sStart, sEnd, t);
      cam.position.set(Math.sin(t * 0.16) * 0.35, 0.8 + 0.25 * k, 3.8 + 1.2 * k);
      this._tmpLook.set(0, 0.2, -12);
    }
    cam.lookAt(this._tmpLook);
    cam.rotateZ(Math.sin(t * 0.19) * 0.004);

    // クジラ
    this.whale.visible = false;
    if (sectionId === 'verseB') {
      // Bメロ後半の気配（遠景）
      const fade = smoothstep(sStart + 0.52 * (sEnd - sStart), sEnd, t);
      if (fade > 0.01) {
        this.whale.visible = true;
        this.whale.position.set(-5.5, -3.5, -22);
        this.whale.rotation.set(0, 0, 0.08 * Math.sin(t * 0.6));
        this.whale.scale.set(9, 4.5, 1);
        updateWhale(this.whale, { time: t, opacity: 0.35 * fade, tailAmp: 0.08 });
      }
    } else if (sectionId === 'preChorus' && shadow) {
      const { appear, cross, end } = shadow;
      if (t >= appear - 0.5 && t <= end + 0.3) {
        const rise = smoothstep(appear, cross, t);
        const crossK = smoothstep(cross - 1.2, end, t);
        const x = -7.5 + 18.5 * crossK;
        const y = -9.5 + 10.5 * rise - 1.3 * smoothstep(cross, end, t);
        const opacity = smoothstep(appear, appear + 1.8, t) * (1 - smoothstep(end - 0.7, end + 0.25, t));
        this.whale.visible = true;
        this.whale.position.set(x, y, -16);
        this.whale.rotation.set(0, 0, 0.14 * Math.sin(t * 0.8) - 0.05 * crossK);
        this.whale.scale.set(19, 9.5, 1);
        updateWhale(this.whale, { time: t, opacity: 0.92 * opacity, tailAmp: 0.12 });
        // カメラを少しクジラの方へ
        cam.lookAt(x * 0.16, 0.4 + y * 0.08, -12);
      }
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
