import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { NitroPickup } from './types';
import type { TreeSpot } from './treeLoader';
import type { TireStackSpot, YarnBallSpot } from './sceneryPropsLoader';
import { createPawBoostPadSystem } from './pawBoostPad';
import { createDesertEvents } from './desertEvents';
import { createGrandstandBuilder } from './grandstand';
import {
  buildRoadMeshes,
  createBoostPadPlacer,
  createHazardPlacer,
  createTrackPath,
  FINISH_S,
  ROAD_HALF_WIDTH,
  type TrackData,
} from './trackCore';
import {
  boxProjectUv,
  createCarvedTexture,
  createMasonryTexture,
  createSandTexture,
  createSignTexture,
  createStrataTexture,
  ellipsoid,
  seededRandom,
  StoneKit,
} from './desertKit';
import {
  buildAncientArch,
  buildArcades,
  buildCatSphinx,
  buildPyramid,
  buildSmallSphinx,
  createFrame,
  frameAt,
} from './desertLandmarks';
import {
  canyonWallAt,
  classifyDesertSection,
  createDesertControlPoints,
  JUMP_LIP_X,
  OASIS,
  PODIUM,
  PYRAMID,
} from './desertLayout';

type TrackPath = ReturnType<typeof createTrackPath>;
const smooth = THREE.MathUtils.smoothstep;

/** Fração da volta em que ficam as linhas de caixas de itens */
const ITEM_ROWS = [0.185, 0.46, 0.78, 0.952] as const;

/* ───────────── Relevo: dunas, cânion e áreas planas ───────────── */

const FLATS: ReadonlyArray<readonly [x: number, z: number, radius: number, height: number]> = [
  [PODIUM.x, PODIUM.z - 14, 44, -0.08],
  [OASIS.x, OASIS.z, 30, -0.05],
  [PYRAMID.x, PYRAMID.z, 82, -0.3],
  [0, 95, 48, -0.08],
  [6, -18, 58, -0.08],
  [-62, -14, 30, -0.2],
];

function createGroundHeight(path: TrackPath): (x: number, z: number) => number {
  const marks = path.samples
    .filter((_, i) => i % 2 === 0)
    .map((s) => {
      const open = s.isBridge || s.isRamp || s.isJumpGap;
      return { x: s.point.x, z: s.point.z, y: open ? -0.6 : s.point.y - 0.9, wall: open ? 0 : canyonWallAt(s.point), open };
    });

  return (x, z) => {
    let nearest = Infinity;
    let sumW = 0;
    let sumY = 0;
    let sumWall = 0;
    let sumOpen = 0;
    for (const m of marks) {
      const d2 = (x - m.x) ** 2 + (z - m.z) ** 2 + 0.5;
      if (d2 < nearest) nearest = d2;
      const w = 1 / (d2 * d2 * d2);
      sumW += w;
      sumY += m.y * w;
      sumWall += m.wall * w;
      if (m.open) sumOpen += w;
    }
    const d = Math.sqrt(nearest);
    const shoulder = sumY / sumW;
    const wall = sumWall / sumW;
    const open = sumOpen / sumW;

    const far = smooth(d, 40, 190);
    const dunes =
      (Math.sin(x * 0.021 + z * 0.012) * Math.cos(z * 0.026 - x * 0.007) * 0.5 + 0.5) * (2.6 + far * 15) +
      Math.sin(x * 0.06 + z * 0.045) * (0.5 + far * 1.4);
    let base = dunes * smooth(d, 18, 60);
    for (const [fx, fz, radius, height] of FLATS) {
      const k = 1 - smooth(Math.hypot(x - fx, z - fz), radius * 0.72, radius);
      base += (height - base) * k;
    }

    const fall = 9 + Math.max(0, shoulder) * 1.25;
    let h = THREE.MathUtils.lerp(shoulder, base, smooth(d, 16.6, 16.6 + fall));

    // Paredão em degraus, afastado das muretas
    if (wall > 0.02) {
      const jag = Math.sin(x * 0.19) * 1.6 + Math.sin(z * 0.23 + x * 0.05) * 1.6;
      const k = smooth(d + jag, 19, 31) * (1 - smooth(d, 50, 96)) * wall * (1 - open);
      const steps = 3;
      const f = k * steps;
      const terrace = (Math.floor(f) + smooth(f - Math.floor(f), 0.35, 0.75)) / steps;
      h += terrace * (17 + Math.sin(x * 0.045 + z * 0.06) * 3.5);
    }
    return h;
  };
}

function buildTerrain(
  groundHeight: (x: number, z: number) => number,
  sand: THREE.Material,
  rockMaterial: THREE.Material
): THREE.Group {
  // Malha fina perto da pista e larga no horizonte
  const axis = (center: number, inner: number, outer: number, cells: number, outerCells: number): number[] => {
    const list: number[] = [];
    for (let i = outerCells; i > 0; i--) list.push(center - inner - (outer - inner) * (i / outerCells) ** 1.5);
    for (let i = 0; i <= cells; i++) list.push(center - inner + (i / cells) * inner * 2);
    for (let i = 1; i <= outerCells; i++) list.push(center + inner + (outer - inner) * (i / outerCells) ** 1.5);
    return list;
  };
  const xs = axis(-8, 222, 405, 134, 12);
  const zs = axis(36, 212, 405, 128, 12);
  const pos = new Float32Array(xs.length * zs.length * 3);
  zs.forEach((z, j) =>
    xs.forEach((x, i) => {
      const o = (j * xs.length + i) * 3;
      pos[o] = x;
      pos[o + 1] = groundHeight(x, z);
      pos[o + 2] = z;
    })
  );
  const idx: number[] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const a = j * xs.length + i;
      idx.push(a, a + xs.length, a + 1, a + 1, a + xs.length, a + xs.length + 1);
    }
  }
  const smoothGeo = new THREE.BufferGeometry();
  smoothGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  smoothGeo.setIndex(idx);
  smoothGeo.computeVertexNormals();
  const geo = smoothGeo.toNonIndexed();
  smoothGeo.dispose();
  boxProjectUv(geo, 0.055);

  // Areia no plano, rocha em camadas nas encostas
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  const colors = new Float32Array(p.count * 3);
  const sandA = new THREE.Color(0xdcab69);
  const sandB = new THREE.Color(0xc98f50);
  const rock = [0xb8773f, 0xc98a50, 0x9d6033, 0xd09a60, 0xab6a38].map((c) => new THREE.Color(c));
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    c.lerpColors(sandA, sandB, 0.5 + 0.5 * Math.sin(x * 0.043 + Math.sin(z * 0.031) * 2));
    const steep = 1 - smooth(n.getY(i), 0.72, 0.9);
    if (steep > 0) {
      const band = Math.abs(Math.floor((y + Math.sin(x * 0.07 + z * 0.05) * 0.7) / 1.7)) % rock.length;
      c.lerp(rock[band], steep);
    }
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // As encostas usam a textura de rocha; o resto, a de areia
  const sandIdx: number[] = [];
  const rockIdx: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const up = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    (up < 0.8 ? rockIdx : sandIdx).push(i, i + 1, i + 2);
  }
  const group = new THREE.Group();
  for (const [index, material] of [[sandIdx, sand], [rockIdx, rockMaterial]] as const) {
    const part = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color'] as const) {
      const src = geo.getAttribute(name) as THREE.BufferAttribute;
      const size = src.itemSize;
      const data = new Float32Array(index.length * size);
      index.forEach((v, k) => {
        for (let q = 0; q < size; q++) data[k * size + q] = src.array[v * size + q];
      });
      part.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    const mesh = new THREE.Mesh(part, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  geo.dispose();
  return group;
}

/* ───────────── Montagem ───────────── */

export function buildDesertTrack(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): TrackData {
  const path = createTrackPath(createDesertControlPoints(), classifyDesertSection);
  const { curve, totalLength, samples, sampleCount, bounds, minimapPath, toMinimap, getSampleAtS, projectToTrack } = path;
  const rand = seededRandom(7331);
  const shadows = !isSoftwareGl;
  const aniso = textures.asphalt.anisotropy;

  const groundGroup = new THREE.Group();
  scene.add(groundGroup);

  const masonry = createMasonryTexture(aniso);
  const stone = new THREE.MeshStandardMaterial({ map: masonry, vertexColors: true, roughness: 0.92, metalness: 0 });
  const rockMat = new THREE.MeshStandardMaterial({
    map: createStrataTexture(aniso),
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  const sandMat = new THREE.MeshStandardMaterial({
    map: createSandTexture(aniso),
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
  });
  const paintedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });

  const groundHeight = createGroundHeight(path);
  groundGroup.add(buildTerrain(groundHeight, sandMat, rockMat));

  const asphaltMaterial = buildRoadMeshes(groundGroup, path, textures, isSoftwareGl, {
    elevatedMaterial: new THREE.MeshStandardMaterial({
      map: textures.asphalt,
      roughness: 0.96,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    deckMaterial: new THREE.MeshStandardMaterial({ color: 0xa97a4a, roughness: 0.95 }),
    barrierMaterial: new THREE.MeshStandardMaterial({
      map: textures.concreteBarrier,
      color: 0xf0d3a8,
      roughness: 0.85,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    fence: true,
  });

  // Marcos do cenário
  const tunnelMat = new THREE.MeshStandardMaterial({
    map: masonry,
    color: 0xd9924c,
    emissive: 0xff8a2c,
    emissiveMap: masonry,
    emissiveIntensity: 0.34,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const sphinx = buildCatSphinx(
    path,
    new THREE.MeshStandardMaterial({ map: createCarvedTexture(aniso), vertexColors: true, roughness: 0.94, metalness: 0 }),
    tunnelMat,
    shadows
  );
  groundGroup.add(sphinx.group);
  groundGroup.add(buildPyramid(stone, rand, shadows));
  groundGroup.add(buildSmallSphinx(stone, -64, -14, Math.PI * 0.14, shadows));
  groundGroup.add(buildArcades(path, groundHeight, stone, shadows));
  groundGroup.add(buildAncientArch(path, totalLength * 0.862, stone, shadows));

  buildStartArea(groundGroup, path, textures, stone, paintedMat, shadows);
  const buildGrandstand = createGrandstandBuilder(groundGroup, textures, isSoftwareGl);
  const grandstand = { x: 27, z: 104, rotY: -Math.PI / 2, length: 30 };
  buildGrandstand(grandstand.x, grandstand.z, grandstand.rotY, grandstand.length);

  addRoadArrows(groundGroup, path);
  addChevronBoards(groundGroup, path, paintedMat);
  const nightLampGroup = addTorches(groundGroup, path, sphinx, stone);

  /* Áreas onde nada pode nascer: pista, marcos, pódio e o caminho da câmera final */
  const keepOut: Array<[number, number, number]> = [
    [PODIUM.x, PODIUM.z - 14, 44],
    [PYRAMID.x, PYRAMID.z, 76],
    [-64, -14, 21],
    [grandstand.x, grandstand.z, 20],
    [-30, 104, 32],
    [6, 30, 44],
    [14, -22, 48],
    [56, -66, 20],
  ];
  const isFree = (x: number, z: number, radius: number): boolean => {
    if (keepOut.some(([kx, kz, kr]) => (x - kx) ** 2 + (z - kz) ** 2 < (kr + radius) ** 2)) return false;
    return samples.every((s, i) => i % 3 !== 0 || (x - s.point.x) ** 2 + (z - s.point.z) ** 2 > (15.5 + radius) ** 2);
  };
  const scatter = (count: number, radius: number, use: (x: number, y: number, z: number) => void, accept?: (y: number, x: number, z: number) => boolean) => {
    for (let tries = 0, done = 0; tries < count * 14 && done < count; tries++) {
      const s = samples[Math.floor(rand() * sampleCount)];
      const side = rand() < 0.5 ? -1 : 1;
      const off = 17 + radius + rand() ** 1.6 * 85;
      const x = s.point.x + s.right.x * side * off;
      const z = s.point.z + s.right.z * side * off;
      if (!isFree(x, z, radius) || (x - OASIS.x) ** 2 + (z - OASIS.z) ** 2 < 17 ** 2) continue;
      const y = groundHeight(x, z);
      if (accept && !accept(y, x, z)) continue;
      use(x, y, z);
      done++;
    }
  };
  const scatterInstances = (
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
    radius: number,
    size: () => [number, number, number],
    sink: number,
    tint?: () => THREE.Color
  ) => {
    const inst = new THREE.InstancedMesh(geo, material, count);
    const dummy = new THREE.Object3D();
    let n = 0;
    scatter(count, radius, (x, y, z) => {
      dummy.position.set(x, y - sink, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(...size());
      dummy.updateMatrix();
      inst.setMatrixAt(n, dummy.matrix);
      if (tint) inst.setColorAt(n, tint());
      n++;
    });
    inst.count = n;
    inst.castShadow = shadows;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    groundGroup.add(inst);
  };

  // Pedras do cânion, cactos e capim seco
  const boulder = new THREE.IcosahedronGeometry(1, 2);
  const bp = boulder.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    const k = 0.86 + 0.16 * Math.sin(x * 3.1 + y * 2.3) * Math.cos(z * 3.7 - y) + 0.05 * Math.round(Math.sin(y * 9));
    bp.setXYZ(i, x * k, y * k * 0.78, z * k);
  }
  boulder.computeVertexNormals();
  boxProjectUv(boulder, 0.5);
  const white = new Float32Array(bp.count * 3).fill(1);
  boulder.setAttribute('color', new THREE.BufferAttribute(white, 3));
  const rockTints = [0xb8773f, 0xc98a50, 0xa9683a].map((c) => new THREE.Color(c));
  scatterInstances(boulder, rockMat, 150, 2.4, () => {
    const s = 0.8 + rand() ** 2 * 3.4;
    return [s * (0.8 + rand() * 0.6), s * (0.7 + rand() * 0.5), s];
  }, 0.4, () => rockTints[Math.floor(rand() * rockTints.length)]);

  scatterInstances(buildCactus(), paintedMat, 46, 1.6, () => {
    const s = 0.75 + rand() * 0.65;
    return [s, s, s];
  }, 0.15);
  scatterInstances(buildDryGrass(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), 230, 0.8, () => {
    const s = 0.7 + rand() * 0.9;
    return [s, s * (0.7 + rand() * 0.5), s];
  }, 0.05);

  // Ruínas perto da pirâmide
  const ruins = new StoneKit();
  for (const [x, z, h] of [[-88, -20, 7], [-94, -14, 4.4], [-100, -22, 9], [-52, -40, 5], [-108, -12, 3], [-84, -8, 2.4]] as const) {
    if (!isFree(x, z, 1)) continue;
    ruins.add(new THREE.CylinderGeometry(1.25, 1.45, h, 12), 0xd8a869, { x, y: h / 2 - 0.4, z });
    ruins.box(3.6, 0.8, 3.6, x, 0, z, 0xa87442);
    if (h > 6) ruins.box(3.4, 0.9, 3.4, x, h - 0.1, z, 0xe6bd80);
  }
  groundGroup.add(ruins.build(stone, 0.14, shadows));

  // Oásis
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(OASIS.radius * 0.62, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: textures.water, color: 0x7fc6c2, roughness: 0.12, metalness: 0.1 })
  );
  water.position.set(OASIS.x, 0.06, OASIS.z);
  water.scale.set(1.25, 1, 0.85);
  water.receiveShadow = true;
  groundGroup.add(water);
  const shore = new StoneKit();
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const k = 0.62 * (0.98 + rand() * 0.12) * OASIS.radius;
    const r = 0.7 + rand() * 0.8;
    shore.add(ellipsoid({ x: 0, y: 0, z: 0, rx: r * 1.3, ry: r * 0.7, rz: r }, 8, 6), 0xb98550, {
      x: OASIS.x + Math.cos(a) * k * 1.25, y: 0, z: OASIS.z + Math.sin(a) * k * 0.85, yaw: a,
    });
  }
  groundGroup.add(shore.build(rockMat, 0.3, false));

  // Palmeiras no oásis e no fundo plano do vale do viaduto
  const treeSpots: TreeSpot[] = [];
  const palm = (x: number, z: number, scale: number) =>
    treeSpots.push({ x, z, zone: 'desert', scale, yaw: rand() * Math.PI * 2 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const k = OASIS.radius * (0.84 + rand() * 0.24);
    palm(OASIS.x + Math.cos(a) * k * 1.15, OASIS.z + Math.sin(a) * k, 0.62 + rand() * 0.34);
  }
  for (let tries = 0; tries < 160 && treeSpots.length < 19; tries++) {
    const x = -10 + rand() * 105;
    const z = -110 + rand() * 32;
    if (Math.abs(groundHeight(x, z)) < 0.8 && isFree(x, z, 1.5)) palm(x, z, 0.6 + rand() * 0.35);
  }

  // Pilhas de pneus nas curvas baixas e novelos junto aos boxes
  const tireSpots: TireStackSpot[] = [];
  for (const [f, side] of [[0.232, -1], [0.262, -1], [0.282, -1], [0.884, 1], [0.905, -1], [0.93, -1], [0.965, -1]] as const) {
    const s = getSampleAtS(f * totalLength);
    const x = s.point.x + s.right.x * side * 16.4;
    const z = s.point.z + s.right.z * side * 16.4;
    if (Math.abs(groundHeight(x, z)) < 1) tireSpots.push({ x, z, scale: 0.9, yaw: Math.atan2(-s.right.x * side, -s.right.z * side) });
  }
  const yarnSpots: YarnBallSpot[] = [
    { x: -17.6, z: 62, radius: 1.5, color: 0xef4444, yaw: 0.4, useGlb: true },
    { x: 17.4, z: 84, radius: 1.3, color: 0x3b82f6, yaw: 1.7, useGlb: true },
    { x: -46, z: 96, radius: 1.6, color: 0xf59e0b, yaw: 2.6, useGlb: true },
  ];

  // Óleo, água e areia movediça
  const { hazards, placeHazard } = createHazardPlacer(groundGroup, path, textures);
  placeHazard('oil_descida', 'oil', 0.214, -2.6, 6.4, 9.5);
  placeHazard('areia_movedica_leste', 'mud', 0.302, 4.2, 6.4, 11);
  placeHazard('areia_movedica_oeste', 'mud', 0.765, -4, 6.4, 11);
  placeHazard('agua_oeste', 'water', 0.812, 2.4, 8.1, 12.8);
  placeHazard('oil_grampo', 'oil', 0.9, -2.4, 6.2, 9);
  const quicksand = createQuicksandTexture();
  for (const h of hazards) {
    if (h.type !== 'mud') continue;
    const mat = h.mesh!.material as THREE.MeshStandardMaterial;
    mat.map = quicksand;
    mat.roughness = 1;
  }

  // Patinhas de turbo, com a de lançamento na borda do salto
  const pawBoostSystem = createPawBoostPadSystem();
  const { boostPads, placeBoostPad } = createBoostPadPlacer(groundGroup, path, pawBoostSystem);
  placeBoostPad('boost_reta', 0.034, -2.6, 5.6, 10, 15);
  placeBoostPad('boost_esfinge', 0.08, 2.4, 5.6, 10, 16);
  placeBoostPad('boost_saida_tunel', 0.166, 0, 5.8, 10.5, 16);
  placeBoostPad('boost_canion', 0.335, 0, 5.8, 10.5, 17);
  placeBoostPad('boost_canion_alto', 0.43, -1.8, 5.8, 10.5, 17);
  placeBoostPad('boost_viaduto', 0.503, 2, 5.8, 10.5, 16);
  placeBoostPad('boost_viaduto_fim', 0.578, -2, 5.8, 10.5, 16);
  const lip = samples.find((s) => s.isRamp && s.point.x < -91.2 && s.point.x > JUMP_LIP_X)!;
  placeBoostPad('boost_launch', lip.s / totalLength, 0, 13.5, 11.5, 22, true);
  placeBoostPad('boost_pouso', 0.703, 0, 7, 12, 18);
  placeBoostPad('boost_arco', 0.846, 0, 5.8, 10.5, 16);
  placeBoostPad('boost_final', 0.972, -1.8, 5.8, 10.5, 17);

  // Escaravelhos dourados: nitro extra
  const nitroPickups: NitroPickup[] = [];
  const scarab = buildScarab();
  const scarabMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.75,
    emissive: 0xff9d1e,
    emissiveIntensity: 0.28,
  });
  const scarabRows: ReadonlyArray<readonly [number, number]> = [
    [0.255, 5], [0.262, 5.4], [0.38, -4.6], [0.412, 4.4], [0.54, 5.2], [0.546, 0], [0.735, 3.6], [0.832, -4.8], [0.925, 5],
  ];
  scarabRows.forEach(([f, lateral], i) => {
    const s = getSampleAtS(f * totalLength);
    const position = s.point.clone().addScaledVector(s.right, lateral);
    position.y += 1.5;
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(scarab, scarabMat));
    mesh.position.copy(position);
    groundGroup.add(mesh);
    nitroPickups.push({ id: `escaravelho_${i}`, s: s.s, lateral, position, respawnTimer: 0, mesh });
  });

  const start = getSampleAtS(FINISH_S);
  const tunnel = getSampleAtS(sphinx.tunnelStart);
  return {
    id: 'deserto',
    events: createDesertEvents(groundGroup, path, { paws: sphinx.paws, pawS: 78, rockMaterial: rockMat }),
    itemRows: ITEM_ROWS,
    curve,
    totalLength,
    samples,
    sampleCount,
    hazards,
    boostPads,
    nitroPickups,
    minimapPath,
    minimapMeta: {
      riverPath: [],
      startPoint: toMinimap(start.point.x, start.point.z),
      spiralPoint: toMinimap(PYRAMID.x, PYRAMID.z),
      tunnelPoint: toMinimap(tunnel.point.x, tunnel.point.z),
    },
    bounds,
    getSampleAtS,
    projectToTrack,
    groundGroup,
    animatedFlags: [],
    animatedWaterTex: textures.water,
    animatedBoostTex: textures.boostPad,
    pawBoostSystem,
    animatedTail: null,
    animatedYarn: null,
    treeSpots,
    sceneryProps: {
      trophyPosition: { x: PODIUM.x, z: PODIUM.z, yaw: Math.PI },
      trophyStand: { x: PODIUM.x - 16.1, z: PODIUM.z - 2.5 },
      fishSpots: [],
      yarnSpots,
      catnipSpots: [],
      tireSpots,
      grandstandSpots: [grandstand],
    },
    asphaltMaterial,
    nightLampGroup,
    podiumFocus: { x: PODIUM.x, y: 4.5, z: PODIUM.z, yaw: Math.PI },
    trophyStand: { x: PODIUM.x - 16.1, z: PODIUM.z - 2.5 },
    canLaunchFrom: (pos) => pos.x <= JUMP_LIP_X + 3.4 && pos.z > -64 && pos.z < -36,
  };
}

/* ───────────── Largada: portal, boxes e torre ───────────── */

function buildStartArea(
  group: THREE.Group,
  path: TrackPath,
  textures: ProceduralTextureSet,
  stone: THREE.Material,
  painted: THREE.Material,
  shadows: boolean
): void {
  const finish = path.getSampleAtS(FINISH_S);
  const { x, z } = finish.point;
  const gate = new StoneKit();
  for (const side of [-1, 1]) {
    gate.add(new THREE.CylinderGeometry(1.9, 3.1, 12.5, 4).rotateY(Math.PI / 4), 0xd8a869, { x: x + side * 14.4, y: 6, z });
    gate.box(6, 1.4, 5.4, x + side * 14.4, 0.6, z, 0xa87442);
    gate.box(4.2, 1.1, 4, x + side * 14.4, 12.6, z, 0xe6bd80);
  }
  group.add(gate.build(stone, 0.14, shadows));

  const sign = createSignTexture(1024, 176, (ctx, w, h) => {
    ctx.fillStyle = '#5b1a14';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f2b84b';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#fff3d6';
    ctx.font = '900 92px "Baloo 2", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LARGADA • CHEGADA', w / 2, h / 2 + 6);
  });
  const signFace = new THREE.MeshStandardMaterial({ map: sign, roughness: 0.6 });
  const signSide = new THREE.MeshStandardMaterial({ color: 0x3d120e, roughness: 0.7 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(26, 4.4, 1.3), [signSide, signSide, signSide, signSide, signFace, signFace]);
  board.position.set(x, 10.4, z);
  board.castShadow = shadows;
  group.add(board);

  const offset = { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 3.4).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: textures.checker, roughness: 0.72, ...offset })
  );
  line.position.set(x, finish.point.y + 0.08, z);
  group.add(line);

  // Marcas do grid (a reta corre para -Z)
  const marks = new StoneKit();
  for (const [lat, back] of [[-3.8, 6], [3.8, 10], [-3.8, 14], [3.8, 18]]) {
    const gz = z + back;
    marks.add(new THREE.PlaneGeometry(3.4, 0.34).rotateX(-Math.PI / 2), 0xf8fafc, { x: x + lat, y: finish.point.y + 0.07, z: gz - 1.45 });
    for (const side of [-1.55, 1.55]) {
      marks.add(new THREE.PlaneGeometry(0.34, 2.3).rotateX(-Math.PI / 2), 0xf8fafc, { x: x + lat + side, y: finish.point.y + 0.07, z: gz - 0.35 });
    }
  }
  const markMesh = marks.build(new THREE.MeshBasicMaterial({ vertexColors: true, ...offset }), 1, false);
  group.add(markMesh);

  // Boxes à esquerda da reta, com portas abertas para a pista, e a torre de controle
  const pits = new StoneKit();
  const px = -25;
  pits.box(26, 0.3, 72, px + 1, 0, 98, 0x8b8780);
  for (const [pz, floors] of [[116, 1], [84, 2]] as const) {
    const h = 5.4 * floors;
    pits.box(12, h, 26, px - 3, h / 2, pz, 0xcfc9bd);
    pits.box(15.4, 0.7, 27.6, px - 2.2, h + 0.3, pz, 0x5f6670);
    pits.box(0.3, 0.9, 26, px + 3.2, h - 0.6, pz, 0xc7352b);
    for (let i = 0; i < 4; i++) {
      const dz = pz - 9.6 + i * 6.4;
      pits.box(0.3, 3.7, 4.7, px + 3.1, 1.95, dz, 0x24282f);
      if (floors === 2) pits.box(0.3, 2.4, 5.2, px + 3.1, 7.7, dz, 0x5a86a8);
    }
  }
  const tx = 27;
  pits.box(24, 0.3, 58, tx, 0, 100, 0x8b8780);
  pits.box(6.4, 11, 6.4, tx, 5.4, 78, 0xcfc9bd);
  pits.box(8.4, 3.4, 8.4, tx, 12.4, 78, 0x4e7596);
  pits.box(9.6, 0.7, 9.6, tx, 14.4, 78, 0x5f6670);
  group.add(pits.build(painted, 0.1, shadows));
}

/* ───────────── Sinalização ───────────── */

function addRoadArrows(group: THREE.Group, path: TrackPath): void {
  const verts: number[] = [];
  const idx: number[] = [];
  const f = createFrame();
  const put = (s: number, lat: number) => {
    frameAt(path, s, f);
    verts.push(f.point.x + f.right.x * lat, f.point.y + 0.09, f.point.z + f.right.z * lat);
  };
  const lipS = path.samples.find((s) => s.isJumpGap)!.s;
  for (let i = 0; i < 6; i++) {
    const tip = lipS - 17 - i * 6;
    for (const side of [-1, 1]) {
      const o = verts.length / 3;
      put(tip, 0);
      put(tip - 3, side * 3.4);
      put(tip - 4.6, side * 3.4);
      put(tip - 1.6, 0);
      if (side < 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      else idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  group.add(
    new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0xffc21a,
        emissive: 0xffa200,
        emissiveIntensity: 0.35,
        roughness: 0.6,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    )
  );
}

function addChevronBoards(group: THREE.Group, path: TrackPath, painted: THREE.Material): void {
  const chevron = createSignTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f4e7cb';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c0301f';
    ctx.lineWidth = 24;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(40 + i * 72, 12);
      ctx.lineTo(82 + i * 72, h / 2);
      ctx.lineTo(40 + i * 72, h - 12);
      ctx.stroke();
    }
  });
  // Lado de fora das curvas fechadas; o desenho aponta para dentro da curva
  const spots = [0.13, 0.172, 0.19, 0.258, 0.272, 0.29, 0.37, 0.418, 0.468, 0.482, 0.602, 0.622, 0.757, 0.772, 0.81, 0.872, 0.89, 0.985];
  const f = createFrame();
  const ahead = createFrame();
  const plane = new THREE.PlaneGeometry(5, 2.5);
  const faces = { left: [] as THREE.Matrix4[], right: [] as THREE.Matrix4[] };
  const posts = new StoneKit();
  const m = new THREE.Object3D();
  for (const spot of spots) {
    const s = spot * path.totalLength;
    if (path.getSampleAtS(s).isTunnel) continue;
    frameAt(path, s, f);
    frameAt(path, s + 14, ahead);
    const turn = Math.sign(ahead.tangent.x * f.right.x + ahead.tangent.z * f.right.z) || 1;
    const lat = -turn * (path.getSampleAtS(s).roadHalfWidth + 2.5);
    m.position.set(f.point.x + f.right.x * lat, f.point.y + 5.6, f.point.z + f.right.z * lat);
    // Virada para quem chega
    m.rotation.set(0, Math.atan2(-f.tangent.x + f.right.x * turn * 0.7, -f.tangent.z + f.right.z * turn * 0.7), 0);
    m.updateMatrix();
    (turn > 0 ? faces.right : faces.left).push(m.matrix.clone());
    posts.add(new THREE.BoxGeometry(0.3, 6.6, 0.3), 0x5b4630, { x: m.position.x, y: m.position.y - 3, z: m.position.z });
  }
  group.add(posts.build(painted, 0.2, false));
  const mirrored = chevron.clone();
  mirrored.wrapS = THREE.RepeatWrapping;
  mirrored.repeat.x = -1;
  mirrored.needsUpdate = true;
  for (const [list, map] of [[faces.right, chevron], [faces.left, mirrored]] as const) {
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(plane, new THREE.MeshStandardMaterial({ map, roughness: 0.7, side: THREE.DoubleSide }), list.length);
    list.forEach((mat, i) => inst.setMatrixAt(i, mat));
    inst.computeBoundingSphere();
    group.add(inst);
  }
}

/** Tochas do túnel e da pista; à noite acendem também as poças de luz no chão. */
function addTorches(
  group: THREE.Group,
  path: TrackPath,
  tunnel: { tunnelStart: number; tunnelEnd: number },
  stone: THREE.Material
): THREE.Group {
  const f = createFrame();
  const kit = new StoneKit();
  const flames: THREE.Vector3[] = [];
  const pools: THREE.Vector3[] = [];
  for (let s = tunnel.tunnelStart + 5; s < tunnel.tunnelEnd - 3; s += 11) {
    frameAt(path, s, f);
    for (const side of [-1, 1]) {
      const p = f.point.clone().addScaledVector(f.right, side * 11.9);
      kit.add(new THREE.CylinderGeometry(0.42, 0.16, 1.5, 7), 0x4a2f1c, { x: p.x, y: 4.6, z: p.z });
      flames.push(p.setY(5.9));
    }
  }
  const nightGlow = new THREE.Group();
  nightGlow.visible = false;
  for (let i = 0; i < 34; i++) {
    const s = (i / 34) * path.totalLength;
    const sample = path.getSampleAtS(s);
    if (sample.isTunnel || sample.isJumpGap || sample.isRamp) continue;
    frameAt(path, s, f);
    for (const side of [-1, 1]) {
      const p = f.point.clone().addScaledVector(f.right, side * (sample.roadHalfWidth + 2.3));
      kit.add(new THREE.CylinderGeometry(0.5, 0.75, 6.4, 6), 0xb98550, { x: p.x, y: p.y + 2.2, z: p.z });
      kit.add(new THREE.CylinderGeometry(1, 0.5, 0.9, 8), 0x6b4527, { x: p.x, y: p.y + 5.7, z: p.z });
      flames.push(new THREE.Vector3(p.x, p.y + 6.9, p.z));
      pools.push(f.point.clone().addScaledVector(f.right, side * 6).setY(f.point.y + 0.12));
    }
  }
  group.add(kit.build(stone, 0.2, false));

  const flameGeo = new THREE.SphereGeometry(1, 9, 8);
  const fp = flameGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    const y = fp.getY(i);
    const taper = y > 0 ? 1 - y * 0.8 : 1;
    fp.setXYZ(i, fp.getX(i) * 0.42 * taper, y * (y > 0 ? 1.15 : 0.45), fp.getZ(i) * 0.42 * taper);
  }
  const place = (geo: THREE.BufferGeometry, material: THREE.Material, list: THREE.Vector3[], target: THREE.Group) => {
    const inst = new THREE.InstancedMesh(geo, material, list.length);
    const m = new THREE.Matrix4();
    list.forEach((p, i) => inst.setMatrixAt(i, m.makeTranslation(p)));
    inst.computeBoundingSphere();
    target.add(inst);
  };
  place(flameGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa030).multiplyScalar(1.7) }), flames, group);
  place(
    new THREE.CircleGeometry(6.6, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xffa548,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    pools,
    nightGlow
  );
  group.add(nightGlow);
  return nightGlow;
}

/* ───────────── Peças pequenas ───────────── */

function buildCactus(): THREE.BufferGeometry {
  const kit = new StoneKit();
  const green = 0x5f8a45;
  const column = (r: number, h: number, x: number, y: number) =>
    kit.add(new THREE.CapsuleGeometry(r, h, 4, 9), green, { x, y, z: 0 });
  column(0.52, 4, 0, 2.2);
  column(0.34, 1.5, 1.35, 3.3);
  column(0.32, 1.1, -1.25, 2.7);
  kit.add(new THREE.CapsuleGeometry(0.32, 0.9, 3, 8).rotateZ(Math.PI / 2), green, { x: 0.8, y: 2.5, z: 0 });
  kit.add(new THREE.CapsuleGeometry(0.3, 0.8, 3, 8).rotateZ(Math.PI / 2), green, { x: -0.75, y: 2.1, z: 0 });
  kit.add(new THREE.SphereGeometry(0.24, 7, 5), 0xe5578c, { x: 0, y: 4.75, z: 0 });
  return kit.build(new THREE.MeshBasicMaterial(), 1, false).geometry;
}

function buildDryGrass(): THREE.BufferGeometry {
  const kit = new StoneKit();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const blade = new THREE.ConeGeometry(0.09, 1.3 + (i % 3) * 0.3, 3).translate(0, 0.65, 0).rotateZ(0.35 + (i % 2) * 0.22);
    kit.add(blade, i % 2 ? 0xb59a4e : 0x93894a, { yaw: a, x: 0, y: 0, z: 0 });
  }
  return kit.build(new THREE.MeshBasicMaterial(), 1, false).geometry;
}

function buildScarab(): THREE.BufferGeometry {
  const kit = new StoneKit();
  const gold = 0xffc53d;
  kit.add(ellipsoid({ x: 0, y: 0, z: -0.1, rx: 0.72, ry: 0.44, rz: 0.95 }), gold);
  kit.add(ellipsoid({ x: 0, y: 0.02, z: 0.86, rx: 0.5, ry: 0.32, rz: 0.36 }), 0x1fa3a0);
  kit.add(new THREE.BoxGeometry(0.05, 0.1, 1.7), 0x9a5d10, { x: 0, y: 0.42, z: -0.15 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) kit.box(0.7, 0.09, 0.12, side * 0.92, -0.14, 0.5 - i * 0.55, 0xc98a1a, side * (0.4 - i * 0.4));
    // Asas abertas, para ser visto de longe
    kit.add(ellipsoid({ x: side * 1.05, y: 0.34, z: -0.25, rx: 0.8, ry: 0.06, rz: 0.4 }), 0x2fc4c0);
  }
  return kit.build(new THREE.MeshBasicMaterial(), 1, false).geometry.rotateX(-0.5).scale(1.25, 1.25, 1.25);
}

function createQuicksandTexture(): THREE.CanvasTexture {
  return createSignTexture(256, 256, (ctx, w) => {
    const c = w / 2;
    const g = ctx.createRadialGradient(c, c, 6, c, c, c);
    g.addColorStop(0, 'rgba(94,60,28,1)');
    g.addColorStop(0.55, 'rgba(168,116,62,0.98)');
    g.addColorStop(0.86, 'rgba(206,154,92,0.85)');
    g.addColorStop(1, 'rgba(214,164,102,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = i % 2 ? 'rgba(80,48,22,0.5)' : 'rgba(240,204,150,0.45)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 4; a += 0.12) {
        const r = 10 + a * 8 + i * 2;
        const x = c + Math.cos(a + i) * r;
        const y = c + Math.sin(a + i) * r;
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}
