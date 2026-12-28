import * as THREE from 'three';
import type { createTrackPath } from './trackCore';
import { ellipsoid, sculptAlong, sculptAround, StoneKit, type Blob } from './desertKit';
import { PYRAMID } from './desertLayout';

type TrackPath = ReturnType<typeof createTrackPath>;

const SAND_STONE = 0xd8a869;
const SAND_LIGHT = 0xe6bd80;
const SAND_DARK = 0xa87442;
const SHADOW_STONE = 0x6b4527;

const BORE_HALF = 12.7;
const boreTop = (lateral: number): number => {
  const k = Math.min(1, Math.abs(lateral) / BORE_HALF);
  return 4.6 + 7.4 * Math.sqrt(1 - k * k);
};

export interface TrackFrame {
  point: THREE.Vector3;
  right: THREE.Vector3;
  tangent: THREE.Vector3;
}

/** Posição contínua no traçado (os samples andam de 2 em 2 metros). */
export function frameAt(path: TrackPath, s: number, out: TrackFrame): TrackFrame {
  const { samples, sampleCount, totalLength } = path;
  const f = ((((s % totalLength) + totalLength) % totalLength) / totalLength) * sampleCount;
  const i = Math.floor(f) % sampleCount;
  const a = samples[i];
  const b = samples[(i + 1) % sampleCount];
  const k = f - Math.floor(f);
  out.point.lerpVectors(a.point, b.point, k);
  out.right.lerpVectors(a.right, b.right, k).normalize();
  out.tangent.lerpVectors(a.tangent, b.tangent, k).normalize();
  return out;
}

export const createFrame = (): TrackFrame => ({
  point: new THREE.Vector3(),
  right: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
});

/* ───────────── Esfinge de Gato gigante, atravessada pelo túnel ───────────── */

export function buildCatSphinx(
  path: TrackPath,
  stone: THREE.Material,
  tunnelMaterial: THREE.Material,
  shadows: boolean
): { group: THREE.Group; tunnelStart: number; tunnelEnd: number; paws: THREE.Object3D[] } {
  const group = new THREE.Group();
  const { samples } = path;
  const first = samples.findIndex((s) => s.isTunnel);
  let last = first;
  while (samples[last + 1].isTunnel) last++;
  const bore = samples.slice(first - 8, last + 9);

  const outsideBore = (c: THREE.Vector3): boolean => {
    let best = Infinity;
    let lateral = 0;
    for (const s of bore) {
      const dx = c.x - s.point.x;
      const dz = c.z - s.point.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        lateral = dx * s.right.x + dz * s.right.z;
      }
    }
    if (Math.sqrt(best) > BORE_HALF) return true;
    return c.y > boreTop(lateral);
  };

  const kit = new StoneKit();

  // Corpo: do peito (sul) à anca (nordeste)
  const chest = new THREE.Vector3(0, 0, 22);
  const rump = new THREE.Vector3(33, 0, -64);
  const along = (t: number, lateral: number): { x: number; z: number } => {
    const dx = rump.x - chest.x;
    const dz = rump.z - chest.z;
    const len = Math.hypot(dx, dz);
    return { x: chest.x + dx * t - (dz / len) * lateral, z: chest.z + dz * t + (dx / len) * lateral };
  };
  const body: Blob[] = [
    { ...along(0.13, 0), y: 14, rx: 21, ry: 22, rz: 13 },
    { ...along(0.3, 0), y: 13, rx: 24, ry: 21, rz: 21 },
    { ...along(0.52, 0), y: 12, rx: 22, ry: 20, rz: 23 },
    { ...along(0.78, 0), y: 12, rx: 21, ry: 20, rz: 19 },
    // Ombros e ancas
    { ...along(0.2, -15), y: 13, rx: 9, ry: 15, rz: 12 },
    { ...along(0.2, 15), y: 13, rx: 9, ry: 15, rz: 12 },
    { ...along(0.78, -18), y: 11, rx: 10, ry: 16, rz: 15 },
    { ...along(0.76, 18), y: 13, rx: 9, ry: 15, rz: 14 },
  ];
  // Começa à frente do peito, para a forma se fechar; o túnel é recortado depois
  kit.add(
    sculptAlong(new THREE.Vector3(-1.6, 0, 26.4), rump, 46, body, 2.6, [128, 72]),
    SAND_STONE,
    undefined,
    outsideBore
  );

  // Pernas dianteiras deitadas dos dois lados da pista, com os dedos marcados
  const paws: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const x = side * 20.4;
    const leg: Blob[] = [
      { x, y: 6, z: 30, rx: 6.4, ry: 7, rz: 22 },
      { x, y: 5, z: 56, rx: 6.2, ry: 5.8, rz: 16 },
    ];
    const paw: Blob[] = [{ x: 0, y: 4.6, z: 9, rx: 7.2, ry: 5.8, rz: 8 }];
    for (const toe of [-5, -1.7, 1.7, 5]) {
      paw.push({ x: toe, y: 3.2, z: 15.4 - Math.abs(toe) * 0.25, rx: 1.9, ry: 3.4, rz: 3.2 });
    }
    kit.add(
      sculptAlong(new THREE.Vector3(x, 0, 8), new THREE.Vector3(x, 0, 72.5), 13, leg, 0.7, [64, 30]),
      SAND_LIGHT
    );
    // A pata é uma peça à parte: ela se ergue e bate no chão durante a corrida
    const pawMesh = new StoneKit()
      .add(sculptAlong(new THREE.Vector3(0, 0, 0.6), new THREE.Vector3(0, 0, 19.4), 13, paw, 0.7, [40, 34]), SAND_LIGHT)
      .build(stone, 0.05, shadows);
    pawMesh.position.set(x, 0, 62);
    group.add(pawMesh);
    paws.push(pawMesh);
  }

  // Pata traseira visível e cauda enrolada junto à saída do túnel
  kit.add(ellipsoid({ x: -10, y: 4, z: -48, rx: 8, ry: 5, rz: 12 }), SAND_LIGHT);
  const tail = new THREE.CatmullRomCurve3([
    new THREE.Vector3(31, 9, -58),
    new THREE.Vector3(40, 5, -69),
    new THREE.Vector3(56, 3, -72),
    new THREE.Vector3(69, 2.8, -66),
    new THREE.Vector3(74, 3.2, -60),
  ]);
  kit.add(new THREE.TubeGeometry(tail, 40, 2.9, 14), SAND_STONE);
  kit.add(ellipsoid({ x: 74, y: 3.2, z: -60, rx: 3.1, ry: 3, rz: 3.3 }), SAND_DARK);

  // Pescoço e cabeça, olhando para a reta
  const HX = 0;
  const HY = 47;
  const HZ = 14;
  kit.add(
    sculptAround(
      new THREE.Vector3(1, 33, 10),
      26,
      [
        { x: 1, y: 30, z: 8, rx: 17, ry: 12, rz: 13 },
        { x: 0, y: 39, z: 10, rx: 13, ry: 10, rz: 11 },
      ],
      2.2,
      [48, 28]
    ),
    SAND_STONE
  );
  const face: Blob[] = [{ x: HX, y: HY, z: HZ, rx: 15, ry: 12.6, rz: 12.5 }];
  for (const side of [-1, 1]) {
    face.push(
      { x: HX + side * 9.4, y: HY - 4.2, z: HZ + 5, rx: 5.8, ry: 5.4, rz: 6 },
      { x: HX + side * 3, y: HY - 5.4, z: HZ + 12.2, rx: 4.1, ry: 3.3, rz: 4 },
      { x: HX + side * 6, y: HY + 4.9, z: HZ + 9.4, rx: 4.8, ry: 1.7, rz: 3 }
    );
  }
  face.push(
    { x: HX, y: HY + 0.5, z: HZ + 10.4, rx: 2.7, ry: 6, rz: 4.4 },
    { x: HX, y: HY - 8.6, z: HZ + 10, rx: 3.8, ry: 2.4, rz: 3.6 }
  );
  kit.add(sculptAround(new THREE.Vector3(HX, HY, HZ), 26, face, 0.9, [96, 64]), SAND_LIGHT);

  for (const side of [-1, 1]) {
    // Orelhas triangulares, com o fundo escuro
    const ear = (r: number, h: number) => {
      const g = new THREE.ConeGeometry(r, h, 20, 4);
      g.scale(1, 1, 0.52);
      return g;
    };
    const tilt = new THREE.Matrix4().makeRotationZ(-side * 0.24);
    kit.add(ear(6.6, 14), SAND_LIGHT, { matrix: tilt, x: HX + side * 9.6, y: HY + 14.2, z: HZ - 0.4 });
    kit.add(ear(4.3, 10), SAND_DARK, { matrix: tilt, x: HX + side * 9.5, y: HY + 13.2, z: HZ + 1.9 });
    // Olhos amendoados
    kit.add(ellipsoid({ x: HX + side * 6.2, y: HY + 1.6, z: HZ + 11, rx: 3.3, ry: 2.2, rz: 1.5 }), SAND_DARK);
    kit.add(ellipsoid({ x: HX + side * 6.2, y: HY + 1.6, z: HZ + 11.55, rx: 2.5, ry: 1.75, rz: 1.35 }), 0xf0b64e);
    kit.add(ellipsoid({ x: HX + side * 6, y: HY + 1.6, z: HZ + 12.5, rx: 0.62, ry: 1.6, rz: 0.6 }, 10, 8), 0x2c1a10);
    // Bigodes
    for (const row of [-1, 0, 1]) {
      const whisker = new THREE.CylinderGeometry(0.07, 0.13, 10, 5).rotateZ(Math.PI / 2 + side * row * 0.12);
      kit.add(whisker, 0xf1dcb8, { yaw: side * 0.35, x: HX + side * 10.4, y: HY - 5.6 + row * 0.9, z: HZ + 12.6 });
    }
    // Listras da testa e das bochechas
    for (let i = 0; i < 3; i++) {
      kit.add(
        ellipsoid({ x: HX + side * (1.4 + i * 2.6), y: HY + 9.6 - i * 0.8, z: HZ + 7.2 - i * 0.6, rx: 0.5, ry: 2.6, rz: 1.5 }, 8, 8),
        SAND_DARK
      );
    }
  }
  kit.add(ellipsoid({ x: HX, y: HY - 2.7, z: HZ + 15.6, rx: 1.9, ry: 1.15, rz: 1.1 }), SHADOW_STONE);

  // Portais de pedra nas duas bocas do túnel
  const portal = (index: number, reach: number) => {
    const s = samples[index];
    const shape = new THREE.Shape();
    shape.moveTo(-reach, -1);
    shape.lineTo(-reach, 14.6);
    shape.lineTo(-reach + 3, 17.2);
    shape.lineTo(reach - 3, 17.2);
    shape.lineTo(reach, 14.6);
    shape.lineTo(reach, -1);
    shape.lineTo(BORE_HALF - 0.4, -1);
    for (let i = 0; i <= 20; i++) {
      const lat = (BORE_HALF - 0.4) * Math.cos((i / 20) * Math.PI);
      shape.lineTo(lat, boreTop(lat) - 0.3);
    }
    shape.lineTo(-BORE_HALF + 0.4, -1);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -2);
    kit.add(geo, SAND_DARK, { yaw: Math.atan2(s.tangent.x, s.tangent.z), x: s.point.x, y: 0, z: s.point.z });
  };
  portal(first - 5, 15.4);
  portal(last + 2, 16.6);
  group.add(kit.build(stone, 0.05, shadows));

  // Interior abobadado
  const ring = 22;
  const verts: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const inner = samples.slice(first - 5, last + 3);
  inner.forEach((s, i) => {
    for (let j = 0; j <= ring; j++) {
      const lat = (BORE_HALF - 0.15) * Math.cos((j / ring) * Math.PI);
      const y = j === 0 || j === ring ? -0.6 : boreTop(lat) - 0.15;
      verts.push(s.point.x + s.right.x * lat, y, s.point.z + s.right.z * lat);
      uvs.push(i * 0.11, j * 0.13);
      if (i < inner.length - 1 && j < ring) {
        const p = i * (ring + 1) + j;
        idx.push(p, p + 1, p + ring + 1, p + 1, p + ring + 2, p + ring + 1);
      }
    }
  });
  const vault = new THREE.BufferGeometry();
  vault.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  vault.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  vault.setIndex(idx);
  vault.computeVertexNormals();
  group.add(new THREE.Mesh(vault, tunnelMaterial));

  return { group, tunnelStart: samples[first].s, tunnelEnd: samples[last].s, paws };
}

/* ───────────── Pirâmide e esfinge pequena ───────────── */

export function buildPyramid(stone: THREE.Material, rand: () => number, shadows: boolean): THREE.Mesh {
  const kit = new StoneKit();
  const steps = 30;
  const capFrom = 0.74;
  const stepH = (PYRAMID.height * capFrom) / steps;
  for (let i = 0; i < steps; i++) {
    const size = PYRAMID.base * (1 - (i / steps) * capFrom);
    const tint = new THREE.Color(SAND_STONE).multiplyScalar(0.86 + rand() * 0.2).getHex();
    kit.box(size, stepH + 0.05, size, PYRAMID.x, stepH * (i + 0.5) - 0.6, PYRAMID.z, tint);
  }
  // Topo com o revestimento liso original
  const capBase = PYRAMID.base * (1 - capFrom) + 2.4;
  const capH = PYRAMID.height * (1 - capFrom) + 1.6;
  kit.add(new THREE.ConeGeometry(capBase / Math.SQRT2, capH, 4, 1), 0xf2d6a2, {
    yaw: Math.PI / 4,
    x: PYRAMID.x,
    y: PYRAMID.height * capFrom + capH / 2 - 1.2,
    z: PYRAMID.z,
  });
  // Entrada
  const front = PYRAMID.z + PYRAMID.base * 0.5;
  kit.box(9, 9, 6, PYRAMID.x + 34, 3.6, front - 3, SAND_LIGHT);
  kit.box(5, 6.4, 0.4, PYRAMID.x + 34, 2.6, front + 0.1, 0x2a1a10);
  return kit.build(stone, 0.075, shadows);
}

export function buildSmallSphinx(stone: THREE.Material, x: number, z: number, yaw: number, shadows: boolean): THREE.Mesh {
  const kit = new StoneKit();
  const turn = (g: THREE.BufferGeometry, tint: number) => kit.add(g, tint, { yaw, x, z, y: 0 });
  const box = (w: number, h: number, d: number, bx: number, by: number, bz: number, tint: number) =>
    turn(new THREE.BoxGeometry(w, h, d).translate(bx, by, bz), tint);
  box(15, 2.4, 34, 0, 0.6, 0, SAND_DARK);
  turn(
    sculptAlong(new THREE.Vector3(0, 1.6, -14), new THREE.Vector3(0, 1.6, 8), 12, [
      { x: 0, y: 4, z: -8, rx: 5.6, ry: 5, rz: 6 },
      { x: 0, y: 4.4, z: 0, rx: 4.8, ry: 4.6, rz: 9 },
      { x: 0, y: 5, z: 5, rx: 4.6, ry: 5.6, rz: 3.4 },
    ], 0.8, [30, 20]),
    SAND_STONE
  );
  for (const side of [-1, 1]) box(2.6, 2.4, 12, side * 3.2, 2.9, 10, SAND_STONE);
  // Toucado nemes e rosto
  turn(new THREE.CylinderGeometry(3, 5.2, 7, 8).translate(0, 11.6, 5), SAND_LIGHT);
  turn(ellipsoid({ x: 0, y: 12.4, z: 7.6, rx: 2.5, ry: 3, rz: 2.2 }), SAND_STONE);
  box(0.8, 2.4, 0.8, 0, 8.8, 9.2, SAND_DARK);
  return kit.build(stone, 0.12, shadows);
}

/* ───────────── Arcadas sob viaduto, rampas e ponte ───────────── */

export function buildArcades(
  path: TrackPath,
  groundHeight: (x: number, z: number) => number,
  stone: THREE.Material,
  shadows: boolean
): THREE.Mesh {
  const kit = new StoneKit();
  const { samples, sampleCount, totalLength } = path;
  const raised = (i: number) => {
    const s = samples[((i % sampleCount) + sampleCount) % sampleCount];
    return (s.isBridge || s.isRamp) && !s.isJumpGap;
  };
  const frame = createFrame();
  const PIER = 3.4;

  for (let i = 0; i < sampleCount; i++) {
    if (!raised(i) || raised(i - 1)) continue;
    let end = i;
    while (raised(end + 1)) end++;
    const from = samples[i].s - 2;
    const run = samples[end].s + totalLength / sampleCount - from;
    const bays = Math.max(1, Math.round(run / 17));
    const bay = run / bays;

    for (let b = 0; b <= bays; b++) {
      frameAt(path, from + b * bay, frame);
      const deck = frame.point.y - 1;
      const base = groundHeight(frame.point.x, frame.point.z) - 3;
      const half = path.getSampleAtS(from + b * bay).roadHalfWidth;
      if (deck - base > 0.6) {
        kit.box(half * 2 + 2.2, deck - base, PIER, frame.point.x, (deck + base) / 2, frame.point.z, SAND_STONE,
          Math.atan2(frame.tangent.x, frame.tangent.z));
        kit.box(half * 2 + 3.2, 1.1, PIER + 1, frame.point.x, deck - 0.55, frame.point.z, SAND_LIGHT,
          Math.atan2(frame.tangent.x, frame.tangent.z));
      }
      if (b === bays) continue;

      // Vão em arco, curvado junto com a pista
      const mid = frameAt(path, from + (b + 0.5) * bay, frame).point;
      const clearance = mid.y - 1 - groundHeight(mid.x, mid.z);
      const radius = (bay - PIER) / 2;
      const rise = Math.min(radius, clearance - 2);
      const top = rise + 1.6;
      const shape = new THREE.Shape();
      const cols = 8;
      shape.moveTo(0, 0);
      for (let k = 1; k <= cols; k++) shape.lineTo((k / cols) * bay, 0);
      if (rise > 1.4) {
        shape.lineTo(bay, -top);
        for (let k = 0; k <= 14; k++) {
          const a = (k / 14) * Math.PI;
          shape.lineTo(bay / 2 + Math.cos(a) * radius, -top + Math.sin(a) * rise);
        }
        shape.lineTo(0, -top);
      } else {
        const depth = Math.max(1.4, clearance + 2.5);
        shape.lineTo(bay, -depth);
        shape.lineTo(0, -depth);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const s = from + b * bay + pos.getX(v);
        const half2 = path.getSampleAtS(s).roadHalfWidth + 0.5;
        const lat = (pos.getZ(v) * 2 - 1) * half2;
        frameAt(path, s, frame);
        pos.setXYZ(
          v,
          frame.point.x + frame.right.x * lat,
          frame.point.y - 1 + pos.getY(v),
          frame.point.z + frame.right.z * lat
        );
      }
      geo.computeVertexNormals();
      kit.add(geo, SAND_STONE);
    }
    i = end;
  }
  return kit.build(stone, 0.075, shadows);
}

/** Arco antigo em ruínas sobre a pista. */
export function buildAncientArch(path: TrackPath, s: number, stone: THREE.Material, shadows: boolean): THREE.Mesh {
  const kit = new StoneKit();
  const f = frameAt(path, s, createFrame());
  const yaw = Math.atan2(f.tangent.x, f.tangent.z);
  const part = (w: number, h: number, d: number, x: number, y: number, tint: number) =>
    kit.add(new THREE.BoxGeometry(w, h, d).translate(x, y, 0), tint, { yaw, x: f.point.x, y: f.point.y - 1, z: f.point.z });
  for (const side of [-1, 1]) {
    part(5.4, 15, 6, side * 15.4, 7.5, SAND_STONE);
    part(6.4, 1.6, 7, side * 15.4, 0.8, SAND_DARK);
    part(6.2, 1.2, 6.8, side * 15.4, 13.4, SAND_LIGHT);
    part(4.4, 2.2, 5.4, side * 11.6, 14.2, SAND_STONE);
  }
  part(35, 3.4, 5.6, 0, 16.8, SAND_STONE);
  part(20, 1.8, 5, -5, 19.2, SAND_DARK);
  part(7, 1.4, 4.6, -9, 20.7, SAND_STONE);
  return kit.build(stone, 0.11, shadows);
}
