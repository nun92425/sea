import * as THREE from 'three';

// クジラを SDF シルエットで描く。リアル3Dメッシュは使わず、
// 輪郭・尾びれの揺れ・リムライトだけで「巨大な影」として見せる。
export function createWhale({
  color = 0x06131f,
  belly = 0x0b2433,
  rimColor = 0x78cfff,
  opacity = 1,
  tailAmp = 0.09,
  depthWrite = true,
} = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: opacity },
    uTailAmp: { value: tailAmp },
    uColor: { value: new THREE.Color(color) },
    uBellyColor: { value: new THREE.Color(belly) },
    uRimColor: { value: new THREE.Color(rimColor) },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uTailAmp;
      uniform vec3 uColor;
      uniform vec3 uBellyColor;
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

      float sdWhale(vec2 p, float t, float tailAmp) {
        // 尾びれ側を大きく、胴体側を小さく揺らす
        float tail = clamp((-p.x - 0.05) / 0.85, 0.0, 1.0);
        p.y += sin(t * 1.7 + p.x * 2.4) * tailAmp * tail;
        // 胴体のうねり
        p.y += sin(t * 1.15 + p.x * 3.2) * 0.012;

        float d = sdEllipse(p - vec2(0.02, 0.0), vec2(0.52, 0.30));
        d = smin(d, sdEllipse(p - vec2(0.40, 0.0), vec2(0.30, 0.27)), 0.09);
        d = smin(d, sdEllipse(p - vec2(-0.48, 0.0), vec2(0.27, 0.115)), 0.08);

        // 尾びれ（上下のローブ）
        vec2 pt = rot(p - vec2(-0.77, 0.16), -0.34);
        vec2 pb = rot(p - vec2(-0.77, -0.16), 0.34);
        float flukes = min(sdEllipse(pt, vec2(0.24, 0.065)), sdEllipse(pb, vec2(0.24, 0.065)));
        d = smin(d, flukes, 0.07);

        // 背びれ
        vec2 pd = rot(p - vec2(-0.12, 0.28), 0.52);
        d = smin(d, sdEllipse(pd, vec2(0.12, 0.048)), 0.05);

        // 胸びれ
        vec2 pf = rot(p - vec2(0.14, -0.25), -0.58);
        d = smin(d, sdEllipse(pf, vec2(0.19, 0.052)), 0.05);

        return d;
      }

      void main() {
        if (uOpacity < 0.001) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float d = sdWhale(p, uTime, uTailAmp);
        float fill = smoothstep(0.014, -0.014, d);
        float alpha = fill * uOpacity;
        if (alpha < 0.002) discard;

        float rim = smoothstep(-0.055, 0.0, d) * fill;
        float light = smoothstep(-0.35, 0.55, p.y) * 0.65 + smoothstep(-0.8, 0.8, p.x) * 0.18;
        float shade = 0.72 + 0.45 * smoothstep(-0.45, 0.38, p.y);

        vec3 col = mix(uColor, uBellyColor, smoothstep(0.0, -0.30, p.y) * 0.45) * shade;
        col += uRimColor * rim * (0.12 + light * 0.42) * 0.72;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  return mesh;
}

export function updateWhale(mesh, { time, opacity, tailAmp } = {}) {
  const u = mesh.material.uniforms;
  if (time !== undefined) u.uTime.value = time;
  if (opacity !== undefined) u.uOpacity.value = opacity;
  if (tailAmp !== undefined) u.uTailAmp.value = tailAmp;
}
