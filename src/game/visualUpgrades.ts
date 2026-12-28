import * as THREE from 'three';

/* ───────────── Normal maps e micro-rugosidade a partir das texturas já existentes ───────────── */

/** Ruído de valor repetível (tileable), usado para variar rugosidade e relevo. */
function makeTileNoise(size: number, cells: number, seed: number): (x: number, y: number) => number {
  let s = seed >>> 0;
  const grid = new Float32Array(cells * cells);
  for (let i = 0; i < grid.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    grid[i] = s / 4294967296;
  }
  const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
  return (x, y) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * ux;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * ux;
    return a + (b - a) * uy;
  };
}

function normalFromTexture(source: THREE.Texture, strength: number): THREE.CanvasTexture | null {
  const img = source.image as HTMLCanvasElement | HTMLImageElement | undefined;
  if (!img || !img.width) return null;
  const size = Math.min(512, img.width);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  const height = new Float32Array(size * size);
  const fine = makeTileNoise(size, 96, 7);
  const broad = makeTileNoise(size, 12, 31);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const lum = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
      height[i] = lum + fine(x, y) * 0.16 + broad(x, y) * 0.22;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x - 1 + size) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const u = height[((y - 1 + size) % size) * size + x];
      const d = height[((y + 1) % size) * size + x];
      const nx = (l - r) * strength;
      const ny = (d - u) * strength;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (y * size + x) * 4;
      px[i] = (nx * inv * 0.5 + 0.5) * 255;
      px[i + 1] = (ny * inv * 0.5 + 0.5) * 255;
      px[i + 2] = (inv * 0.5 + 0.5) * 255;
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = source.wrapS;
  tex.wrapT = source.wrapT;
  tex.repeat.copy(source.repeat);
  tex.offset.copy(source.offset);
  tex.anisotropy = source.anisotropy;
  return tex;
}

/** Multiplica o mapa de rugosidade por ruído procedural, quebrando o brilho uniforme. */
function addRoughnessNoise(tex: THREE.Texture, seed: number): void {
  const canvas = tex.image as HTMLCanvasElement | undefined;
  const ctx = canvas?.getContext?.('2d');
  if (!canvas || !ctx) return;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const a = makeTileNoise(canvas.width, 10, seed);
  const b = makeTileNoise(canvas.width, 48, seed + 1);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      const m = 0.72 + a(x, y) * 0.4 + b(x, y) * 0.16;
      px[i] *= m;
      px[i + 1] *= m;
      px[i + 2] *= m;
    }
  }
  ctx.putImageData(data, 0, 0);
  tex.needsUpdate = true;
}

/** Troca bump por normal map (mais nítido e mais barato) em todos os materiais da pista. */
const noisyMaps = new WeakSet<THREE.Texture>();

export function upgradeSurfaceMaps(scene: THREE.Object3D): void {
  const seen = new Set<THREE.Material>();
  const normals = new Map<THREE.Texture, THREE.CanvasTexture | null>();
  const rough = new Set<THREE.Texture>();
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) {
      const m = material as THREE.MeshStandardMaterial;
      if (seen.has(m) || !m.isMeshStandardMaterial) continue;
      seen.add(m);
      if (m.roughnessMap && !rough.has(m.roughnessMap)) {
        rough.add(m.roughnessMap);
        // Texturas comuns às duas pistas só recebem o ruído uma vez
        if (!noisyMaps.has(m.roughnessMap)) addRoughnessNoise(m.roughnessMap, 101 + rough.size * 13);
        noisyMaps.add(m.roughnessMap);
      }
      const source = m.bumpMap ?? m.map;
      if (!source || m.normalMap || m.transparent) continue;
      if (!normals.has(source)) normals.set(source, normalFromTexture(source, m.bumpMap ? 2.4 : 1.2));
      const normal = normals.get(source);
      if (!normal) continue;
      m.normalMap = normal;
      const soft = m.roughnessMap ? 0.3 : 0.5;
      m.normalScale.set(soft, soft);
      m.bumpMap = null;
      m.needsUpdate = true;
    }
  });
}

/* ───────────── Reflexo planar (pista molhada na chuva) ───────────── */

export class WetRoadReflection {
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private camera = new THREE.PerspectiveCamera();
  private size = new THREE.Vector2();
  private dir = new THREE.Vector3();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private frame = 0;
  readonly uniforms = {
    tReflect: { value: null as THREE.Texture | null },
    uReflectMatrix: { value: new THREE.Matrix4() },
    uReflectStrength: { value: 0 },
    uReflectY: { value: 0 },
  };

  constructor(private material: THREE.MeshStandardMaterial) {
    this.uniforms.tReflect.value = this.target.texture;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vReflWorld;\nuniform mat4 uReflectMatrix;\nvarying vec4 vReflCoord;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvReflWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvReflCoord = uReflectMatrix * vec4(vReflWorld, 1.0);'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D tReflect;\nuniform float uReflectStrength;\nuniform float uReflectY;\nvarying vec3 vReflWorld;\nvarying vec4 vReflCoord;'
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          if (uReflectStrength > 0.0 && vReflCoord.w > 0.0) {
            // Poças irregulares por ruído procedural
            vec2 pp = vReflWorld.xz * 0.16;
            float puddle = sin(pp.x * 1.7 + sin(pp.y * 1.3) * 2.0) * sin(pp.y * 2.1 + sin(pp.x * 0.9) * 2.0);
            puddle = smoothstep(-0.25, 0.65, puddle);
            vec2 ruv = vReflCoord.xy / vReflCoord.w + normal.xy * 0.012 * (1.0 - puddle * 0.7);
            float blur = mix(0.004, 0.0012, puddle);
            vec3 refl = (texture2D(tReflect, ruv).rgb * 2.0
              + texture2D(tReflect, ruv + vec2(0.0, blur * 3.0)).rgb
              + texture2D(tReflect, ruv - vec2(0.0, blur * 3.0)).rgb
              + texture2D(tReflect, ruv + vec2(blur, 0.0)).rgb
              + texture2D(tReflect, ruv - vec2(blur, 0.0)).rgb) / 6.0;
            float fresnel = 0.08 + 0.92 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
            float flatMask = 1.0 - smoothstep(0.5, 1.4, abs(vReflWorld.y - uReflectY));
            outgoingLight = mix(outgoingLight, refl, clamp(fresnel + puddle * 0.22, 0.0, 0.8) * uReflectStrength * flatMask);
          }
          #include <opaque_fragment>`
        );
    };
    material.customProgramCacheKey = () => 'meow-wet-road';
    material.needsUpdate = true;
  }

  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    planeY: number,
    enabled: boolean
  ): void {
    this.uniforms.uReflectStrength.value = enabled ? 0.85 : 0;
    if (!enabled) {
      this.frame = 0;
      return;
    }
    // Quadro sim, quadro não: a matriz fica guardada junto com a imagem, então o reflexo não escorrega
    if (this.frame++ & 1) return;
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(4, Math.floor(this.size.x * 0.33));
    const h = Math.max(4, Math.floor(this.size.y * 0.33));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);

    // Câmera espelhada no plano y = planeY
    const cam = this.camera;
    cam.position.copy(camera.position);
    cam.position.y = 2 * planeY - camera.position.y;
    const dir = camera.getWorldDirection(this.dir);
    dir.y = -dir.y;
    cam.up.set(0, 1, 0);
    cam.lookAt(dir.add(cam.position));
    cam.near = camera.near;
    cam.far = camera.far;
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    cam.updateMatrixWorld();

    this.uniforms.uReflectY.value = planeY;
    this.uniforms.uReflectMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);

    // Recorta o que está abaixo do plano inclinando o near plane da projeção.
    // (renderer.clippingPlanes obrigava o three a trocar o shader de TODOS os materiais, todo quadro.)
    this.plane.normal.set(0, 1, 0);
    this.plane.constant = -(planeY + 0.05);
    this.plane.applyMatrix4(cam.matrixWorldInverse);
    const c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const m = cam.projectionMatrix.elements;
    const q = this.q.set((Math.sign(c.x) + m[8]) / m[0], (Math.sign(c.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    c.multiplyScalar(2 / c.dot(q));
    m[2] = c.x;
    m[6] = c.y;
    m[10] = c.z + 1;
    m[14] = c.w;

    this.material.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    this.material.visible = true;
  }

  dispose(): void {
    this.target.dispose();
  }
}

/** Sprite macio e redondo para flocos de neve. */
export function createSoftDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
