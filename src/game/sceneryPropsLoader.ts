import { buildJumpingCatCrowd } from './catCrowd';
import * as THREE from 'three';
import { createSoftDot } from './visualUpgrades';
import { loadGlbQueued, prefetchGlbPack, WORLD_PACK_URLS } from './glbQueue';
import {
  buildSpatiallyChunkedInstancedMeshes,
  dequantizeGeometryForTransform,
  optimizeGlbMaterialTextures,
} from './glbOptimizer';

export interface SceneryPropSpot {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  pitch?: number;
  roll?: number;
  leaping?: boolean;
  phase?: number;
}

export interface YarnBallSpot {
  x: number;
  z: number;
  radius: number;
  color: number;
  yaw: number;
  useGlb?: boolean;
}

export interface CatnipJarSpot {
  x: number;
  z: number;
  scale: number;
  yaw: number;
}

export interface TireStackSpot {
  x: number;
  z: number;
  scale: number;
  yaw: number;
}

export interface GrandstandSpot {
  x: number;
  z: number;
  rotY: number;
  length: number;
}

/** O gramado fica em y = -0.05: a base dos modelos entra 2 cm nele, sem vão nem afundar. */
const PROP_BASE_Y = -0.07;
/** Topo do tapete vermelho da praça do pódio. */
const CARPET_TOP_Y = 0.48;
/** Topo dos degraus do pódio em coordenadas locais da praça, na ordem 1º, 2º, 3º. */
export const PODIUM_STEPS: ReadonlyArray<{ x: number; w: number; topY: number }> = [
  { x: 0, w: 4.7, topY: 3.96 },
  { x: -4.45, w: 4.0, topY: 3.01 },
  { x: 4.45, w: 4.0, topY: 2.36 },
];
/** Lugar do 4º colocado: no tapete, ao lado do degrau de bronze. */
export const PODIUM_FOURTH_SPOT = { x: 8.1, y: CARPET_TOP_Y, z: 0.6 };
/** Topo do pedestal da taça e altura da taça sobre ele. */
export const TROPHY_STAND_TOP_Y = 2.6;
export const TROPHY_HEIGHT = 15;

export interface SceneryPropsConfig {
  trophyPosition: { x: number; z: number; yaw: number };
  trophyStand: { x: number; z: number };
  fishSpots: SceneryPropSpot[];
  yarnSpots: YarnBallSpot[];
  catnipSpots: CatnipJarSpot[];
  tireSpots: TireStackSpot[];
  grandstandSpots: GrandstandSpot[];
}

export interface LoadedSceneryProps {
  group: THREE.Group;
  readyPromise: Promise<void>;
  update: (dt: number, elapsed: number, focusX?: number, focusZ?: number) => void;
  setVictoryMode?: (active: boolean) => void;
  dispose: () => void;
}

function tunePropMaterial(
  rawMat: THREE.Material,
  maxAnisotropy: number,
  isMetallicTrophy = false,
  isSoftwareGl = false
): THREE.Material {
  const mat = rawMat.clone();
  if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
    const effAniso = isSoftwareGl ? 1 : Math.min(4, maxAnisotropy);
    // Downscale oversized 2K/4K embedded GLB textures (e.g. catnip_jar 4096px PNG)
    // and strip redundant normal/roughness maps on small instanced roadside props (~95% VRAM reduction!)
    optimizeGlbMaterialTextures(mat, {
      maxTextureSize: isMetallicTrophy ? 512 : 384,
      maxAnisotropy: effAniso,
      stripSecondaryMaps: isSoftwareGl || !isMetallicTrophy,
    });
    if (isMetallicTrophy) {
      mat.envMapIntensity = isSoftwareGl ? 1.2 : 1.9;
      mat.roughness = Math.min(mat.roughness, 0.22);
      mat.metalness = Math.max(mat.metalness, 0.85);
      mat.emissive = new THREE.Color(0x9a6508);
      mat.emissiveIntensity = 0.56; // dourado à noite sem perder o contraste de dia
    } else {
      mat.envMapIntensity = isSoftwareGl ? 0.85 : 1.2;
      mat.roughness = Math.min(Math.max(mat.roughness, 0.42), 0.72);
      if (mat.map) {
        mat.emissiveMap = mat.map;
        mat.emissive = new THREE.Color(0xffffff);
        mat.emissiveIntensity = 0.22;
      } else {
        mat.emissive = new THREE.Color(0x28405a);
        mat.emissiveIntensity = 0.2;
      }
    }
    mat.needsUpdate = true;
  }
  return mat;
}

function disposeMaterialAndTextures(mat: THREE.Material): void {
  const record = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'emissiveMap']) {
    const val = record[key];
    if (val instanceof THREE.Texture) {
      val.dispose();
    }
  }
  mat.dispose();
}

interface NormalizedPropPrimitive {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

async function loadNormalizedPropPrimitives(
  url: string,
  targetMaxDim: number,
  maxAnisotropy: number,
  isMetallicTrophy = false,
  isSoftwareGl = false
): Promise<NormalizedPropPrimitive[]> {
  const gltf = await loadGlbQueued(url, 'normal');
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(0.01, isMetallicTrophy ? size.y : Math.max(size.x, size.y, size.z));
  const normScale = targetMaxDim / maxDim;

  // Center X/Z and place base flush on Y=0
  const normalizeMat = new THREE.Matrix4().compose(
    new THREE.Vector3(-center.x * normScale, -box.min.y * normScale, -center.z * normScale),
    new THREE.Quaternion(),
    new THREE.Vector3(normScale, normScale, normScale)
  );

  const primitives: NormalizedPropPrimitive[] = [];
  const bakedMat = new THREE.Matrix4();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    obj.updateWorldMatrix(true, false);
    bakedMat.multiplyMatrices(normalizeMat, obj.matrixWorld);
    const geom = obj.geometry.clone();
    dequantizeGeometryForTransform(geom);
    geom.applyMatrix4(bakedMat);
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!rawMat) {
      geom.dispose();
      return;
    }
    primitives.push({
      geometry: geom,
      material: tunePropMaterial(rawMat, maxAnisotropy, isMetallicTrophy, isSoftwareGl),
    });
  });

  return primitives;
}

/** Creates a crisp numbered podium plaque canvas texture (1º, 2º, 3º). */
function createPodiumNumberTexture(rank: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 232, 232);
  ctx.fillStyle = fg;
  ctx.font = '900 148px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rank, 128, 138);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a rich, realistic multi-strand woven yarn ball ("novelo de lã") with layered
 * criss-crossing wool coils and a loose trailing yarn strand resting on the grass.
 */
function buildProceduralYarnBall(
  spot: YarnBallSpot,
  ownedGeometries: THREE.BufferGeometry[],
  ownedMaterials: THREE.Material[],
  castShadow: boolean
): THREE.Group {
  const yarnGroup = new THREE.Group();
  yarnGroup.position.set(spot.x, 0, spot.z);
  yarnGroup.rotation.y = spot.yaw;

  const baseColor = new THREE.Color(spot.color);
  const lighterColor = baseColor.clone().offsetHSL(0, -0.04, 0.14);
  const darkerColor = baseColor.clone().offsetHSL(0, 0.04, -0.08);
  const nightEmissive = baseColor.clone().multiplyScalar(0.16);

  const coreMat = new THREE.MeshStandardMaterial({
    color: darkerColor,
    emissive: nightEmissive,
    emissiveIntensity: 0.65,
    roughness: 0.92,
    metalness: 0.02,
  });
  const strandMatA = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: nightEmissive,
    emissiveIntensity: 0.72,
    roughness: 0.88,
    metalness: 0.02,
  });
  const strandMatB = new THREE.MeshStandardMaterial({
    color: lighterColor,
    emissive: nightEmissive,
    emissiveIntensity: 0.76,
    roughness: 0.86,
    metalness: 0.02,
  });
  ownedMaterials.push(coreMat, strandMatA, strandMatB);

  const r = spot.radius;
  const centerY = r * 0.96;

  const coreGeo = new THREE.SphereGeometry(r * 0.9, 16, 12);
  ownedGeometries.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.y = centerY;
  coreMesh.castShadow = castShadow;
  coreMesh.receiveShadow = true;
  yarnGroup.add(coreMesh);

  const bandGeo = new THREE.TorusGeometry(r * 0.92, r * 0.14, 8, 22);
  ownedGeometries.push(bandGeo);
  const orientations: Array<[number, number, number, boolean]> = [
    [0.2, 0.0, 0.15, true],
    [1.05, 0.45, -0.3, false],
    [0.55, 1.15, 0.4, true],
    [1.45, -0.55, 0.25, false],
    [-0.45, 0.85, 0.95, true],
    [0.85, -1.1, -0.65, false],
  ];

  orientations.forEach(([rx, ry, rz, useA], idx) => {
    const band = new THREE.Mesh(bandGeo, useA ? strandMatA : strandMatB);
    band.position.y = centerY;
    band.rotation.set(rx, ry, rz);
    band.scale.setScalar(0.97 + (idx % 3) * 0.032);
    band.castShadow = castShadow;
    band.receiveShadow = true;
    yarnGroup.add(band);
  });

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(r * 0.72, r * 0.32, r * 0.22),
    new THREE.Vector3(r * 1.45, r * 0.12, r * 0.65),
    new THREE.Vector3(r * 2.15, r * 0.1, r * 0.15),
    new THREE.Vector3(r * 2.75, r * 0.09, -r * 0.35),
  ]);
  const tailGeo = new THREE.TubeGeometry(tailCurve, 14, r * 0.088, 6, false);
  ownedGeometries.push(tailGeo);
  const tailMesh = new THREE.Mesh(tailGeo, strandMatA);
  tailMesh.castShadow = castShadow;
  tailMesh.receiveShadow = true;
  yarnGroup.add(tailMesh);

  return yarnGroup;
}

interface CatInstanceState {
  baseMat: THREE.Matrix4;
  phase: number;
  jumpSpeed: number;
  hopAmp: number;
  swaySpeed: number;
  waveSpeed: number;
  waveStyle: number;
  tailSpeed: number;
  baseHeadYaw: number;
  flagSlot: number; // -1 if none
  pomSlot: number;  // -1 if none
  capSlot: number;  // -1 if none
}

interface InstancedCatCrowdController {
  group: THREE.Group;
  update: (elapsed: number, focusX?: number, focusZ?: number) => void;
}

interface CuteGroupInstanceState {
  baseMat: THREE.Matrix4;
  phase: number;
  jumpSpeed: number;
  hopAmp: number;
  swaySpeed: number;
  swayAmp: number;
  leanAmp: number;
}

/**
 * Builds a rich stadium crowd mixing restored cute_cat_group.glb clusters (strictly rigid
 * bunny-hop/sway animation with natural 3D volume — zero Z-flattening or mesh folding!)
 * with individual articulated 3D cartoon cat spectators, batched into ~18–20 InstancedMesh
 * draw calls total for silky 60 FPS.
 */
function buildInstancedCatCrowd(
  grandstandSpots: GrandstandSpot[],
  cuteCatGroupPrims: NormalizedPropPrimitive[] | null,
  isSoftwareGl: boolean,
  ownedGeometries: THREE.BufferGeometry[],
  ownedMaterials: THREE.Material[]
): InstancedCatCrowdController {
  const crowdGroup = new THREE.Group();
  crowdGroup.name = 'grandstand_cat_crowds';

  // Collect seat placements across all 3 tiers of every grandstand
  interface SeatPlacement {
    seed: number;
    standX: number;
    standZ: number;
    standRotY: number;
    localX: number;
    localY: number;
    localZ: number;
    localYaw: number;
    scale: number;
    hasFlag: boolean;
    hasPom: boolean;
    hasCap: boolean;
  }

  interface CuteGroupPlacement {
    seed: number;
    standIdx: number;
    standX: number;
    standZ: number;
    standRotY: number;
    localX: number;
    localY: number;
    localZ: number;
    localYaw: number;
    scale: number;
  }

  const seats: SeatPlacement[] = [];
  const cuteGroupPlacements: CuteGroupPlacement[] = [];
  const hasCuteGroups = Boolean(cuteCatGroupPrims && cuteCatGroupPrims.length > 0);
  let seedCounter = 1;

  for (let sIdx = 0; sIdx < grandstandSpots.length; sIdx++) {
    const gs = grandstandSpots[sIdx];
    const usableWidth = Math.max(8, gs.length - 2.6);

    for (let tier = 0; tier < 3; tier++) {
      const seatTopY = 1.37 + tier * 1.12;
      const seatZ = -tier * 2.1 - 0.06;

      // Ultra-light placement: 1 featured cute_cat_group.glb cluster per grandstand (5 total across map)
      // with frustum culling per stand, mixed seamlessly with static posed 3D articulated cats.
      const heroTier = sIdx % 2 === 0 ? 1 : 0;
      const placeCuteGroupOnTier = hasCuteGroups && tier === heroTier;

      if (placeCuteGroupOnTier) {
        const groupX = ((sIdx % 3) - 1) * usableWidth * 0.12;
        const groupHalfClear = 2.15;
        const seed = seedCounter++;
        const yawJitter = (((seed * 43) % 9) - 4) * 0.025;
        const groupZ = tier === 2 ? seatZ + 0.22 : seatZ + 0.08;

        cuteGroupPlacements.push({
          seed,
          standIdx: sIdx,
          standX: gs.x,
          standZ: gs.z,
          standRotY: gs.rotY,
          localX: groupX,
          localY: seatTopY - 0.01,
          localZ: groupZ,
          localYaw: yawJitter * 0.8,
          scale: 1.0,
        });

        // Fill the rest of the tier with lively articulated 3D cheering cats (clear of the group cluster)
        const catsPerTier = isSoftwareGl
          ? Math.max(4, Math.round(usableWidth / 3.4))
          : Math.max(6, Math.round(usableWidth / 2.35));
        const slotSpacing = usableWidth / catsPerTier;

        for (let col = 0; col < catsPerTier; col++) {
          const cx = -usableWidth * 0.5 + (col + 0.5) * slotSpacing;
          if (Math.abs(cx - groupX) < groupHalfClear) continue;

          const cSeed = seedCounter++;
          const xJitter = (((cSeed * 23) % 7) - 3) * 0.04;
          const zJitter = (((cSeed * 31) % 7) - 3) * 0.025;
          const cYawJitter = (((cSeed * 43) % 9) - 4) * 0.042;
          const propRoll = cSeed % 12;

          seats.push({
            seed: cSeed,
            standX: gs.x,
            standZ: gs.z,
            standRotY: gs.rotY,
            localX: cx + xJitter,
            localY: seatTopY - 0.01,
            localZ: seatZ + zJitter,
            localYaw: cYawJitter,
            scale: 1.16 + ((cSeed * 17) % 5) * 0.04,
            hasFlag: propRoll === 2 || propRoll === 8,
            hasPom: propRoll === 5 || propRoll === 10,
            hasCap: cSeed % 7 === 0 || cSeed % 11 === 0,
          });
        }
      } else {
        const catsPerTier = isSoftwareGl
          ? Math.max(4, Math.round(usableWidth / 3.4))
          : Math.max(6, Math.round(usableWidth / 2.35));
        const slotSpacing = usableWidth / catsPerTier;

        for (let col = 0; col < catsPerTier; col++) {
          const seed = seedCounter++;
          const xJitter = (((seed * 23) % 7) - 3) * 0.06;
          const zJitter = (((seed * 31) % 7) - 3) * 0.025;
          const yawJitter = (((seed * 43) % 9) - 4) * 0.042;
          const propRoll = seed % 12;

          seats.push({
            seed,
            standX: gs.x,
            standZ: gs.z,
            standRotY: gs.rotY,
            localX: -usableWidth * 0.5 + (col + 0.5) * slotSpacing + xJitter,
            localY: seatTopY - 0.01,
            localZ: seatZ + zJitter,
            localYaw: yawJitter,
            scale: 1.16 + ((seed * 17) % 5) * 0.04,
            hasFlag: propRoll === 2 || propRoll === 8,
            hasPom: propRoll === 5 || propRoll === 10,
            hasCap: seed % 7 === 0 || seed % 11 === 0,
          });
        }
      }
    }
  }

  const count = seats.length;
  const groupCount = cuteGroupPlacements.length;
  if (count === 0 && groupCount === 0) {
    return { group: crowdGroup, update: () => {} };
  }

  // Shared geometries
  const torsoGeo = new THREE.CapsuleGeometry(0.28, 0.3, 5, 10);
  const bellyGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const collarGeo = new THREE.TorusGeometry(0.24, 0.044, 5, 12);
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.14, 4, 7);
  const headGeo = new THREE.SphereGeometry(0.295, 10, 8);
  const muzzleGeo = new THREE.SphereGeometry(0.105, 8, 6);
  const noseGeo = new THREE.SphereGeometry(0.032, 6, 5);
  const eyeGeo = new THREE.SphereGeometry(0.046, 7, 6);
  const sparkleGeo = new THREE.SphereGeometry(0.017, 5, 5);
  const earOuterGeo = new THREE.ConeGeometry(0.125, 0.25, 5);
  const earInnerGeo = new THREE.ConeGeometry(0.072, 0.165, 5);
  const armGeo = new THREE.CapsuleGeometry(0.078, 0.23, 4, 7);
  const pawGeo = new THREE.SphereGeometry(0.092, 7, 6);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.12, -0.18),
    new THREE.Vector3(0, 0.34, -0.28),
    new THREE.Vector3(0, 0.52, -0.22),
  ]);
  const tailGeo = new THREE.TubeGeometry(tailCurve, 8, 0.056, 5, false);
  const flagPoleGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.68, 5);
  const flagClothGeo = new THREE.BoxGeometry(0.38, 0.24, 0.022);
  const pomGeo = new THREE.IcosahedronGeometry(0.125, 0);
  const capDomeGeo = new THREE.SphereGeometry(0.29, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const capBrimGeo = new THREE.BoxGeometry(0.38, 0.036, 0.24);

  ownedGeometries.push(
    torsoGeo, bellyGeo, collarGeo, legGeo, headGeo, muzzleGeo, noseGeo,
    eyeGeo, sparkleGeo, earOuterGeo, earInnerGeo, armGeo, pawGeo, tailGeo,
    flagPoleGeo, flagClothGeo, pomGeo, capDomeGeo, capBrimGeo
  );

  // Neutral white base materials tinted cleanly per-instance via setColorAt()
  const instFurMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76, metalness: 0.02 });
  const instClothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.06 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xfff5e6, roughness: 0.82, metalness: 0.01 });
  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf48fb1, roughness: 0.55, metalness: 0.02 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.16, metalness: 0.25 });
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.35, metalness: 0.6 });

  ownedMaterials.push(instFurMat, instClothMat, bellyMat, pinkMat, eyeMat, sparkleMat, poleMat);

  const furColors = [
    0xeb8a30, 0x333a4d, 0x7c8594, 0xccbde2, 0xf5f5f4, 0xdcb78d, 0x272a34,
  ].map((c) => new THREE.Color(c));
  const shirtColors = [
    0xe63946, 0x2a7de1, 0x10b981, 0x8b5cf6, 0xfacc15, 0xec4899,
  ].map((c) => new THREE.Color(c));
  const flagColors = [
    0xfacc15, 0x38bdf8, 0xfb7185, 0x34d399,
  ].map((c) => new THREE.Color(c));

  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh => {
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    inst.count = n;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    crowdGroup.add(inst);
    return inst;
  };

  let flagCount = 0;
  let pomCount = 0;
  let capCount = 0;
  for (const s of seats) {
    if (s.hasFlag) flagCount++;
    if (s.hasPom) pomCount++;
    if (s.hasCap) capCount++;
  }

  // Per-grandstand frustum-culled cute_cat_group.glb InstancedMeshes with proximity tracking
  interface CuteStandBatch {
    meshes: THREE.InstancedMesh[];
    indices: number[];
    centerX: number;
    centerZ: number;
    boundsReady: boolean;
    atRest: boolean;
  }
  const cuteStandBatches: CuteStandBatch[] = [];
  if (hasCuteGroups && groupCount > 0 && cuteCatGroupPrims) {
    for (const prim of cuteCatGroupPrims) {
      ownedGeometries.push(prim.geometry);
      ownedMaterials.push(prim.material);
    }
    const indicesByStand = new Map<number, number[]>();
    for (let i = 0; i < groupCount; i++) {
      const st = cuteGroupPlacements[i].standIdx;
      let arr = indicesByStand.get(st);
      if (!arr) {
        arr = [];
        indicesByStand.set(st, arr);
      }
      arr.push(i);
    }
    indicesByStand.forEach((indices, st) => {
      const stand = grandstandSpots[st];
      const meshes: THREE.InstancedMesh[] = [];
      for (let pIdx = 0; pIdx < cuteCatGroupPrims.length; pIdx++) {
        const prim = cuteCatGroupPrims[pIdx];
        const inst = new THREE.InstancedMesh(prim.geometry, prim.material, indices.length);
        inst.name = `grandstand_${st}_cute_cat_group_${pIdx}`;
        inst.castShadow = false;
        inst.receiveShadow = true;
        inst.frustumCulled = true;
        crowdGroup.add(inst);
        meshes.push(inst);
      }
      cuteStandBatches.push({
        meshes,
        indices,
        centerX: stand ? stand.x : 0,
        centerZ: stand ? stand.z : 0,
        boundsReady: false,
        atRest: false,
      });
    });
  }

  const instLegs = count > 0 ? makeInst(legGeo, instFurMat, count * 2) : null;
  const instFootPaws = count > 0 ? makeInst(pawGeo, bellyMat, count * 2) : null;
  const instTorso = count > 0 ? makeInst(torsoGeo, instClothMat, count) : null;
  const instBelly = count > 0 ? makeInst(bellyGeo, bellyMat, count) : null;
  const instCollar = count > 0 ? makeInst(collarGeo, instClothMat, count) : null;
  const instHead = count > 0 ? makeInst(headGeo, instFurMat, count) : null;
  const instMuzzle = count > 0 ? makeInst(muzzleGeo, bellyMat, count) : null;
  const instNose = count > 0 ? makeInst(noseGeo, pinkMat, count) : null;
  const instEyes = count > 0 ? makeInst(eyeGeo, eyeMat, count * 2) : null;
  const instSparkles = count > 0 ? makeInst(sparkleGeo, sparkleMat, count * 2) : null;
  const instEarOuter = count > 0 ? makeInst(earOuterGeo, instFurMat, count * 2) : null;
  const instEarInner = count > 0 ? makeInst(earInnerGeo, pinkMat, count * 2) : null;
  const instArms = count > 0 ? makeInst(armGeo, instFurMat, count * 2) : null;
  const instPaws = count > 0 ? makeInst(pawGeo, bellyMat, count * 2) : null;
  const instTail = count > 0 ? makeInst(tailGeo, instFurMat, count) : null;
  const instFlagPole = flagCount > 0 ? makeInst(flagPoleGeo, poleMat, flagCount) : null;
  const instFlagCloth = flagCount > 0 ? makeInst(flagClothGeo, instClothMat, flagCount) : null;
  const instPoms = pomCount > 0 ? makeInst(pomGeo, instClothMat, pomCount * 2) : null;
  const instCapDome = capCount > 0 ? makeInst(capDomeGeo, instClothMat, capCount) : null;
  const instCapBrim = capCount > 0 ? makeInst(capBrimGeo, instClothMat, capCount) : null;

  // Scratch math objects (zero allocations per frame!)
  const standMat = new THREE.Matrix4();
  const seatMat = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();
  const bodyMat = new THREE.Matrix4();
  const headMat = new THREE.Matrix4();
  const armLMat = new THREE.Matrix4();
  const armRMat = new THREE.Matrix4();
  const tailMat = new THREE.Matrix4();
  const earMat = new THREE.Matrix4();
  const partMat = new THREE.Matrix4();
  const qRot = new THREE.Quaternion();
  const eRot = new THREE.Euler();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();

  const cuteGroupStates: CuteGroupInstanceState[] = [];
  for (let i = 0; i < groupCount; i++) {
    const g = cuteGroupPlacements[i];
    eRot.set(0, g.standRotY, 0);
    qRot.setFromEuler(eRot);
    vPos.set(g.standX, 0, g.standZ);
    vScale.set(1, 1, 1);
    standMat.compose(vPos, qRot, vScale);

    eRot.set(0, g.localYaw, 0);
    qRot.setFromEuler(eRot);
    vPos.set(g.localX, g.localY, g.localZ);
    // Natural uniform 3D scale — zero Z-flattening!
    vScale.setScalar(g.scale);
    seatMat.compose(vPos, qRot, vScale);

    cuteGroupStates.push({
      baseMat: new THREE.Matrix4().multiplyMatrices(standMat, seatMat),
      phase: (g.seed * 1.91) % (Math.PI * 2),
      jumpSpeed: 2.75 + (g.seed % 5) * 0.34,
      hopAmp: 0.08 + (g.seed % 4) * 0.018,
      swaySpeed: 1.55 + (g.seed % 4) * 0.25,
      swayAmp: 0.042 + (g.seed % 3) * 0.008,
      leanAmp: 0.025 + (g.seed % 3) * 0.008,
    });
  }

  const states: CatInstanceState[] = [];
  let fIdx = 0;
  let pIdx = 0;
  let cIdx = 0;

  for (let i = 0; i < count; i++) {
    const s = seats[i];
    const furCol = furColors[s.seed % furColors.length];
    const shirtCol = shirtColors[(s.seed * 3 + 1) % shirtColors.length];
    const accentCol = flagColors[(s.seed * 5) % flagColors.length];

    // Stand * local seat transform
    eRot.set(0, s.standRotY, 0);
    qRot.setFromEuler(eRot);
    vPos.set(s.standX, 0, s.standZ);
    vScale.set(1, 1, 1);
    standMat.compose(vPos, qRot, vScale);

    eRot.set(0, s.localYaw, 0);
    qRot.setFromEuler(eRot);
    vPos.set(s.localX, s.localY, s.localZ);
    vScale.setScalar(s.scale);
    seatMat.compose(vPos, qRot, vScale);

    const baseMat = new THREE.Matrix4().multiplyMatrices(standMat, seatMat);

    // Static seated legs & feet planted solidly on the bench
    for (let side = 0; side < 2; side++) {
      const lx = side === 0 ? -0.145 : 0.145;
      eRot.set(Math.PI * 0.5, 0, 0);
      qRot.setFromEuler(eRot);
      vPos.set(lx, 0.095, 0.17);
      vScale.set(1, 1, 1);
      localMat.compose(vPos, qRot, vScale);
      partMat.multiplyMatrices(baseMat, localMat);
      if (instLegs) {
        instLegs.setMatrixAt(i * 2 + side, partMat);
        instLegs.setColorAt(i * 2 + side, furCol);
      }

      eRot.set(0, 0, 0);
      qRot.setFromEuler(eRot);
      vPos.set(lx, 0.092, 0.31);
      vScale.set(1.05, 0.85, 1.15);
      localMat.compose(vPos, qRot, vScale);
      partMat.multiplyMatrices(baseMat, localMat);
      instFootPaws?.setMatrixAt(i * 2 + side, partMat);
    }

    instTorso?.setColorAt(i, shirtCol);
    instCollar?.setColorAt(i, accentCol);
    instHead?.setColorAt(i, furCol);
    instEarOuter?.setColorAt(i * 2, furCol);
    instEarOuter?.setColorAt(i * 2 + 1, furCol);
    instArms?.setColorAt(i * 2, furCol);
    instArms?.setColorAt(i * 2 + 1, furCol);
    instTail?.setColorAt(i, furCol);

    const flagSlot = s.hasFlag ? fIdx++ : -1;
    const pomSlot = s.hasPom ? pIdx++ : -1;
    const capSlot = s.hasCap ? cIdx++ : -1;

    if (flagSlot >= 0 && instFlagCloth) {
      instFlagCloth.setColorAt(flagSlot, accentCol);
    }
    if (pomSlot >= 0 && instPoms) {
      instPoms.setColorAt(pomSlot * 2, accentCol);
      instPoms.setColorAt(pomSlot * 2 + 1, accentCol);
    }
    if (capSlot >= 0 && instCapDome && instCapBrim) {
      instCapDome.setColorAt(capSlot, shirtCol);
      instCapBrim.setColorAt(capSlot, accentCol);
    }

    states.push({
      baseMat,
      phase: (s.seed * 1.37) % (Math.PI * 2),
      jumpSpeed: 3.1 + (s.seed % 5) * 0.42,
      hopAmp: 0.11 + (s.seed % 4) * 0.032,
      swaySpeed: 1.85 + (s.seed % 4) * 0.32,
      waveSpeed: 5.0 + (s.seed % 6) * 0.55,
      waveStyle: s.seed % 3,
      tailSpeed: 3.8 + (s.seed % 5) * 0.52,
      baseHeadYaw: (((s.seed * 41) % 9) - 4) * 0.045,
      flagSlot,
      pomSlot,
      capSlot,
    });
  }

  if (instLegs) instLegs.instanceMatrix.needsUpdate = true;
  if (instFootPaws) instFootPaws.instanceMatrix.needsUpdate = true;
  if (instLegs?.instanceColor) instLegs.instanceColor.needsUpdate = true;
  if (instTorso?.instanceColor) instTorso.instanceColor.needsUpdate = true;
  if (instCollar?.instanceColor) instCollar.instanceColor.needsUpdate = true;
  if (instHead?.instanceColor) instHead.instanceColor.needsUpdate = true;
  if (instEarOuter?.instanceColor) instEarOuter.instanceColor.needsUpdate = true;
  if (instArms?.instanceColor) instArms.instanceColor.needsUpdate = true;
  if (instTail?.instanceColor) instTail.instanceColor.needsUpdate = true;
  if (instFlagCloth?.instanceColor) instFlagCloth.instanceColor.needsUpdate = true;
  if (instPoms?.instanceColor) instPoms.instanceColor.needsUpdate = true;
  if (instCapDome?.instanceColor) instCapDome.instanceColor.needsUpdate = true;
  if (instCapBrim?.instanceColor) instCapBrim.instanceColor.needsUpdate = true;

  // Precompute constant local sub-part offsets
  const makeLocal = (px: number, py: number, pz: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    return m.compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
  };
  const mBelly = makeLocal(0, -0.02, 0.145, 0, 0, 0, 0.95, 1.1, 0.65);
  const mCollar = makeLocal(0, 0.25, 0, Math.PI * 0.5, 0, 0);
  const mHeadMesh = makeLocal(0, 0, 0, 0, 0, 0, 1.1, 0.95, 1.0);
  const mMuzzle = makeLocal(0, -0.065, 0.245, 0, 0, 0, 1.38, 0.85, 0.72);
  const mNose = makeLocal(0, -0.035, 0.322, 0, 0, 0, 1.2, 0.88, 0.7);
  const mEyeL = makeLocal(-0.125, 0.045, 0.252);
  const mEyeR = makeLocal(0.125, 0.045, 0.252);
  const mSpkL = makeLocal(-0.109, 0.062, 0.292);
  const mSpkR = makeLocal(0.141, 0.062, 0.292);
  const mEarInner = makeLocal(0, -0.01, 0.042);
  const mCapDome = makeLocal(0, 0.075, -0.015, 0, 0, 0, 1.06, 0.72, 0.96);
  const mCapBrim = makeLocal(0, 0.145, 0.255, 0.14, 0, 0);
  const mArmMesh = makeLocal(0, 0.15, 0);
  const mPawMesh = makeLocal(0, 0.29, 0.01);
  const mFlagPole = makeLocal(0, 0.56, 0.06);
  const mFlagCloth = makeLocal(0.19, 0.78, 0.06);
  const mPom = makeLocal(0, 0.36, 0.04);

  // Precompute reusable world matrices with baseY cached for ultra-light pure vertical bounce
  const cuteBaseYs: number[] = [];
  for (let i = 0; i < groupCount; i++) {
    cuteBaseYs.push(cuteGroupStates[i].baseMat.elements[13]);
  }
  const tmpMat = new THREE.Matrix4();

  const applyInitialStaticCats = () => {
    if (count <= 0 || !instTorso || !instBelly || !instCollar || !instHead || !instMuzzle || !instNose || !instEyes || !instSparkles || !instEarOuter || !instEarInner || !instArms || !instPaws || !instTail) {
      return;
    }
    for (let i = 0; i < count; i++) {
      const c = states[i];
      const t = c.phase;

      // 1. Joyful seated torso pose (frozen once — 0 CPU/GPU cost during gameplay!)
      const rawHop = Math.max(0, Math.sin(t * c.jumpSpeed));
      const hop = rawHop * rawHop * (3 - 2 * rawHop) * c.hopAmp * 0.6;
      eRot.set(0.05 + rawHop * 0.05, 0, Math.sin(t * c.swaySpeed) * 0.07);
      qRot.setFromEuler(eRot);
      vPos.set(0, 0.42 + hop, 0);
      vScale.set(1, 1, 1);
      localMat.compose(vPos, qRot, vScale);
      bodyMat.multiplyMatrices(c.baseMat, localMat);

      instTorso.setMatrixAt(i, bodyMat);
      partMat.multiplyMatrices(bodyMat, mBelly);
      instBelly.setMatrixAt(i, partMat);
      partMat.multiplyMatrices(bodyMat, mCollar);
      instCollar.setMatrixAt(i, partMat);

      // 2. Head pose
      eRot.set(-0.04, c.baseHeadYaw, Math.sin(t * c.swaySpeed) * 0.08);
      qRot.setFromEuler(eRot);
      vPos.set(0, 0.47, 0.02);
      localMat.compose(vPos, qRot, vScale);
      headMat.multiplyMatrices(bodyMat, localMat);

      partMat.multiplyMatrices(headMat, mHeadMesh);
      instHead.setMatrixAt(i, partMat);
      partMat.multiplyMatrices(headMat, mMuzzle);
      instMuzzle.setMatrixAt(i, partMat);
      partMat.multiplyMatrices(headMat, mNose);
      instNose.setMatrixAt(i, partMat);
      partMat.multiplyMatrices(headMat, mEyeL);
      instEyes.setMatrixAt(i * 2, partMat);
      partMat.multiplyMatrices(headMat, mEyeR);
      instEyes.setMatrixAt(i * 2 + 1, partMat);
      partMat.multiplyMatrices(headMat, mSpkL);
      instSparkles.setMatrixAt(i * 2, partMat);
      partMat.multiplyMatrices(headMat, mSpkR);
      instSparkles.setMatrixAt(i * 2 + 1, partMat);

      // 3. Perked ears + optional cap
      eRot.set(0.08, 0.2, 0.34);
      qRot.setFromEuler(eRot);
      vPos.set(-0.2, 0.245, 0);
      localMat.compose(vPos, qRot, vScale);
      earMat.multiplyMatrices(headMat, localMat);
      instEarOuter.setMatrixAt(i * 2, earMat);
      partMat.multiplyMatrices(earMat, mEarInner);
      instEarInner.setMatrixAt(i * 2, partMat);

      eRot.set(0.08, -0.2, -0.34);
      qRot.setFromEuler(eRot);
      vPos.set(0.2, 0.245, 0);
      localMat.compose(vPos, qRot, vScale);
      earMat.multiplyMatrices(headMat, localMat);
      instEarOuter.setMatrixAt(i * 2 + 1, earMat);
      partMat.multiplyMatrices(earMat, mEarInner);
      instEarInner.setMatrixAt(i * 2 + 1, partMat);

      if (c.capSlot >= 0 && instCapDome && instCapBrim) {
        partMat.multiplyMatrices(headMat, mCapDome);
        instCapDome.setMatrixAt(c.capSlot, partMat);
        partMat.multiplyMatrices(headMat, mCapBrim);
        instCapBrim.setMatrixAt(c.capSlot, partMat);
      }

      // 4. Varied cheering arm poses + optional flag/pom-poms
      let rxL = 0.2, rzL = 0.38, rxR = 0.2, rzR = -0.38;
      if (c.waveStyle === 0) {
        rzL = 0.45;
        rxL = 0.22;
        rzR = -0.22;
        rxR = 0.3;
      } else if (c.waveStyle === 1) {
        rzL = 0.56;
        rxL = 0.36;
        rzR = -0.56;
        rxR = 0.36;
      } else {
        rzR = -0.14;
        rxR = 0.24;
        rzL = 0.48;
        rxL = 0.26;
      }

      eRot.set(rxL, 0, rzL);
      qRot.setFromEuler(eRot);
      vPos.set(-0.285, 0.17, 0.03);
      localMat.compose(vPos, qRot, vScale);
      armLMat.multiplyMatrices(bodyMat, localMat);
      partMat.multiplyMatrices(armLMat, mArmMesh);
      instArms.setMatrixAt(i * 2, partMat);
      partMat.multiplyMatrices(armLMat, mPawMesh);
      instPaws.setMatrixAt(i * 2, partMat);

      eRot.set(rxR, 0, rzR);
      qRot.setFromEuler(eRot);
      vPos.set(0.285, 0.17, 0.03);
      localMat.compose(vPos, qRot, vScale);
      armRMat.multiplyMatrices(bodyMat, localMat);
      partMat.multiplyMatrices(armRMat, mArmMesh);
      instArms.setMatrixAt(i * 2 + 1, partMat);
      partMat.multiplyMatrices(armRMat, mPawMesh);
      instPaws.setMatrixAt(i * 2 + 1, partMat);

      if (c.flagSlot >= 0 && instFlagPole && instFlagCloth) {
        partMat.multiplyMatrices(armRMat, mFlagPole);
        instFlagPole.setMatrixAt(c.flagSlot, partMat);
        partMat.multiplyMatrices(armRMat, mFlagCloth);
        instFlagCloth.setMatrixAt(c.flagSlot, partMat);
      }
      if (c.pomSlot >= 0 && instPoms) {
        partMat.multiplyMatrices(armLMat, mPom);
        instPoms.setMatrixAt(c.pomSlot * 2, partMat);
        partMat.multiplyMatrices(armRMat, mPom);
        instPoms.setMatrixAt(c.pomSlot * 2 + 1, partMat);
      }

      // 5. Tail pose
      eRot.set(0, 0, Math.sin(t * c.tailSpeed) * 0.28);
      qRot.setFromEuler(eRot);
      vPos.set(0, -0.18, -0.16);
      localMat.compose(vPos, qRot, vScale);
      tailMat.multiplyMatrices(bodyMat, localMat);
      instTail.setMatrixAt(i, tailMat);
    }

    instTorso.instanceMatrix.needsUpdate = true;
    instBelly.instanceMatrix.needsUpdate = true;
    instCollar.instanceMatrix.needsUpdate = true;
    instHead.instanceMatrix.needsUpdate = true;
    instMuzzle.instanceMatrix.needsUpdate = true;
    instNose.instanceMatrix.needsUpdate = true;
    instEyes.instanceMatrix.needsUpdate = true;
    instSparkles.instanceMatrix.needsUpdate = true;
    instEarOuter.instanceMatrix.needsUpdate = true;
    instEarInner.instanceMatrix.needsUpdate = true;
    instArms.instanceMatrix.needsUpdate = true;
    instPaws.instanceMatrix.needsUpdate = true;
    instTail.instanceMatrix.needsUpdate = true;
    if (instFlagPole) instFlagPole.instanceMatrix.needsUpdate = true;
    if (instFlagCloth) instFlagCloth.instanceMatrix.needsUpdate = true;
    if (instPoms) instPoms.instanceMatrix.needsUpdate = true;
    if (instCapDome) instCapDome.instanceMatrix.needsUpdate = true;
    if (instCapBrim) instCapBrim.instanceMatrix.needsUpdate = true;
  };

  // Pose all articulated 3D cats ONCE — zero per-frame matrix math or GPU uploads!
  applyInitialStaticCats();

  // Ultra-light proximity-only cute_cat_group.glb animation (~16 FPS, ONLY within 75m of kart!)
  const PROXIMITY_RADIUS_SQ = 75 * 75;
  let lastHopUpdate = -1;
  const applyRestPose = (batch: CuteStandBatch) => {
    for (let slot = 0; slot < batch.indices.length; slot++) {
      const idx = batch.indices[slot];
      const g = cuteGroupStates[idx];
      tmpMat.copy(g.baseMat);
      tmpMat.elements[13] = cuteBaseYs[idx];
      for (let pIdx = 0; pIdx < batch.meshes.length; pIdx++) {
        batch.meshes[pIdx].setMatrixAt(slot, tmpMat);
      }
    }
    for (let pIdx = 0; pIdx < batch.meshes.length; pIdx++) {
      const mesh = batch.meshes[pIdx];
      mesh.instanceMatrix.needsUpdate = true;
      if (!batch.boundsReady) {
        mesh.computeBoundingSphere();
      }
    }
    batch.boundsReady = true;
    batch.atRest = true;
  };

  // Initialize every grandstand batch cleanly at rest with valid bounding spheres
  for (let b = 0; b < cuteStandBatches.length; b++) {
    applyRestPose(cuteStandBatches[b]);
  }

  const update = (elapsed: number, focusX?: number, focusZ?: number) => {
    if (cuteStandBatches.length === 0) return;
    if (lastHopUpdate >= 0 && elapsed - lastHopUpdate < 0.06) return;
    lastHopUpdate = elapsed;

    const hasFocus = typeof focusX === 'number' && typeof focusZ === 'number';
    for (let b = 0; b < cuteStandBatches.length; b++) {
      const batch = cuteStandBatches[b];
      if (hasFocus) {
        const dx = batch.centerX - focusX;
        const dz = batch.centerZ - focusZ;
        if (dx * dx + dz * dz > PROXIMITY_RADIUS_SQ) {
          if (!batch.atRest) {
            applyRestPose(batch);
          }
          continue;
        }
      }

      for (let slot = 0; slot < batch.indices.length; slot++) {
        const idx = batch.indices[slot];
        const g = cuteGroupStates[idx];
        const rawHop = Math.max(0, Math.sin((elapsed + g.phase) * g.jumpSpeed));
        const hopY = rawHop * rawHop * g.hopAmp;

        tmpMat.copy(g.baseMat);
        tmpMat.elements[13] = cuteBaseYs[idx] + hopY;

        for (let pIdx = 0; pIdx < batch.meshes.length; pIdx++) {
          batch.meshes[pIdx].setMatrixAt(slot, tmpMat);
        }
      }
      for (let pIdx = 0; pIdx < batch.meshes.length; pIdx++) {
        batch.meshes[pIdx].instanceMatrix.needsUpdate = true;
      }
      batch.atRest = false;
    }
  };

  return { group: crowdGroup, update };
}

/**
 * Loads the giant championship Trophy + 3-step Winner's Podium beside the Start/Finish straight,
 * static grounded 3D Fish models (fish.glb), randomized Catnip Jars (catnip_jar.glb),
 * GLB Yarn Balls (novelo.glb), instanced Racing Cat Tires (racing_cat_tires.glb) along outer curves,
 * and batched instanced articulated 3D cat spectators cheering on all grandstands.
 */
export async function loadAndPlaceSceneryProps(
  config: SceneryPropsConfig,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  contactShadowTex?: THREE.Texture,
  onPropMounted?: (mounted: number, total: number) => void
): Promise<LoadedSceneryProps> {
  const group = new THREE.Group();
  group.name = 'glb_scenery_props';

  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  let crowdController: InstancedCatCrowdController | null = null;

  let trophySpinner: THREE.Group | null = null;

  // Spatially chunked soft contact shadows under tires, yarn balls & catnip jars
  // (replaces costly shadow-map passes on 22k-tri instanced GLB props!)
  if (contactShadowTex) {
    const shadowSpots: Array<{ x: number; z: number; scale: number }> = [];
    for (const sp of config.tireSpots) {
      shadowSpots.push({ x: sp.x, z: sp.z, scale: sp.scale * 5.25 });
    }
    for (const sp of config.yarnSpots) {
      shadowSpots.push({ x: sp.x, z: sp.z, scale: sp.radius * 2.15 });
    }
    for (const sp of config.catnipSpots) {
      shadowSpots.push({ x: sp.x, z: sp.z, scale: sp.scale * 3.2 });
    }
    if (shadowSpots.length > 0) {
      const shGeo = new THREE.PlaneGeometry(1, 1);
      shGeo.rotateX(-Math.PI / 2);
      const shMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      ownedGeometries.push(shGeo);
      ownedMaterials.push(shMat);

      const shChunks = buildSpatiallyChunkedInstancedMeshes(
        shGeo,
        shMat,
        shadowSpots,
        'scenery_prop_contact_shadows',
        (sp, d) => {
          d.position.set(sp.x, 0, sp.z);
          d.rotation.set(0, 0, 0);
          d.scale.setScalar(sp.scale);
        },
        { castShadow: false, receiveShadow: false }
      );
      for (const ch of shChunks) group.add(ch);
    }
  }

  // 1. Pódio de três degraus (livre para os karts) e, ao lado, a taça gigante em pedestal próprio
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(config.trophyPosition.x, 0, config.trophyPosition.z);
  pedestalGroup.rotation.y = config.trophyPosition.yaw;
  group.add(pedestalGroup);

  const trophyStage = new THREE.Group();
  trophyStage.name = 'trophy_stage';
  trophyStage.position.set(config.trophyStand.x, 0, config.trophyStand.z);
  trophyStage.rotation.y = config.trophyPosition.yaw;
  group.add(trophyStage);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.44, metalness: 0.25 });
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.1 });
  const carpetMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.85, metalness: 0.04 });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xb45309,
    emissiveIntensity: 0.9,
    roughness: 0.18,
    metalness: 0.9,
  });
  const silverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.72 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xcd7f32, roughness: 0.36, metalness: 0.66 });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.05,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(stoneMat, marbleMat, carpetMat, goldTrimMat, silverMat, bronzeMat, haloMat, beamMat);

  // Broad red-carpet championship terrace cleanly framing the 3-step winner's podium (2º | 1º | 3º)
  const plazaGeo = new THREE.BoxGeometry(20.6, 0.42, 12.6);
  const carpetGeo = new THREE.BoxGeometry(18.9, 0.08, 10.8);
  const trimRingGeo = new THREE.TorusGeometry(3.02, 0.13, 10, 40);
  const haloRingGeo = new THREE.RingGeometry(3.2, 4.25, 40);
  const trophyBeamGeo = new THREE.CylinderGeometry(4.6, 2.9, 22, 24, 1, true);
  // Some aos poucos até o topo, sem borda dura contra o céu
  const beamPos = trophyBeamGeo.attributes.position;
  const beamFade = new Float32Array(beamPos.count * 3);
  for (let i = 0; i < beamPos.count; i++) beamFade.fill(beamPos.getY(i) > 0 ? 0 : 1, i * 3, i * 3 + 3);
  trophyBeamGeo.setAttribute('color', new THREE.BufferAttribute(beamFade, 3));
  ownedGeometries.push(plazaGeo, carpetGeo, trimRingGeo, haloRingGeo, trophyBeamGeo);

  const plazaBase = new THREE.Mesh(plazaGeo, stoneMat);
  plazaBase.position.y = 0.21;
  plazaBase.receiveShadow = true;
  pedestalGroup.add(plazaBase);

  const carpet = new THREE.Mesh(carpetGeo, carpetMat);
  carpet.position.y = 0.44;
  carpet.receiveShadow = true;
  pedestalGroup.add(carpet);

  // Clean aligned 3-Step Winner's Podium (2nd Silver Left, 1st Gold Center, 3rd Bronze Right)
  // h = altura do bloco; o tampo de mármore (0.22) completa até PODIUM_STEPS[].topY
  const podiumConfigs: Array<{ x: number; w: number; h: number; rank: string; mat: THREE.Material; bg: string; fg: string }> = [
    { rank: '1', mat: goldTrimMat, bg: '#FACC15', fg: '#0F172A' },
    { rank: '2', mat: silverMat, bg: '#E2E8F0', fg: '#0F172A' },
    { rank: '3', mat: bronzeMat, bg: '#D97706', fg: '#FFF7ED' },
  ].map((c, i) => ({ ...c, x: PODIUM_STEPS[i].x, w: PODIUM_STEPS[i].w, h: PODIUM_STEPS[i].topY - 0.22 - 0.44 }));
  const podiumZ = 0.0;
  const plaqueGeo = new THREE.PlaneGeometry(2.2, 2.2);
  const topCapGeo = new THREE.BoxGeometry(1, 0.22, 1);
  ownedGeometries.push(plaqueGeo, topCapGeo);

  for (const cfg of podiumConfigs) {
    const blockGeo = new THREE.BoxGeometry(cfg.w, cfg.h, 4.4);
    ownedGeometries.push(blockGeo);
    const block = new THREE.Mesh(blockGeo, cfg.mat);
    block.position.set(cfg.x, 0.44 + cfg.h * 0.5, podiumZ);
    block.castShadow = !isSoftwareGl;
    block.receiveShadow = true;
    pedestalGroup.add(block);

    const cap = new THREE.Mesh(topCapGeo, marbleMat);
    cap.scale.set(cfg.w + 0.18, 1, 4.58);
    cap.position.set(cfg.x, 0.44 + cfg.h + 0.11, podiumZ);
    cap.receiveShadow = true;
    pedestalGroup.add(cap);

    const numTex = createPodiumNumberTexture(cfg.rank, cfg.bg, cfg.fg);
    const numMat = new THREE.MeshStandardMaterial({ map: numTex, roughness: 0.45, metalness: 0.15 });
    ownedMaterials.push(numMat);
    const plaque = new THREE.Mesh(plaqueGeo, numMat);
    plaque.position.set(cfg.x, 0.44 + Math.max(0.88, cfg.h * 0.5), podiumZ + 2.22);
    pedestalGroup.add(plaque);

    const plaqueBack = new THREE.Mesh(plaqueGeo, numMat);
    plaqueBack.position.set(cfg.x, 0.44 + Math.max(0.88, cfg.h * 0.5), podiumZ - 2.22);
    plaqueBack.rotation.y = Math.PI;
    pedestalGroup.add(plaqueBack);
  }

  // Pedestal próprio da taça: base de pedra, tapete redondo, tambor de pedra e tampo de mármore
  const standDrumH = TROPHY_STAND_TOP_Y - 0.24 - CARPET_TOP_Y;
  const standBaseGeo = new THREE.CylinderGeometry(4.7, 4.85, 0.42, 40);
  const standCarpetGeo = new THREE.CylinderGeometry(4.35, 4.35, 0.08, 40);
  const standDrumGeo = new THREE.CylinderGeometry(2.7, 3.0, standDrumH, 40);
  const standCapGeo = new THREE.CylinderGeometry(3.02, 3.02, 0.24, 40);
  ownedGeometries.push(standBaseGeo, standCarpetGeo, standDrumGeo, standCapGeo);
  const addStandPart = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, cast: boolean): void => {
    const part = new THREE.Mesh(geo, mat);
    part.position.y = y;
    part.castShadow = cast && !isSoftwareGl;
    part.receiveShadow = true;
    trophyStage.add(part);
  };
  addStandPart(standBaseGeo, stoneMat, 0.21, false);
  addStandPart(standCarpetGeo, carpetMat, 0.44, false);
  addStandPart(standDrumGeo, stoneMat, CARPET_TOP_Y + standDrumH * 0.5, true);
  addStandPart(standCapGeo, marbleMat, TROPHY_STAND_TOP_Y - 0.12, true);

  // Aros dourados no pé do tambor e na borda do tampo
  for (const ringY of [CARPET_TOP_Y + 0.12, TROPHY_STAND_TOP_Y - 0.12]) {
    const trimRing = new THREE.Mesh(trimRingGeo, goldTrimMat);
    trimRing.rotation.x = Math.PI / 2;
    trimRing.position.y = ringY;
    trophyStage.add(trimRing);
  }

  const haloRing = new THREE.Mesh(haloRingGeo, haloMat);
  haloRing.rotation.x = -Math.PI / 2;
  haloRing.position.y = CARPET_TOP_Y + 0.05;
  trophyStage.add(haloRing);

  // Vertical soft golden spotlight aura rising cleanly from the trophy stand
  const trophyBeam = new THREE.Mesh(trophyBeamGeo, beamMat);
  trophyBeam.position.y = TROPHY_STAND_TOP_Y + 11;
  trophyBeam.frustumCulled = false;
  trophyStage.add(trophyBeam);

  // Twin golden spotlight stanchions flanking the podium terrace
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.26, 9.6, 8);
  const headGeo = new THREE.BoxGeometry(1.1, 0.55, 0.8);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff8c5 });
  ownedGeometries.push(poleGeo, headGeo);
  ownedMaterials.push(bulbMat);
  // (nos cantos de trás, para não cruzarem os karts vistos da câmera do pódio)
  [-9.9, 9.9].forEach((px) => {
    const pole = new THREE.Mesh(poleGeo, stoneMat);
    pole.position.set(px, 4.8, -5.4);
    pedestalGroup.add(pole);

    const head = new THREE.Mesh(headGeo, bulbMat);
    head.position.set(px, 9.7, -5.1);
    head.rotation.set(0.55, px > 0 ? -0.55 : 0.55, 0);
    pedestalGroup.add(head);
  });

  // Strong warm stadium lighting making the trophy & podium gleam dramatically in all weathers
  // Emissive trophy finish + halo ring + sky light beam give full golden glow without adding
  // late PointLights that force Three.js to recompile every MeshStandardMaterial shader mid-boot!

  // Instant gleaming procedural golden Championship Trophy fallback (automatically replaced when trofeu.glb loads)
  const fallbackTrophyGroup = new THREE.Group();
  fallbackTrophyGroup.position.y = TROPHY_STAND_TOP_Y;
  fallbackTrophyGroup.scale.setScalar(TROPHY_HEIGHT / 17.55); // altura do modelo procedural abaixo
  const fbGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    emissive: 0x9a6508,
    emissiveIntensity: 0.42,
    roughness: 0.16,
    metalness: 0.92,
  });
  const fbPedestalGeo = new THREE.CylinderGeometry(2.3, 2.9, 2.2, 24);
  const fbStemGeo = new THREE.CylinderGeometry(0.95, 1.45, 4.6, 20);
  const fbCupGeo = new THREE.CylinderGeometry(4.5, 2.1, 7.4, 28);
  const fbRimGeo = new THREE.TorusGeometry(4.55, 0.36, 12, 32);
  const fbHandleGeo = new THREE.TorusGeometry(2.35, 0.34, 10, 24, Math.PI * 1.15);
  const fbStarGeo = new THREE.OctahedronGeometry(1.55, 0);
  ownedMaterials.push(fbGoldMat);
  ownedGeometries.push(fbPedestalGeo, fbStemGeo, fbCupGeo, fbRimGeo, fbHandleGeo, fbStarGeo);

  const fbBase = new THREE.Mesh(fbPedestalGeo, stoneMat);
  fbBase.position.y = 1.1;
  fallbackTrophyGroup.add(fbBase);
  const fbStem = new THREE.Mesh(fbStemGeo, fbGoldMat);
  fbStem.position.y = 4.4;
  fallbackTrophyGroup.add(fbStem);
  const fbCup = new THREE.Mesh(fbCupGeo, fbGoldMat);
  fbCup.position.y = 10.2;
  fallbackTrophyGroup.add(fbCup);
  const fbRim = new THREE.Mesh(fbRimGeo, fbGoldMat);
  fbRim.rotation.x = Math.PI / 2;
  fbRim.position.y = 13.9;
  fallbackTrophyGroup.add(fbRim);
  [-1, 1].forEach((side) => {
    const handle = new THREE.Mesh(fbHandleGeo, fbGoldMat);
    handle.position.set(side * 3.7, 10.8, 0);
    handle.rotation.z = side > 0 ? -Math.PI * 0.56 : Math.PI * 0.44;
    fallbackTrophyGroup.add(handle);
  });
  const fbStar = new THREE.Mesh(fbStarGeo, goldTrimMat);
  fbStar.position.y = 16.0;
  fallbackTrophyGroup.add(fbStar);
  trophyStage.add(fallbackTrophyGroup);

  // Orbiting golden celebration sparkles surrounding the trophy during victory mode
  const trophySparkleCount = isSoftwareGl ? 24 : 54;
  const trophySparklePos = new Float32Array(trophySparkleCount * 3);
  const trophySparklePhase = new Float32Array(trophySparkleCount);
  const trophySparkleRadius = new Float32Array(trophySparkleCount);
  const trophySparkleHeight = new Float32Array(trophySparkleCount);
  for (let i = 0; i < trophySparkleCount; i++) {
    trophySparklePhase[i] = (i / trophySparkleCount) * Math.PI * 2 + Math.random() * 0.4;
    trophySparkleRadius[i] = 3.8 + Math.random() * 3.4;
    trophySparkleHeight[i] = TROPHY_STAND_TOP_Y + 0.8 + Math.random() * 15;
    trophySparklePos[i * 3] = Math.cos(trophySparklePhase[i]) * trophySparkleRadius[i];
    trophySparklePos[i * 3 + 1] = trophySparkleHeight[i];
    trophySparklePos[i * 3 + 2] = Math.sin(trophySparklePhase[i]) * trophySparkleRadius[i];
  }
  const trophySparkleGeo = new THREE.BufferGeometry();
  trophySparkleGeo.setAttribute('position', new THREE.BufferAttribute(trophySparklePos, 3));
  const trophySparkleMat = new THREE.PointsMaterial({
    color: 0xffe885,
    map: createSoftDot(),
    size: 0.5,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedGeometries.push(trophySparkleGeo);
  ownedMaterials.push(trophySparkleMat);
  const trophySparkles = new THREE.Points(trophySparkleGeo, trophySparkleMat);
  trophySparkles.visible = false;
  trophySparkles.frustumCulled = false;
  trophyStage.add(trophySparkles);

  let victoryMode = false;
  let disposed = false;

  // 2. Progressively load & mount each GLB prop ONE AT A TIME via the rate-limit-safe queue
  const populatePropsSequentially = async (): Promise<void> => {
    const safeLoad = async (
      url: string,
      targetMaxDim: number,
      isMetallicTrophy = false
    ): Promise<NormalizedPropPrimitive[] | null> => {
      if (disposed) return null;
      try {
        const prims = await loadNormalizedPropPrimitives(
          url,
          targetMaxDim,
          maxAnisotropy,
          isMetallicTrophy,
          isSoftwareGl
        );
        if (disposed) {
          for (const p of prims) {
            p.geometry.dispose();
            disposeMaterialAndTextures(p.material);
          }
          return null;
        }
        return prims;
      } catch (err) {
        console.warn(`[sceneryPropsLoader] Failed to load ${url}:`, err);
        return null;
      }
    };

    let mountedProps = 0;
    const totalProps = 6;
    const reportPropDone = () => {
      mountedProps += 1;
      onPropMounted?.(mountedProps, totalProps);
    };

    // Prefetch ALL scenery props + trees together in 1 single packed Meshopt+WebP HTTP request (0 requests when cached!)
    await prefetchGlbPack('world', WORLD_PACK_URLS, 'high');

    // 2a. Hero Championship Trophy (visible right beside Start/Finish)
    const trophyPrims = await safeLoad('/models/props/trofeu.glb', TROPHY_HEIGHT, true);
    if (trophyPrims && trophyPrims.length > 0 && !disposed) {
      trophySpinner = new THREE.Group();
      trophySpinner.position.y = TROPHY_STAND_TOP_Y;
      for (const prim of trophyPrims) {
        ownedGeometries.push(prim.geometry);
        ownedMaterials.push(prim.material);
        const mesh = new THREE.Mesh(prim.geometry, prim.material);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        trophySpinner.add(mesh);
      }
      trophyStage.add(trophySpinner);
      fallbackTrophyGroup.visible = false;
    }
    reportPropDone();

    // 2b. Grandstand Crowd mixing cute_cat_group.glb + static articulated 3D cheering cats
    const cutePrims = await safeLoad('/models/props/cute_cat_group.glb', 3.25, false);
    if (!disposed && config.grandstandSpots.length > 0 && cutePrims && cutePrims.length > 0) {
      const main = cutePrims[0];
      const crowd = buildJumpingCatCrowd(config.grandstandSpots, main.geometry, main.material, isSoftwareGl);
      ownedGeometries.push(main.geometry, ...crowd.geometries);
      ownedMaterials.push(main.material);
      crowdController = crowd;
      group.add(crowd.group);
    } else if (!disposed && config.grandstandSpots.length > 0) {
      // Reserva: se o modelo dos gatinhos não carregar, usa a torcida simples
      crowdController = buildInstancedCatCrowd(
        config.grandstandSpots,
        cutePrims && cutePrims.length > 0 ? cutePrims : null,
        isSoftwareGl,
        ownedGeometries,
        ownedMaterials
      );
      group.add(crowdController.group);
    }
    reportPropDone();

    // 2c. Static grounded 3D Fish models (fish.glb) — spatially chunked & frustum-culled
    const fishPrims = await safeLoad('/models/props/fish.glb', 4.4, false);
    if (fishPrims && fishPrims.length > 0 && config.fishSpots.length > 0 && !disposed) {
      for (let pIdx = 0; pIdx < fishPrims.length; pIdx++) {
        const prim = fishPrims[pIdx];
        ownedGeometries.push(prim.geometry);
        ownedMaterials.push(prim.material);

        const chunks = buildSpatiallyChunkedInstancedMeshes(
          prim.geometry,
          prim.material,
          config.fishSpots,
          `scenery_fish_${pIdx}`,
          (sp, d) => {
            d.position.set(sp.x, PROP_BASE_Y, sp.z);
            d.rotation.set(sp.pitch ?? 0, sp.yaw, sp.roll ?? 0);
            d.scale.setScalar(sp.scale);
          },
          { castShadow: false, receiveShadow: true }
        );
        for (const ch of chunks) group.add(ch);
      }
    }
    reportPropDone();

    // 2d. Visual-only Racing Cat Tires (racing_cat_tires.glb) — spatially chunked & frustum-culled
    const tirePrims = await safeLoad('/models/props/racing_cat_tires.glb', 4.85, false);
    if (tirePrims && tirePrims.length > 0 && config.tireSpots.length > 0 && !disposed) {
      for (let pIdx = 0; pIdx < tirePrims.length; pIdx++) {
        const prim = tirePrims[pIdx];
        ownedGeometries.push(prim.geometry);
        ownedMaterials.push(prim.material);

        const chunks = buildSpatiallyChunkedInstancedMeshes(
          prim.geometry,
          prim.material,
          config.tireSpots,
          `scenery_racing_tires_${pIdx}`,
          (sp, d) => {
            d.position.set(sp.x, PROP_BASE_Y, sp.z);
            d.rotation.set(0, sp.yaw, 0);
            d.scale.setScalar(sp.scale * 1.4); // gatinhos dos pneus maiores
          },
          { castShadow: false, receiveShadow: true }
        );
        for (const ch of chunks) group.add(ch);
      }
    }
    reportPropDone();

    // 2e. Yarn Balls — render ALL yarn spots with instanced novelo.glb (fallback to procedural only if GLB fails)
    const noveloPrims = await safeLoad('/models/props/novelo.glb', 3.4, false);
    if (!disposed) {
      const hasNoveloGlb = Boolean(noveloPrims && noveloPrims.length > 0);
      if (hasNoveloGlb && noveloPrims && config.yarnSpots.length > 0) {
        for (let pIdx = 0; pIdx < noveloPrims.length; pIdx++) {
          const prim = noveloPrims[pIdx];
          ownedGeometries.push(prim.geometry);
          ownedMaterials.push(prim.material);

          const chunks = buildSpatiallyChunkedInstancedMeshes(
            prim.geometry,
            prim.material,
            config.yarnSpots,
            `scenery_novelo_${pIdx}`,
            (sp, d) => {
              d.position.set(sp.x, PROP_BASE_Y, sp.z);
              d.rotation.set(0, sp.yaw, 0);
              d.scale.setScalar(Math.max(0.75, sp.radius / 1.7));
            },
            { castShadow: false, receiveShadow: true }
          );
          for (const ch of chunks) group.add(ch);
        }
      } else {
        for (const yarnSpot of config.yarnSpots) {
          const yarnBall = buildProceduralYarnBall(yarnSpot, ownedGeometries, ownedMaterials, false);
          group.add(yarnBall);
        }
      }
    }
    reportPropDone();

    // 2f. Randomized Catnip Jars (catnip_jar.glb) — spatially chunked & frustum-culled
    const catnipPrims = await safeLoad('/models/props/catnip_jar.glb', 4.1, false);
    if (catnipPrims && catnipPrims.length > 0 && config.catnipSpots.length > 0 && !disposed) {
      for (let pIdx = 0; pIdx < catnipPrims.length; pIdx++) {
        const prim = catnipPrims[pIdx];
        ownedGeometries.push(prim.geometry);
        ownedMaterials.push(prim.material);

        const chunks = buildSpatiallyChunkedInstancedMeshes(
          prim.geometry,
          prim.material,
          config.catnipSpots,
          `scenery_catnip_${pIdx}`,
          (sp, d) => {
            d.position.set(sp.x, PROP_BASE_Y, sp.z);
            d.rotation.set(0, sp.yaw, 0);
            d.scale.setScalar(sp.scale);
          },
          { castShadow: false, receiveShadow: true }
        );
        for (const ch of chunks) group.add(ch);
      }
    }
    onPropMounted?.(totalProps, totalProps);
  };

  const readyPromise = populatePropsSequentially();

  return {
    group,
    readyPromise,
    setVictoryMode: (active: boolean) => {
      victoryMode = active;
      trophySparkles.visible = active;
      if (!active) beamMat.opacity = 0.05;
      haloMat.opacity = active ? 0.78 : 0.55;
    },
    update: (dt: number, elapsed: number, focusX?: number, focusZ?: number) => {
      const spinSpeed = victoryMode ? 0.62 : 0.28;
      if (trophySpinner) {
        trophySpinner.rotation.y += dt * spinSpeed;
      } else if (fallbackTrophyGroup.visible) {
        fallbackTrophyGroup.rotation.y += dt * spinSpeed;
      }
      if (victoryMode) {
        beamMat.opacity = 0.05 + Math.sin(elapsed * 3.1) * 0.01;
        haloMat.opacity = 0.72 + Math.sin(elapsed * 4.2) * 0.16;
        const posAttr = trophySparkleGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < trophySparkleCount; i++) {
          const ang = trophySparklePhase[i] + elapsed * (0.55 + (i % 5) * 0.09);
          const rad = trophySparkleRadius[i] + Math.sin(elapsed * 1.9 + i) * 0.55;
          const rise = ((trophySparkleHeight[i] + elapsed * (1.1 + (i % 4) * 0.2)) % 15.5) + TROPHY_STAND_TOP_Y + 0.5;
          trophySparklePos[i * 3] = Math.cos(ang) * rad;
          trophySparklePos[i * 3 + 1] = rise;
          trophySparklePos[i * 3 + 2] = Math.sin(ang) * rad;
        }
        posAttr.needsUpdate = true;
      }
      if (crowdController) {
        crowdController.update(elapsed, focusX, focusZ);
      }
    },
    dispose: () => {
      disposed = true;
      group.clear();
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) disposeMaterialAndTextures(m);
    },
  };
}
