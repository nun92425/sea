import * as THREE from 'three';

// NOVA（ゆらぎゆら公式マスコット）のメンダコ・ウミガメ・ラッコを
// クジラと同じ SDF シルエット手法で描く。3Dモデルや外部画像は使わない。
const TYPE_CODE = { mendako: 0, turtle: 1, otter: 2 };

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uOpacity;
  uniform float uType;
  uniform vec3 uColor;
  uniform vec3 uBellyColor;
  uniform vec3 uAccentColor;
  uniform vec3 uRimColor;

  varying vec2 vUv;

  vec2 rot(vec2 p, float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c) * p;
  }

  float sdEllipse(vec2 p, vec2 r) {
    float k0 = length(p / r);
    float k1 = length(p / (r * r));
    return k0 * (k0 - 1.0) / max(k1, 1e-4);
  }

  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  // メンダコ: 丸い頭、左右の耳状のヒレ、短い足
  float sdMendako(vec2 p, float t) {
    p.y -= 0.04;
    float finSway = 0.09 * sin(t * 1.7);
    vec2 pfL = rot(p - vec2(-0.40, 0.42), 0.55 + finSway);
    vec2 pfR = rot(p - vec2( 0.40, 0.42), -0.55 - finSway);
    float fins = min(sdEllipse(pfL, vec2(0.25, 0.105)), sdEllipse(pfR, vec2(0.25, 0.105)));

    float d = sdEllipse(p - vec2(0.0, 0.08), vec2(0.50, 0.42));
    d = smin(d, fins, 0.08);
    d = smin(d, sdEllipse(p - vec2(0.0, -0.24), vec2(0.40, 0.20)), 0.10);

    for (int i = 0; i < 5; i++) {
      float fi = float(i) - 2.0;
      float sway = sin(t * 1.9 + fi * 1.3 + p.y * 1.8) * 0.035;
      vec2 pt = p - vec2(fi * 0.16 + sway * (0.5 + abs(fi) * 0.2), -0.44);
      float tent = sdEllipse(rot(pt, fi * 0.16), vec2(0.075, 0.17));
      d = smin(d, tent, 0.05);
    }
    return d;
  }

  // ウミガメ: 甲羅・頭・前後のヒレ・尾（真上から見たシルエット）
  float sdTurtle(vec2 p, float t) {
    float flap = 0.17 * sin(t * 2.3);
    float d = sdEllipse(p - vec2(-0.05, 0.0), vec2(0.50, 0.38));
    // 頭
    d = smin(d, sdEllipse(rot(p - vec2(0.62, 0.0), 0.06), vec2(0.19, 0.145)), 0.07);
    // 前ヒレ（左右）
    vec2 pfl = p - vec2(0.27, 0.43);
    float fl = sdEllipse(rot(pfl, -0.62 + flap), vec2(0.31, 0.095));
    vec2 pfr = p - vec2(0.27, -0.43);
    float fr = sdEllipse(rot(pfr, 0.62 - flap), vec2(0.31, 0.095));
    d = smin(d, min(fl, fr), 0.06);
    // 後ヒレ（左右）
    vec2 prl = p - vec2(-0.43, 0.27);
    float rl = sdEllipse(rot(prl, -2.35 + flap * 0.25), vec2(0.19, 0.07));
    vec2 prr = p - vec2(-0.43, -0.27);
    float rr = sdEllipse(rot(prr, 2.35 - flap * 0.25), vec2(0.19, 0.07));
    d = smin(d, min(rl, rr), 0.05);
    // 尾
    d = smin(d, sdEllipse(p - vec2(-0.61, 0.0), vec2(0.13, 0.045)), 0.04);
    return d;
  }

  // ラッコ: 仰向けに浮かび、貝を胸に抱える姿（横向きのシルエット）
  // 左に頭、右に後ろ足、お腹の上に貝と前足。
  float sdOtter(vec2 p, float t) {
    p = rot(p, -0.035);
    p.y -= 0.018 * sin(t * 1.4);
    float sway = sin(t * 1.5) * 0.05;

    // 胴体
    float d = sdEllipse(p - vec2(0.10, -0.06), vec2(0.50, 0.29));
    // 頭
    d = smin(d, sdEllipse(p - vec2(-0.46, 0.06), vec2(0.25, 0.235)), 0.10);
    // マズル（口元）
    d = smin(d, sdEllipse(p - vec2(-0.60, -0.06), vec2(0.145, 0.105)), 0.06);
    // 耳
    d = smin(d, sdEllipse(p - vec2(-0.535, 0.275), vec2(0.072, 0.078)), 0.035);
    d = smin(d, sdEllipse(p - vec2(-0.315, 0.285), vec2(0.068, 0.074)), 0.035);
    // 胸の前足（貝を抱える）
    float pawL = sdEllipse(rot(p - vec2(-0.115, 0.165 + sway * 0.3), 0.55), vec2(0.145, 0.082));
    float pawR = sdEllipse(rot(p - vec2(0.225, 0.165 - sway * 0.3), -0.55), vec2(0.145, 0.082));
    d = smin(d, min(pawL, pawR), 0.045);
    // 後ろ足（右へ伸ばす）
    vec2 q1 = p - vec2(0.575, 0.155);
    float flipperU = sdEllipse(rot(q1, -0.52 + sway * 0.5), vec2(0.225, 0.090));
    vec2 q2 = p - vec2(0.565, -0.255);
    float flipperL = sdEllipse(rot(q2, 0.46 - sway * 0.5), vec2(0.215, 0.088));
    d = smin(d, min(flipperU, flipperL), 0.055);
    // 尾
    d = smin(d, sdEllipse(p - vec2(0.50, -0.055), vec2(0.145, 0.060)), 0.05);
    return d;
  }

  float sdSeg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    if (uOpacity < 0.001) discard;
    vec2 p = vUv * 2.0 - 1.0;

    float d;
    float eyeD = 1e9;
    float shellD = 1e9;

    if (uType < 0.5) {
      d = sdMendako(p, uTime);
      eyeD = min(length(p - vec2(-0.17, 0.12)), length(p - vec2(0.17, 0.12)));
    } else if (uType < 1.5) {
      d = sdTurtle(p, uTime);
      eyeD = length(p - vec2(0.67, 0.04));
      shellD = sdEllipse(p - vec2(-0.05, 0.0), vec2(0.50, 0.38));
    } else {
      d = sdOtter(p, uTime);
      eyeD = min(length(p - vec2(-0.545, 0.115)), length(p - vec2(-0.365, 0.140)));
    }

    float fill = smoothstep(0.016, -0.016, d);
    float alpha = fill * uOpacity;
    float whisker = 0.0;
    if (uType > 1.5) {
      vec2 wp = rot(p, -0.035);
      float wd = 1e9;
      wd = min(wd, sdSeg(wp, vec2(-0.655, -0.020), vec2(-0.865, 0.030)));
      wd = min(wd, sdSeg(wp, vec2(-0.675, -0.070), vec2(-0.895, -0.075)));
      wd = min(wd, sdSeg(wp, vec2(-0.655, -0.120), vec2(-0.850, -0.185)));
      wd = min(wd, sdSeg(wp, vec2(-0.445, -0.020), vec2(-0.285, 0.010)));
      wd = min(wd, sdSeg(wp, vec2(-0.455, -0.085), vec2(-0.300, -0.115)));
      whisker = (1.0 - smoothstep(0.008, 0.024, wd)) * (1.0 - fill) * uOpacity * 0.72;
    }
    if (alpha < 0.002 && whisker < 0.002) discard;

    float rim = smoothstep(-0.070, 0.0, d) * fill;
    float light = smoothstep(-0.25, 0.8, p.y) * 0.55 + 0.25;

    vec3 col = uColor;
    col = mix(col, uBellyColor, smoothstep(0.18, -0.62, p.y) * 0.48);
    col += uAccentColor * 0.10 * smoothstep(-0.25, 0.85, p.y);
    col += uColor * 0.16 * smoothstep(-0.35, 0.8, p.y);
    col += uRimColor * rim * (0.35 + light * 0.74);

    // 種類ごとの色味（シルエットを保ちながらアクセントを追加）
    if (uType < 0.5) {
      // メンダコ: 耳ヒレ・足先をアクセントカラーに、頬に淡い色
      float finTint = smoothstep(0.24, 0.42, abs(p.x)) * smoothstep(0.24, 0.42, p.y);
      float tipTint = smoothstep(-0.22, -0.46, p.y);
      col = mix(col, uAccentColor, finTint * 0.46);
      col = mix(col, uAccentColor, tipTint * 0.52);
      float cheek = smoothstep(0.125, 0.02, length(vec2(abs(p.x) - 0.265, p.y + 0.015)));
      col = mix(col, uAccentColor, cheek * 0.42);
    } else if (uType < 1.5) {
      // ウミガメ: 甲羅は深い青緑、頭・ヒレは明るい翡翠色
      float shellFill = smoothstep(0.03, -0.06, shellD);
      col = mix(col, uBellyColor, (1.0 - shellFill) * 0.50);
      col = mix(col, mix(uColor, uBellyColor, 0.32), shellFill * 0.56);
    } else {
      // ラッコ: マズルとお腹を明るく、耳にアクセントカラー
      vec2 op = rot(p, -0.035);
      float muzzle = smoothstep(0.19, 0.05, length((op - vec2(-0.585, -0.045)) * vec2(0.85, 1.12)));
      col = mix(col, uBellyColor, muzzle * 0.58);
      float bellyTint = smoothstep(0.30, 0.0, length((op - vec2(0.02, -0.08)) * vec2(0.62, 1.25)));
      col = mix(col, uBellyColor, bellyTint * 0.24);
      float earL = smoothstep(0.078, 0.020, length(op - vec2(-0.535, 0.275)));
      float earR = smoothstep(0.074, 0.020, length(op - vec2(-0.315, 0.285)));
      col = mix(col, uAccentColor, max(earL, earR) * 0.46);
    }

    // 目（シルエット内の小さな光）
    float eye = smoothstep(0.045, 0.020, eyeD);
    col = mix(col, uRimColor * 1.15 + vec3(0.08), eye * 0.92);

    // ウミガメの甲羅模様（アクセントカラーで色づけ）
    if (uType > 0.5 && uType < 1.5) {
      float insideShell = smoothstep(0.0, -0.10, shellD);
      float rimLine = smoothstep(0.055, 0.0, abs(shellD + 0.10));
      col = mix(col, uAccentColor, rimLine * insideShell * 0.42);
      vec2 sp = p - vec2(-0.05, 0.0);
      float scute = abs(sin(sp.x * 17.0) * sin(sp.y * 15.0));
      float scuteLine = smoothstep(0.72, 1.0, scute);
      col = mix(col, mix(uAccentColor, uRimColor, 0.35), scuteLine * insideShell * 0.42);
      float shellGlow = smoothstep(0.46, 0.0, length(sp * vec2(0.85, 1.05)));
      col += uAccentColor * shellGlow * insideShell * 0.07;
    }

    // ラッコの鼻・貝（胸に抱えたホタテ貝）
    if (uType > 1.5) {
      vec2 pp = rot(p, -0.035);
      float noseD = length((pp - vec2(-0.585, -0.060)) * vec2(1.0, 1.35));
      float nose = smoothstep(0.052, 0.026, noseD);
      col = mix(col, mix(uColor * 0.35, vec3(0.05, 0.025, 0.02), 0.55), nose * 0.88);

      vec2 sp = pp - vec2(0.055, 0.135);
      float shellR = length(sp);
      float shellMask = smoothstep(0.018, -0.022, shellR - 0.125);
      if (shellMask > 0.001) {
        float ang = atan(sp.x, sp.y - 0.015);
        float fan = smoothstep(0.55, 0.92, abs(cos(ang * 7.0)));
        vec3 shellCol = mix(uAccentColor, uBellyColor, 0.24);
        shellCol = mix(shellCol, uColor * 0.85, fan * 0.34);
        shellCol += uRimColor * fan * 0.08;
        col = mix(col, shellCol, shellMask * 0.95);
      }
    }

    float outAlpha = max(alpha, whisker);
    if (whisker > 0.002) {
      col = mix(col, uRimColor * 0.96, clamp(whisker / max(outAlpha, 0.001), 0.0, 1.0) * 0.9);
    }
    gl_FragColor = vec4(col, clamp(outAlpha, 0.0, 1.0));
  }
`;

export function createNovaSilhouette(type = 'mendako', {
  color = 0x073044,
  belly = 0x0d4a5c,
  accent = 0xff9fb8,
  rimColor = 0xfff2c8,
  opacity = 0,
} = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: opacity },
    uType: { value: TYPE_CODE[type] ?? 0 },
    uColor: { value: new THREE.Color(color) },
    uBellyColor: { value: new THREE.Color(belly) },
    uAccentColor: { value: new THREE.Color(accent) },
    uRimColor: { value: new THREE.Color(rimColor) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}

export function updateNovaSilhouette(mesh, { time, opacity } = {}) {
  const u = mesh.material.uniforms;
  if (time !== undefined) u.uTime.value = time;
  if (opacity !== undefined) u.uOpacity.value = opacity;
}
