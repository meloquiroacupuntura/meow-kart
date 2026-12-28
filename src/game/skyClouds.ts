import * as THREE from 'three';

/**
 * Nuvens volumosas "assadas" uma única vez em um cubemap durante o carregamento.
 * O shader pesado (Perlin + Worley + sombra própria em direção ao sol) roda só aqui;
 * na corrida o céu faz apenas uma leitura de textura por pixel.
 *
 * Canais: R = luz recebida, G = borda iluminada pelo sol, A = cobertura.
 */
const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uSun;
  uniform float uOvercast;
  varying vec3 vDir;

  vec2 hash22(vec2 p) {
    vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.xx + a.yz) * a.zy);
  }
  float perlin(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(hash22(i) * 2.0 - 1.0, f);
    float b = dot(hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
    float c = dot(hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
    float d = dot(hash22(i + 1.0) * 2.0 - 1.0, f - 1.0);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  // Worley invertido: dá o formato de "couve-flor" dos cúmulos
  float billow(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float d = 1.0;
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 r = g + hash22(i + g) - f;
        d = min(d, dot(r, r));
      }
    return 1.0 - sqrt(d);
  }
  float density(vec2 p) {
    float shape = 0.0, amp = 0.62;
    vec2 q = p;
    for (int i = 0; i < 4; i++) {
      shape += amp * perlin(q);
      q = mat2(0.8, 0.6, -0.6, 0.8) * q * 2.03 + 7.1;
      amp *= 0.5;
    }
    float puff = billow(p * 2.3) * 0.55 + billow(p * 5.1 + 3.7) * 0.28 + billow(p * 11.0 + 9.2) * 0.17;
    float cover = mix(-0.10, 0.52, uOvercast);
    float d = shape * 1.25 + cover + (puff - 0.55) * mix(0.62, 0.3, uOvercast);
    return clamp(d * mix(2.6, 1.5, uOvercast), 0.0, 1.0);
  }

  void main() {
    vec3 dir = normalize(vDir);
    if (dir.y < 0.005) { gl_FragColor = vec4(0.6, 0.0, 0.0, 0.0); return; }
    vec2 p = dir.xz / (dir.y + 0.16) * 1.15 + 11.3;
    float d = density(p);

    // Sombra própria: acumula densidade caminhando na direção do sol
    vec2 toSun = normalize(uSun.xz) * 0.075;
    float shade = 0.0;
    for (int i = 1; i <= 6; i++) shade += density(p + toSun * float(i)) * (1.0 - float(i) * 0.1);
    float lit = exp(-shade * mix(0.34, 0.2, uOvercast));
    lit = mix(lit, 1.0, (1.0 - d) * 0.35);

    float edge = smoothstep(0.02, 0.3, d) * (1.0 - smoothstep(0.3, 0.85, d));
    float alpha = smoothstep(0.0, 0.42, d) * smoothstep(0.01, 0.15, dir.y);
    gl_FragColor = vec4(clamp(lit, 0.0, 1.0), edge, 0.0, alpha);
  }
`;

export function bakeCloudCube(
  renderer: THREE.WebGLRenderer,
  sun: THREE.Vector3,
  overcast: number,
  size: number
): THREE.WebGLCubeRenderTarget {
  const target = new THREE.WebGLCubeRenderTarget(size, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uSun: { value: sun }, uOvercast: { value: overcast } },
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const geometry = new THREE.BoxGeometry(10, 10, 10);
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, material));
  new THREE.CubeCamera(0.1, 50, target).update(renderer, scene);
  geometry.dispose();
  material.dispose();
  return target;
}
