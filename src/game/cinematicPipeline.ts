import * as THREE from 'three';
import type { PerformanceTier } from './types';
import './cleanShadows';

/**
 * Pós-processamento "cinema" do Meow Kart.
 * Uma cena em HDR + passes pequenos em baixa resolução + 1 passe final que faz
 * oclusão de ambiente, motion blur, bloom, raios volumétricos, cor e tone mapping.
 * No perfil "light" não é usado: o jogo desenha direto na tela.
 */

export type CinemaWeather = 'day' | 'night' | 'rain' | 'snow';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const DOWN = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb
           + texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb
           + texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb
           + texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
    c *= 0.25;
    if (uThreshold > 0.0) {
      float l = max(c.r, max(c.g, c.b));
      c *= max(0.0, l - uThreshold) / max(l, 1e-4);
      c = min(c, vec3(6.0));
    }
    gl_FragColor = vec4(c, 1.0);
  }
`;

// Somado (blending aditivo) sobre o nível maior do bloom
const UP = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
    c += (texture2D(tSrc, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tSrc, vUv - vec2(uTexel.x, 0.0)).rgb
        + texture2D(tSrc, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tSrc, vUv - vec2(0.0, uTexel.y)).rgb) * 2.0;
    c += texture2D(tSrc, vUv + uTexel).rgb + texture2D(tSrc, vUv - uTexel).rgb
       + texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
    gl_FragColor = vec4(c / 16.0 * 0.85, 1.0);
  }
`;

// Padrão 4x4 (16 valores): some por completo no passe SMOOTH, que faz a média de 4x4 pixels
const PATTERN = /* glsl */ `
  float pattern4x4() {
    vec2 c = mod(floor(gl_FragCoord.xy), 4.0);
    return (c.x + c.y * 4.0 + 0.5) / 16.0;
  }
`;

// Média exata de 4x4 pixels com 4 leituras bilineares
const SMOOTH = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec2 a = vUv - uTexel * 0.5;
    vec2 b = vUv + uTexel * 1.5;
    gl_FragColor = vec4((texture2D(tSrc, a).rgb + texture2D(tSrc, b).rgb
      + texture2D(tSrc, vec2(a.x, b.y)).rgb + texture2D(tSrc, vec2(b.x, a.y)).rgb) * 0.25, 1.0);
  }
`;

// Luz volumétrica: só o céu visível perto do sol/lua "vaza" entre os objetos
const RAYS = PATTERN + /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 uSun;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    const int N = 22;
    vec2 delta = (uSun - vUv) / float(N) * 0.9;
    vec2 p = vUv;
    float jitter = pattern4x4();
    p += delta * jitter;
    float decay = 1.0;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < N; i++) {
      float sky = step(0.99999, texture2D(tDepth, p).x);
      vec2 d = (p - uSun) * vec2(uAspect, 1.0);
      float near = exp(-dot(d, d) * 9.0);
      acc += min(texture2D(tColor, p).rgb, vec3(3.0)) * sky * near * decay;
      decay *= 0.94;
      p += delta;
    }
    gl_FragColor = vec4(acc / float(N), 1.0);
  }
`;

// Oclusão de ambiente por profundidade (meia resolução)
const AO = PATTERN + /* glsl */ `
  uniform sampler2D tDepth;
  uniform float uNear;
  uniform float uFar;
  uniform float uProjScale;
  uniform float uAspect;
  varying vec2 vUv;
  float linearZ(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    return (uNear * uFar) / (uFar - d * (uFar - uNear));
  }
  void main() {
    float z = linearZ(vUv);
    if (z > 90.0) { gl_FragColor = vec4(1.0); return; }
    float radius = clamp(uProjScale * 0.9 / z, 0.004, 0.06);
    float ang = pattern4x4() * 6.2831853;
    float occ = 0.0;
    for (int i = 0; i < 5; i++) {
      float r = radius * (float(i) + 0.6) / 5.0;
      float a = ang + float(i) * 2.399963;
      vec2 o = vec2(cos(a) / uAspect, sin(a)) * r;
      // Par de amostras opostas: superfície plana inclinada se cancela (sem falso escurecimento)
      float za = linearZ(vUv + o);
      float zb = linearZ(vUv - o);
      float diff = z - (za + zb) * 0.5;
      float range = step(abs(z - za), 2.2) * step(abs(z - zb), 2.2);
      occ += clamp((diff - 0.02 * (1.0 + z * 0.04)) * 2.4, 0.0, 1.0) * range;
    }
    gl_FragColor = vec4(vec3(1.0 - clamp(occ / 5.0 * 1.35, 0.0, 0.75)), 1.0);
  }
`;

const COMPOSITE = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform sampler2D tBloom;
  uniform sampler2D tRays;
  uniform sampler2D tAO;
  uniform vec2 uTexel;
  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform float uBlur;
  uniform float uBlurSamples;
  uniform float uBloom;
  uniform vec3 uRayColor;
  uniform float uExposure;
  uniform float uSaturation;
  uniform float uContrast;
  uniform vec3 uShadowTint;
  uniform vec3 uHighTint;
  uniform float uAOOn;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    float depth = texture2D(tDepth, vUv).x;
    vec3 col = texture2D(tColor, vUv).rgb;

    // Motion blur de câmera (o kart do jogador, perto da câmera, fica nítido)
    if (uBlur > 0.001) {
      float viewZ = (uNear * uFar) / (uFar - depth * (uFar - uNear));
      vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 world = uInvViewProj * clip;
      world /= world.w;
      vec4 prev = uPrevViewProj * world;
      vec2 vel = (vUv - (prev.xy / prev.w * 0.5 + 0.5)) * uBlur;
      vel *= smoothstep(9.0, 26.0, viewZ);
      float len = length(vel);
      if (len > 0.016) vel *= 0.016 / len;
      if (len > 0.0008) {
        for (int i = 1; i <= 8; i++) {
          if (float(i) > uBlurSamples) break;
          col += textureLod(tColor, vUv - vel * (float(i) / uBlurSamples), 0.0).rgb;
        }
        col /= uBlurSamples + 1.0;
      }
    }

    if (uAOOn > 0.5) {
      col *= texture2D(tAO, vUv - uTexel).r;
    }

    col += texture2D(tBloom, vUv).rgb * uBloom;
    col += texture2D(tRays, vUv - uTexel * 2.0).rgb * uRayColor;

    col = aces(col * uExposure * 0.92);

    // Correção de cor de filme: sombras frias, luzes quentes, curva suave
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uSaturation);
    col *= mix(uShadowTint, uHighTint, smoothstep(0.05, 0.75, luma));
    col = pow(max(col, 0.0), vec3(1.0 / 2.2));
    col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);

    vec2 v = vUv - 0.5;
    col *= 1.0 - dot(v, v) * 0.34;
    // Meio nível de cor, parado: evita faixas no céu e não aparece como granulado
    col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;

    gl_FragColor = vec4(col, 1.0);
  }
`;

interface Grade {
  bloom: number;
  threshold: number;
  rays: [number, number, number];
  saturation: number;
  contrast: number;
  shadow: [number, number, number];
  high: [number, number, number];
}

const GRADES: Record<CinemaWeather, Grade> = {
  day: { bloom: 0.34, threshold: 1.05, rays: [0.85, 0.66, 0.4], saturation: 1.12, contrast: 0.22, shadow: [0.97, 0.98, 1.05], high: [1.05, 1.01, 0.95] },
  night: { bloom: 0.75, threshold: 0.7, rays: [0.5, 0.65, 1.0], saturation: 1.05, contrast: 0.18, shadow: [0.9, 0.96, 1.14], high: [1.05, 1.0, 0.96] },
  rain: { bloom: 0.45, threshold: 0.9, rays: [0.12, 0.15, 0.2], saturation: 0.92, contrast: 0.2, shadow: [0.92, 1.0, 1.08], high: [0.98, 1.0, 1.03] },
  snow: { bloom: 0.3, threshold: 1.15, rays: [0.3, 0.32, 0.38], saturation: 0.98, contrast: 0.16, shadow: [0.94, 0.99, 1.08], high: [1.02, 1.01, 1.0] },
};

export class CinematicPipeline {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private sceneRT: THREE.WebGLRenderTarget;
  private bloomRTs: THREE.WebGLRenderTarget[] = [];
  private raysRT: THREE.WebGLRenderTarget;
  private aoRT: THREE.WebGLRenderTarget;
  private raysSmoothRT: THREE.WebGLRenderTarget;
  private aoSmoothRT: THREE.WebGLRenderTarget;
  private smooth: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private rays: THREE.ShaderMaterial;
  private ao: THREE.ShaderMaterial;
  private composite: THREE.ShaderMaterial;
  private tier: PerformanceTier = 'high';
  private weather: CinemaWeather = 'day';
  private prevViewProj = new THREE.Matrix4();
  private viewProj = new THREE.Matrix4();
  private prevCamPos = new THREE.Vector3(1e9, 0, 0);
  private sunScreen = new THREE.Vector3();
  private camDir = new THREE.Vector3();
  private size = new THREE.Vector2();
  private width = 0;
  private height = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    const make = (w: number, h: number) =>
      new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.sceneRT.depthTexture = new THREE.DepthTexture(4, 4);
    for (let i = 0; i < 5; i++) this.bloomRTs.push(make(4, 4));
    this.raysRT = make(4, 4);
    this.aoRT = make(4, 4);
    this.raysSmoothRT = make(4, 4);
    this.aoSmoothRT = make(4, 4);

    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    const u = (value: unknown = null) => ({ value });

    this.down = mat(DOWN, { tSrc: u(), uTexel: u(new THREE.Vector2()), uThreshold: u(0) });
    this.up = mat(UP, { tSrc: u(), uTexel: u(new THREE.Vector2()) });
    this.up.blending = THREE.AdditiveBlending;
    this.up.transparent = true;
    this.smooth = mat(SMOOTH, { tSrc: u(), uTexel: u(new THREE.Vector2()) });
    this.rays = mat(RAYS, { tColor: u(), tDepth: u(), uSun: u(new THREE.Vector2()), uAspect: u(1) });
    this.ao = mat(AO, { tDepth: u(), uNear: u(0.4), uFar: u(780), uProjScale: u(1), uAspect: u(1) });
    this.composite = mat(COMPOSITE, {
      tColor: u(), tDepth: u(), tBloom: u(), tRays: u(), tAO: u(),
      uTexel: u(new THREE.Vector2()), uInvViewProj: u(new THREE.Matrix4()), uPrevViewProj: u(new THREE.Matrix4()),
      uBlur: u(0), uBloom: u(0.3), uRayColor: u(new THREE.Vector3()), uExposure: u(1),
      uSaturation: u(1), uContrast: u(0), uShadowTint: u(new THREE.Vector3(1, 1, 1)),
      uHighTint: u(new THREE.Vector3(1, 1, 1)), uAOOn: u(0), uNear: u(0.4), uFar: u(780), uBlurSamples: u(8),
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setTier(tier: PerformanceTier): void {
    if (tier === this.tier && this.width > 0) return;
    this.tier = tier;
    const samples = tier === 'high' ? 4 : 2;
    if (this.sceneRT.samples !== samples) {
      this.sceneRT.samples = samples;
      this.sceneRT.dispose();
    }
    // Uniform em vez de #define: trocar de perfil não recompila shader
    this.composite.uniforms.uBlurSamples.value = tier === 'high' ? 8 : 6;
    this.width = 0;
  }

  /** Alvo HDR da cena: os shaders precisam ser compilados para ele, não para a tela. */
  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.sceneRT;
  }

  setWeather(weather: CinemaWeather): void {
    this.weather = weather;
  }

  private resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(4, Math.floor(this.size.x));
    const h = Math.max(4, Math.floor(this.size.y));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.sceneRT.setSize(w, h);
    let bw = w;
    let bh = h;
    for (const rt of this.bloomRTs) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      rt.setSize(bw, bh);
    }
    this.raysRT.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.aoRT.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.raysSmoothRT.setSize(this.raysRT.width, this.raysRT.height);
    this.aoSmoothRT.setSize(this.aoRT.width, this.aoRT.height);
    this.prevCamPos.set(1e9, 0, 0);
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private smoothPass(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): void {
    this.smooth.uniforms.tSrc.value = from.texture;
    this.smooth.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
    this.pass(this.smooth, to);
  }

  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    speedNorm: number,
    dt: number,
    _time: number,
    exposure: number
  ): void {
    this.resize();
    const r = this.renderer;
    const grade = GRADES[this.weather];
    const autoClear = r.autoClear;

    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    const color = this.sceneRT.texture;
    const depth = this.sceneRT.depthTexture!;

    // Bloom em pirâmide (dispersão de luz)
    let src: THREE.Texture = color;
    let sw = this.width;
    let sh = this.height;
    for (let i = 0; i < this.bloomRTs.length; i++) {
      this.down.uniforms.tSrc.value = src;
      this.down.uniforms.uTexel.value.set(0.5 / sw, 0.5 / sh);
      this.down.uniforms.uThreshold.value = i === 0 ? grade.threshold : 0;
      const rt = this.bloomRTs[i];
      this.pass(this.down, rt);
      src = rt.texture;
      sw = rt.width;
      sh = rt.height;
    }
    r.autoClear = false;
    for (let i = this.bloomRTs.length - 1; i > 0; i--) {
      const from = this.bloomRTs[i];
      this.up.uniforms.tSrc.value = from.texture;
      this.up.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.pass(this.up, this.bloomRTs[i - 1]);
    }
    r.autoClear = autoClear;

    // Raios volumétricos
    camera.getWorldDirection(this.camDir);
    const facing = THREE.MathUtils.smoothstep(this.camDir.dot(sunDir), 0.1, 0.7);
    const u = this.composite.uniforms;
    if (facing > 0) {
      this.sunScreen.copy(sunDir).multiplyScalar(500).add(camera.position).project(camera);
      this.rays.uniforms.tColor.value = color;
      this.rays.uniforms.tDepth.value = depth;
      this.rays.uniforms.uSun.value.set(this.sunScreen.x * 0.5 + 0.5, this.sunScreen.y * 0.5 + 0.5);
      this.rays.uniforms.uAspect.value = camera.aspect;
      this.pass(this.rays, this.raysRT);
      this.smoothPass(this.raysRT, this.raysSmoothRT);
    }
    u.uRayColor.value.set(...grade.rays).multiplyScalar(facing);

    const useAO = this.tier === 'high';
    if (useAO) {
      const a = this.ao.uniforms;
      a.tDepth.value = depth;
      a.uNear.value = camera.near;
      a.uFar.value = camera.far;
      a.uProjScale.value = camera.projectionMatrix.elements[5] * 0.5;
      a.uAspect.value = camera.aspect;
      this.pass(this.ao, this.aoRT);
      this.smoothPass(this.aoRT, this.aoSmoothRT);
    }

    // Motion blur: desligado em cortes de câmera, proporcional à velocidade
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cut = this.prevCamPos.distanceToSquared(camera.position) > 64;
    const shutter = dt > 0 ? Math.min(1.2, 1 / 60 / dt) : 0; // mesmo rastro em qualquer FPS
    u.uBlur.value = cut ? 0 : THREE.MathUtils.smoothstep(speedNorm, 0.45, 1.25) * 0.75 * shutter;
    u.uInvViewProj.value.copy(this.viewProj).invert();
    u.uPrevViewProj.value.copy(this.prevViewProj);

    u.tColor.value = color;
    u.tDepth.value = depth;
    u.tBloom.value = this.bloomRTs[0].texture;
    u.tRays.value = this.raysSmoothRT.texture;
    u.tAO.value = this.aoSmoothRT.texture;
    u.uAOOn.value = useAO ? 1 : 0;
    u.uTexel.value.set(1 / this.width, 1 / this.height);
    u.uBloom.value = grade.bloom;
    u.uExposure.value = exposure;
    u.uSaturation.value = grade.saturation;
    u.uContrast.value = grade.contrast;
    u.uShadowTint.value.set(...grade.shadow);
    u.uHighTint.value.set(...grade.high);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    this.pass(this.composite, null);

    this.prevViewProj.copy(this.viewProj);
    this.prevCamPos.copy(camera.position);
  }

  dispose(): void {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.bloomRTs.forEach((rt) => rt.dispose());
    this.raysRT.dispose();
    this.aoRT.dispose();
    this.raysSmoothRT.dispose();
    this.aoSmoothRT.dispose();
    [this.down, this.up, this.smooth, this.rays, this.ao, this.composite].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
