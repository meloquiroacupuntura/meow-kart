import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Ferramentas de escultura da pista do deserto: texturas de pedra, blocos unidos e formas orgânicas. */

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(
  size: number,
  anisotropy: number,
  draw: (ctx: CanvasRenderingContext2D, size: number, rand: () => number) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size, seededRandom(size + 17));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Desenha com repetição nas bordas, para a textura não ter emenda. */
function wrapped(size: number, x: number, y: number, r: number, paint: (px: number, py: number) => void): void {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      const px = x + ox;
      const py = y + oy;
      if (px > -r && px < size + r && py > -r && py < size + r) paint(px, py);
    }
  }
}

function speckle(ctx: CanvasRenderingContext2D, size: number, rand: () => number, count: number, maxR: number): void {
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * maxR;
    const dark = rand() < 0.5;
    ctx.fillStyle = dark ? `rgba(120,88,58,${0.05 + rand() * 0.09})` : `rgba(255,250,236,${0.05 + rand() * 0.1})`;
    wrapped(size, x, y, r, (px, py) => {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/** Blocos de arenito em fiadas (pirâmide, viaduto, esfinge). Clara, pois a cor vem de cada peça. */
export const createMasonryTexture = (anisotropy: number) =>
  canvasTexture(512, anisotropy, (ctx, size, rand) => {
    ctx.fillStyle = '#efe6d6';
    ctx.fillRect(0, 0, size, size);
    const rows = 8;
    const rowH = size / rows;
    for (let row = 0; row < rows; row++) {
      const cols = 4;
      const shift = (row % 2) * 0.5 + 0.12 * (row % 3);
      for (let col = 0; col < cols; col++) {
        const w = size / cols;
        const x = ((col + shift) * w) % size;
        const light = Math.round(212 + rand() * 38);
        ctx.fillStyle = `rgb(${light},${Math.round(light * 0.955)},${Math.round(light * 0.87)})`;
        for (const ox of [-size, 0]) {
          ctx.fillRect(x + ox + 2, row * rowH + 2, w - 4, rowH - 4);
          ctx.strokeStyle = 'rgba(105,74,46,0.55)';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(x + ox + 1, row * rowH + 1, w - 2, rowH - 2);
        }
      }
    }
    speckle(ctx, size, rand, 2600, 5);
  });

/** Pedra esculpida e gasta pelo vento: camadas largas e suaves, sem blocos (esfinge). */
export const createCarvedTexture = (anisotropy: number) =>
  canvasTexture(512, anisotropy, (ctx, size, rand) => {
    ctx.fillStyle = '#efe5d4';
    ctx.fillRect(0, 0, size, size);
    let y = 0;
    while (y < size) {
      const h = Math.min(size - y, 22 + rand() * 46);
      const light = Math.round(222 + rand() * 26);
      ctx.fillStyle = `rgb(${light},${Math.round(light * 0.955)},${Math.round(light * 0.88)})`;
      ctx.fillRect(0, y, size, h);
      ctx.strokeStyle = 'rgba(128,92,58,0.3)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const a = (x / size) * Math.PI * 2;
        const ly = y + Math.sin(a * 3 + y) * 2.4 + Math.sin(a * 7 + y * 2) * 1.2;
        if (x === 0) ctx.moveTo(x, ly);
        else ctx.lineTo(x, ly);
      }
      ctx.stroke();
      y += h;
    }
    speckle(ctx, size, rand, 3600, 6);
  });

/** Camadas horizontais de rocha com fendas (paredões e pedras soltas). */
export const createStrataTexture = (anisotropy: number) =>
  canvasTexture(512, anisotropy, (ctx, size, rand) => {
    ctx.fillStyle = '#e9dcc8';
    ctx.fillRect(0, 0, size, size);
    let y = 0;
    while (y < size) {
      const h = Math.min(size - y, 6 + rand() * 30);
      const light = Math.round(188 + rand() * 62);
      ctx.fillStyle = `rgb(${light},${Math.round(light * 0.93)},${Math.round(light * 0.84)})`;
      ctx.fillRect(0, y, size, h);
      ctx.fillStyle = 'rgba(92,60,36,0.42)';
      ctx.fillRect(0, y, size, 1.6 + rand() * 1.6);
      y += h;
    }
    speckle(ctx, size, rand, 3200, 7);
  });

/** Areia com ondulações do vento. */
export const createSandTexture = (anisotropy: number) =>
  canvasTexture(512, anisotropy, (ctx, size, rand) => {
    ctx.fillStyle = '#f2e8d8';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 26; i++) {
      const y0 = (i / 26) * size;
      ctx.strokeStyle = i % 2 ? 'rgba(150,112,72,0.16)' : 'rgba(255,252,244,0.4)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const a = (x / size) * Math.PI * 2;
        const y = y0 + Math.sin(a * 2 + i * 0.55) * 7 + Math.sin(a * 5 + i * 1.3) * 2.4;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    speckle(ctx, size, rand, 5200, 2.2);
  });

export function createSignTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Projeta a textura pelo eixo dominante de cada face, em metros do mundo. */
export function boxProjectUv(geo: THREE.BufferGeometry, scale: number): void {
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1).sub(a);
    c.fromBufferAttribute(pos, i + 2).sub(a);
    b.cross(c);
    const ax = Math.abs(b.x);
    const ay = Math.abs(b.y);
    const az = Math.abs(b.z);
    for (let k = i; k < i + 3; k++) {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const z = pos.getZ(k);
      const flat = ay > ax && ay > az;
      uv[k * 2] = (flat || az >= ax ? x : z) * scale;
      uv[k * 2 + 1] = (flat ? z : y) * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Junta muitas peças de pedra em um único desenho, com cor por peça. */
export class StoneKit {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();

  add(
    source: THREE.BufferGeometry,
    tint: number,
    place?: { x?: number; y?: number; z?: number; yaw?: number; matrix?: THREE.Matrix4 },
    keep?: (point: THREE.Vector3) => boolean
  ): this {
    let geo = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    if (place?.yaw) geo.rotateY(place.yaw);
    if (place?.matrix) geo.applyMatrix4(place.matrix);
    if (place) geo.translate(place.x ?? 0, place.y ?? 0, place.z ?? 0);
    if (keep) geo = filterTriangles(geo, keep);

    this.color.setHex(tint);
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.color.toArray(colors, i * 3);
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', geo.getAttribute('position'));
    clean.setAttribute('normal', geo.getAttribute('normal'));
    clean.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(clean);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, tint: number, yaw = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), tint, { x, y, z, yaw });
  }

  build(material: THREE.Material, uvScale: number, castShadow: boolean): THREE.Mesh {
    const geo = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts.length = 0;
    boxProjectUv(geo, uvScale);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const CUT_EDGE = 0.45;

/** Recorta a forma: perto da borda divide os triângulos até o corte ficar liso. */
function filterTriangles(geo: THREE.BufferGeometry, keep: (point: THREE.Vector3) => boolean): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const outP: number[] = [];
  const outN: number[] = [];
  type Corner = { p: THREE.Vector3; n: THREE.Vector3; ok: boolean };
  const corner = (k: number): Corner => {
    const p = new THREE.Vector3().fromBufferAttribute(pos, k);
    return { p, n: new THREE.Vector3().fromBufferAttribute(nor, k), ok: keep(p) };
  };
  const middle = (a: Corner, b: Corner): Corner => {
    const p = a.p.clone().lerp(b.p, 0.5);
    return { p, n: a.n.clone().lerp(b.n, 0.5).normalize(), ok: keep(p) };
  };
  const centroid = new THREE.Vector3();
  const cut = (a: Corner, b: Corner, c: Corner): void => {
    const ab = a.p.distanceTo(b.p);
    const bc = b.p.distanceTo(c.p);
    const ca = c.p.distanceTo(a.p);
    const longest = Math.max(ab, bc, ca);
    const inside = a.ok && b.ok && c.ok && keep(centroid.copy(a.p).add(b.p).add(c.p).divideScalar(3));
    if (inside ? longest < 4 : longest < CUT_EDGE || (longest < 4 && !a.ok && !b.ok && !c.ok)) {
      if (!inside) return;
      for (const v of [a, b, c]) {
        outP.push(v.p.x, v.p.y, v.p.z);
        outN.push(v.n.x, v.n.y, v.n.z);
      }
      return;
    }
    if (ab === longest) {
      const m = middle(a, b);
      cut(a, m, c);
      cut(m, b, c);
    } else if (bc === longest) {
      const m = middle(b, c);
      cut(a, b, m);
      cut(a, m, c);
    } else {
      const m = middle(c, a);
      cut(a, b, m);
      cut(m, b, c);
    }
  };
  for (let i = 0; i < pos.count; i += 3) cut(corner(i), corner(i + 1), corner(i + 2));
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));
  return out;
}

/* ───────────── Escultura: volumes que se fundem suavemente ───────────── */

export interface Blob {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

function blobField(p: THREE.Vector3, blobs: readonly Blob[], blend: number): number {
  let sum = 0;
  for (const b of blobs) {
    const dx = (p.x - b.x) / b.rx;
    const dy = (p.y - b.y) / b.ry;
    const dz = (p.z - b.z) / b.rz;
    const k = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const dist = (k - 1) * Math.min(b.rx, b.ry, b.rz);
    sum += Math.exp(-dist / blend);
  }
  return -blend * Math.log(Math.max(sum, 1e-30));
}

/** Anda de fora para dentro até tocar a superfície e refina o ponto de contato. */
function castToSurface(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  reach: number,
  blobs: readonly Blob[],
  blend: number,
  out: THREE.Vector3
): void {
  const steps = 48;
  let outer = reach;
  let inner = 0;
  for (let i = 0; i <= steps; i++) {
    const r = reach * (1 - i / steps);
    out.copy(origin).addScaledVector(dir, r);
    if (blobField(out, blobs, blend) <= 0) {
      inner = r;
      break;
    }
    outer = r;
  }
  for (let i = 0; i < 7; i++) {
    const mid = (inner + outer) * 0.5;
    out.copy(origin).addScaledVector(dir, mid);
    if (blobField(out, blobs, blend) <= 0) inner = mid;
    else outer = mid;
  }
  out.copy(origin).addScaledVector(dir, inner);
}

/** Forma arredondada em torno de um centro (cabeças, patas). */
export function sculptAround(
  center: THREE.Vector3,
  reach: number,
  blobs: readonly Blob[],
  blend: number,
  detail: readonly [number, number]
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, detail[0], detail[1]);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const dir = new THREE.Vector3();
  const hit = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    castToSurface(center, dir, reach, blobs, blend, hit);
    pos.setXYZ(i, hit.x, hit.y, hit.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Forma alongada sobre o chão, varrida ao longo de um eixo (corpo e pernas). */
export function sculptAlong(
  from: THREE.Vector3,
  to: THREE.Vector3,
  reach: number,
  blobs: readonly Blob[],
  blend: number,
  detail: readonly [number, number]
): THREE.BufferGeometry {
  const [rings, segs] = detail;
  const axis = to.clone().sub(from).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
  const positions: number[] = [];
  const index: number[] = [];
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const hit = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    origin.lerpVectors(from, to, i / rings);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI;
      dir.copy(side).multiplyScalar(Math.cos(a));
      dir.y += Math.sin(a);
      castToSurface(origin, dir, reach, blobs, blend, hit);
      positions.push(hit.x, hit.y, hit.z);
      if (i < rings && j < segs) {
        const p = i * (segs + 1) + j;
        index.push(p, p + 1, p + segs + 1, p + 1, p + segs + 2, p + segs + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function ellipsoid(b: Blob, w = 20, h = 14): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, w, h).scale(b.rx, b.ry, b.rz).translate(b.x, b.y, b.z);
}
