import * as THREE from 'three';
import type { BoostPad, HazardZone, MinimapMeta, NitroPickup, TrackHazardSettings, TrackId, TrackSample } from './types';
import type { ProceduralTextureSet } from './textures';
import type { TreeSpot } from './treeLoader';
import type { SceneryPropsConfig } from './sceneryPropsLoader';
import type { PawBoostPadSystem } from './pawBoostPad';

/** Núcleo comum às pistas: traçado, projeção, asfalto, zebras, cercas, boosts e perigos. */
/** O que os eventos da pista fazem com um kart neste instante */
export interface TrackEventEffect {
  /** Empurrão lateral em m/s² (positivo = direita da pista) */
  push: number;
  /** Perda de velocidade máxima e aderência, de 0 a 1 */
  drag: number;
  hit: 'pata' | 'pedra' | 'fogo' | 'anel' | null;
}

/** Eventos próprios de uma pista (hoje, só a do deserto), iguais para jogador, bots e online. */
export interface TrackEvents {
  /** Quanto a areia encobre a visão do jogador, de 0 a 1 */
  haze: number;
  notice: string | null;
  reset(seed: number): void;
  configure(settings: TrackHazardSettings): void;
  affect(id: string, s: number, lateral: number, airborne: boolean, raceTime: number): TrackEventEffect;
  avoid(s: number, lane: number, safeHalf: number, speed: number, raceTime: number): number;
  update(raceTime: number, dt: number, playerS: number): void;
}

export interface TrackData {
  events: TrackEvents | null;
  id: TrackId;
  /** Frações da volta com fileiras de caixas de itens */
  itemRows: readonly number[];
  curve: THREE.CatmullRomCurve3;
  totalLength: number;
  samples: TrackSample[];
  sampleCount: number;
  hazards: HazardZone[];
  boostPads: BoostPad[];
  nitroPickups: NitroPickup[];
  minimapPath: Array<{ x: number; y: number }>;
  minimapMeta: MinimapMeta;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  getSampleAtS: (s: number) => TrackSample;
  projectToTrack: (pos: THREE.Vector3, hintS?: number) => {
    sample: TrackSample;
    lateral: number;
    distY: number;
    distSq: number;
  };
  groundGroup: THREE.Group;
  animatedFlags: THREE.Mesh[];
  animatedWaterTex: THREE.CanvasTexture;
  animatedBoostTex: THREE.CanvasTexture;
  pawBoostSystem: PawBoostPadSystem;
  animatedTail: THREE.Group | null;
  animatedYarn: THREE.Group | null;
  treeSpots: TreeSpot[];
  sceneryProps: SceneryPropsConfig;
  asphaltMaterial: THREE.MeshStandardMaterial;
  nightLampGroup: THREE.Group;
  podiumFocus: { x: number; y: number; z: number; yaw: number };
  trophyStand: { x: number; z: number };
  /** O kart já está na borda do salto e pode decolar da patinha de lançamento */
  canLaunchFrom: (pos: THREE.Vector3) => boolean;
}

export const ROAD_HALF_WIDTH = 10.4;
export const FINISH_S = 34;

export type TrackSectionInfo = Pick<
  TrackSample,
  | 'isBridge'
  | 'isTunnel'
  | 'isSpiral'
  | 'isRamp'
  | 'isJumpGap'
  | 'hasLeftCurb'
  | 'hasRightCurb'
  | 'roadHalfWidth'
>;

export function createTrackPath(
  controlPoints: THREE.Vector3[],
  classify: (point: THREE.Vector3, s: number, totalLength: number) => TrackSectionInfo
) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'centripetal', 0.45);
  const totalLength = curve.getLength();
  const sampleCount = 720;

  // Build evenly-spaced lookup samples
  const samples: TrackSample[] = [];
  const worldUp = new THREE.Vector3(0, 1, 0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const s = t * totalLength;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z);
    maxZ = Math.max(maxZ, point.z);

    samples.push({ s, t, point, tangent, right, up, ...classify(point, s, totalLength) });
  }

  // Add slight padding to minimap bounds
  const pad = 16;
  const bounds = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const span = Math.max(spanX, spanZ);
  const offX = (span - spanX) * 0.5;
  const offZ = (span - spanZ) * 0.5;

  const toMinimap = (x: number, z: number) => ({
    x: (x - bounds.minX + offX) / span,
    y: (z - bounds.minZ + offZ) / span,
  });

  const minimapPath: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sampleCount; i += 4) {
    minimapPath.push(toMinimap(samples[i].point.x, samples[i].point.z));
  }

  const getSampleAtS = (sInput: number): TrackSample => {
    const sNorm = ((sInput % totalLength) + totalLength) % totalLength;
    const idx = Math.floor((sNorm / totalLength) * sampleCount) % sampleCount;
    return samples[idx];
  };

  // Zero-allocation interpolated sample + projection result (eliminates GC spikes & spiral stair-step shaking!)
  const interpSample: TrackSample = {
    s: samples[0].s,
    t: samples[0].t,
    point: samples[0].point.clone(),
    tangent: samples[0].tangent.clone(),
    right: samples[0].right.clone(),
    up: samples[0].up.clone(),
    isBridge: false,
    isTunnel: false,
    isSpiral: false,
    isRamp: false,
    isJumpGap: false,
    hasLeftCurb: false,
    hasRightCurb: false,
    roadHalfWidth: ROAD_HALF_WIDTH,
  };
  const projResult = {
    sample: interpSample,
    lateral: 0,
    distY: 0,
    distSq: 0,
  };

  // Fast closest-point projection with continuous linear interpolation between adjacent samples!
  const projectToTrack = (pos: THREE.Vector3, hintS?: number) => {
    let bestIdx = 0;
    let bestScore = Infinity;

    if (hintS !== undefined) {
      const centerIdx =
        Math.floor(((((hintS % totalLength) + totalLength) % totalLength) / totalLength) * sampleCount) % sampleCount;
      const searchWindow = 42;
      for (let d = -searchWindow; d <= searchWindow; d++) {
        const idx = (centerIdx + d + sampleCount) % sampleCount;
        const p = samples[idx].point;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        // Stronger vertical weighting prevents jumping between stacked spiral turns
        const score = dx * dx + dz * dz + dy * dy * 4.8;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }
    } else {
      for (let i = 0; i < sampleCount; i++) {
        const p = samples[i].point;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        const dz = pos.z - p.z;
        const score = dx * dx + dz * dz + dy * dy * 4.8;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    const base = samples[bestIdx];
    const nextIdx = (bestIdx + 1) % sampleCount;
    const prevIdx = (bestIdx - 1 + sampleCount) % sampleCount;
    const stepLen = totalLength / sampleCount;

    // Signed projection along local tangent picks the exact adjacent segment for smooth interpolation
    const rx0 = pos.x - base.point.x;
    const rz0 = pos.z - base.point.z;
    const ry0 = pos.y - base.point.y;
    const along = rx0 * base.tangent.x + ry0 * base.tangent.y + rz0 * base.tangent.z;

    const sA = along >= 0 ? base : samples[prevIdx];
    const sB = along >= 0 ? samples[nextIdx] : base;
    const segDx = sB.point.x - sA.point.x;
    const segDy = sB.point.y - sA.point.y;
    const segDz = sB.point.z - sA.point.z;
    const segLenSq = segDx * segDx + segDy * segDy + segDz * segDz || 1;
    const alpha = THREE.MathUtils.clamp(
      ((pos.x - sA.point.x) * segDx + (pos.y - sA.point.y) * segDy + (pos.z - sA.point.z) * segDz) / segLenSq,
      0,
      1
    );

    interpSample.s = (sA.s + alpha * stepLen) % totalLength;
    interpSample.t = interpSample.s / totalLength;
    interpSample.point.set(
      sA.point.x + segDx * alpha,
      sA.point.y + segDy * alpha,
      sA.point.z + segDz * alpha
    );
    interpSample.tangent.lerpVectors(sA.tangent, sB.tangent, alpha).normalize();
    interpSample.right.lerpVectors(sA.right, sB.right, alpha).normalize();
    interpSample.up.lerpVectors(sA.up, sB.up, alpha).normalize();
    interpSample.isBridge = base.isBridge;
    interpSample.isTunnel = base.isTunnel;
    interpSample.isSpiral = base.isSpiral;
    interpSample.isRamp = base.isRamp;
    interpSample.isJumpGap = base.isJumpGap;
    interpSample.hasLeftCurb = base.hasLeftCurb;
    interpSample.hasRightCurb = base.hasRightCurb;
    interpSample.roadHalfWidth = sA.roadHalfWidth + (sB.roadHalfWidth - sA.roadHalfWidth) * alpha;
    const elevA = sA.isSpiral || sA.isBridge || sA.isRamp;
    const elevB = sB.isSpiral || sB.isBridge || sB.isRamp;
    const leftA = elevA ? sA.roadHalfWidth - 0.14 : sA.hasLeftCurb ? sA.roadHalfWidth + 1.08 : sA.roadHalfWidth - 0.05;
    const leftB = elevB ? sB.roadHalfWidth - 0.14 : sB.hasLeftCurb ? sB.roadHalfWidth + 1.08 : sB.roadHalfWidth - 0.05;
    const rightA = elevA ? sA.roadHalfWidth - 0.14 : sA.hasRightCurb ? sA.roadHalfWidth + 1.08 : sA.roadHalfWidth - 0.05;
    const rightB = elevB ? sB.roadHalfWidth - 0.14 : sB.hasRightCurb ? sB.roadHalfWidth + 1.08 : sB.roadHalfWidth - 0.05;
    interpSample.leftWallInner = leftA + (leftB - leftA) * alpha;
    interpSample.rightWallInner = rightA + (rightB - rightA) * alpha;

    const relX = pos.x - interpSample.point.x;
    const relZ = pos.z - interpSample.point.z;
    projResult.sample = interpSample;
    projResult.lateral = relX * interpSample.right.x + relZ * interpSample.right.z;
    projResult.distY = pos.y - interpSample.point.y;
    projResult.distSq = bestScore;
    return projResult;
  };

  return {
    curve,
    totalLength,
    sampleCount,
    samples,
    bounds,
    minimapPath,
    toMinimap,
    getSampleAtS,
    projectToTrack,
  };
}

export interface RoadStyle {
  /** Material das pontes e rampas */
  elevatedMaterial: THREE.Material;
  deckMaterial: THREE.Material;
  barrierMaterial: THREE.Material;
  /** Alambrado alto de corrida acima da mureta */
  fence: boolean;
}

/** Monta asfalto, tabuleiro, zebras, muretas e alambrado; devolve o material do asfalto. */
export function buildRoadMeshes(
  groundGroup: THREE.Group,
  path: Pick<ReturnType<typeof createTrackPath>, 'samples' | 'sampleCount' | 'totalLength'>,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  style: RoadStyle
): THREE.MeshStandardMaterial {
  const { samples, sampleCount, totalLength } = path;
  const roadVerts: number[] = [];
  const roadUVs: number[] = [];
  const roadIdx: number[] = [];

  const woodVerts: number[] = [];
  const woodUVs: number[] = [];
  const woodIdx: number[] = [];

  const deckVerts: number[] = [];
  const deckIdx: number[] = [];

  const curbVerts: number[] = [];
  const curbUVs: number[] = [];
  const curbIdx: number[] = [];

  const barrierVerts: number[] = [];
  const barrierUVs: number[] = [];
  const barrierIdx: number[] = [];
  const fenceVerts: number[] = [];
  const fenceUVs: number[] = [];
  const fenceIdx: number[] = [];

  // Winding order fixed: (p0R - p0L) x (p1L - p0L) = right x tangent = +up (+Y)!
  const addRibbonQuad = (
    verts: number[],
    uvs: number[] | null,
    indices: number[],
    p0L: THREE.Vector3,
    p0R: THREE.Vector3,
    p1L: THREE.Vector3,
    p1R: THREE.Vector3,
    u0 = 0,
    u1 = 1,
    v0 = 0,
    v1 = 1
  ) => {
    const base = verts.length / 3;
    verts.push(
      p0L.x, p0L.y, p0L.z,
      p0R.x, p0R.y, p0R.z,
      p1L.x, p1L.y, p1L.z,
      p1R.x, p1R.y, p1R.z
    );
    if (uvs) {
      uvs.push(u0, v0, u1, v0, u0, v1, u1, v1);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  for (let i = 0; i < sampleCount; i++) {
    const s0 = samples[i];
    const s1 = samples[(i + 1) % sampleCount];
    if (s0.isJumpGap) continue;

    const hw = s0.roadHalfWidth;
    const p0L = s0.point.clone().addScaledVector(s0.right, -hw);
    const p0R = s0.point.clone().addScaledVector(s0.right, hw);
    const p1L = s1.point.clone().addScaledVector(s1.right, -hw);
    const p1R = s1.point.clone().addScaledVector(s1.right, hw);

    const v0 = (s0.s / 14);
    const v1 = (s0.s + (totalLength / sampleCount)) / 14;

    if (s0.isBridge || s0.isRamp) {
      addRibbonQuad(woodVerts, woodUVs, woodIdx, p0L, p0R, p1L, p1R, 0, 1, v0, v1);
    } else {
      addRibbonQuad(roadVerts, roadUVs, roadIdx, p0L, p0R, p1L, p1R, 0, 1, v0, v1);
    }

    // Thick underside deck well below the road surface to prevent any z-fighting
    const thickness = s0.isSpiral || s0.isRamp || s0.isBridge ? 1.05 : 0.45;
    const d0L = p0L.clone().add(new THREE.Vector3(0, -thickness, 0));
    const d0R = p0R.clone().add(new THREE.Vector3(0, -thickness, 0));
    const d1L = p1L.clone().add(new THREE.Vector3(0, -thickness, 0));
    const d1R = p1R.clone().add(new THREE.Vector3(0, -thickness, 0));
    const t0L = p0L.clone().add(new THREE.Vector3(0, -0.04, 0));
    const t0R = p0R.clone().add(new THREE.Vector3(0, -0.04, 0));
    const t1L = p1L.clone().add(new THREE.Vector3(0, -0.04, 0));
    const t1R = p1R.clone().add(new THREE.Vector3(0, -0.04, 0));
    // Left wall, Right wall, Underside
    addRibbonQuad(deckVerts, null, deckIdx, d0L, t0L, d1L, t1L);
    addRibbonQuad(deckVerts, null, deckIdx, t0R, d0R, t1R, d1R);
    addRibbonQuad(deckVerts, null, deckIdx, d0R, d0L, d1R, d1L);

    // Red-and-white racing curbs cleanly elevated 0.04m above deck edge
    const curbLift = 0.04;
    if (s0.hasLeftCurb) {
      const c0I = p0L.clone().add(new THREE.Vector3(0, curbLift, 0));
      const c1I = p1L.clone().add(new THREE.Vector3(0, curbLift, 0));
      const c0O = s0.point.clone().addScaledVector(s0.right, -hw - 1.25).add(new THREE.Vector3(0, 0.14, 0));
      const c1O = s1.point.clone().addScaledVector(s1.right, -hw - 1.25).add(new THREE.Vector3(0, 0.14, 0));
      addRibbonQuad(curbVerts, curbUVs, curbIdx, c0O, c0I, c1O, c1I, 0, 1, s0.s / 6, (s0.s + totalLength / sampleCount) / 6);
    }
    if (s0.hasRightCurb) {
      const c0I = p0R.clone().add(new THREE.Vector3(0, curbLift, 0));
      const c1I = p1R.clone().add(new THREE.Vector3(0, curbLift, 0));
      const c0O = s0.point.clone().addScaledVector(s0.right, hw + 1.25).add(new THREE.Vector3(0, 0.14, 0));
      const c1O = s1.point.clone().addScaledVector(s1.right, hw + 1.25).add(new THREE.Vector3(0, 0.14, 0));
      addRibbonQuad(curbVerts, curbUVs, curbIdx, c0I, c0O, c1I, c1O, 0, 1, s0.s / 6, (s0.s + totalLength / sampleCount) / 6);
    }

    // Formula 1 style concrete base barrier + tall catch fence CONNECTED FLUSH to road/deck!
    // (Left open only across the airborne jump gap and inside the giant cat mouth tunnel.)
    if (!s0.isTunnel && !s1.isTunnel) {
      const wallH = 1.08;
      const wallThick = 0.42;
      const fenceTopH = s0.isSpiral ? 3.9 : 4.25;
      const elevated = s0.isSpiral || s0.isBridge || s0.isRamp;
      const elevated1 = s1.isSpiral || s1.isBridge || s1.isRamp;
      const baseDepth = elevated ? -1.12 : -0.95;

      const fu0 = s0.s / 4.5;
      const fu1 = (s0.s + totalLength / sampleCount) / 4.5;

      [-1, 1].forEach((side) => {
        const hasCurb0 = side < 0 ? s0.hasLeftCurb : s0.hasRightCurb;
        const hasCurb1 = side < 0 ? s1.hasLeftCurb : s1.hasRightCurb;
        // Zero gap: sit directly on top of elevated deck edge, or flush against curb/asphalt edge!
        const innerOff0 = elevated ? s0.roadHalfWidth - 0.14 : hasCurb0 ? s0.roadHalfWidth + 1.08 : s0.roadHalfWidth - 0.05;
        const innerOff1 = elevated1 ? s1.roadHalfWidth - 0.14 : hasCurb1 ? s1.roadHalfWidth + 1.08 : s1.roadHalfWidth - 0.05;
        const outerOff0 = innerOff0 + wallThick;
        const outerOff1 = innerOff1 + wallThick;

        const b0IB = s0.point.clone().addScaledVector(s0.right, side * innerOff0).add(new THREE.Vector3(0, baseDepth, 0));
        const b0IT = s0.point.clone().addScaledVector(s0.right, side * innerOff0).add(new THREE.Vector3(0, wallH, 0));
        const b1IB = s1.point.clone().addScaledVector(s1.right, side * innerOff1).add(new THREE.Vector3(0, baseDepth, 0));
        const b1IT = s1.point.clone().addScaledVector(s1.right, side * innerOff1).add(new THREE.Vector3(0, wallH, 0));

        const b0OB = s0.point.clone().addScaledVector(s0.right, side * outerOff0).add(new THREE.Vector3(0, baseDepth, 0));
        const b0OT = s0.point.clone().addScaledVector(s0.right, side * outerOff0).add(new THREE.Vector3(0, wallH, 0));
        const b1OB = s1.point.clone().addScaledVector(s1.right, side * outerOff1).add(new THREE.Vector3(0, baseDepth, 0));
        const b1OT = s1.point.clone().addScaledVector(s1.right, side * outerOff1).add(new THREE.Vector3(0, wallH, 0));

        const bu0 = s0.s / 12;
        const bu1 = (s0.s + totalLength / sampleCount) / 12;
        // Solid 3-sided concrete barrier (inner face, top cap, outer face) seated into deck/ground!
        addRibbonQuad(barrierVerts, barrierUVs, barrierIdx, b0IB, b0IT, b1IB, b1IT, 1, 0, bu0, bu1);
        addRibbonQuad(barrierVerts, barrierUVs, barrierIdx, b0IT, b0OT, b1IT, b1OT, 0.1, 0.05, bu0, bu1);
        addRibbonQuad(barrierVerts, barrierUVs, barrierIdx, b0OT, b0OB, b1OT, b1OB, 0, 1, bu0, bu1);

        // Tall F1 galvanized catch fence rooted on the center of the concrete barrier top cap
        const centerOff0 = side * (innerOff0 + wallThick * 0.5);
        const centerOff1 = side * (innerOff1 + wallThick * 0.5);
        const tiltIn = side * 0.36;
        const f0B = s0.point.clone().addScaledVector(s0.right, centerOff0).add(new THREE.Vector3(0, wallH - 0.04, 0));
        const f1B = s1.point.clone().addScaledVector(s1.right, centerOff1).add(new THREE.Vector3(0, wallH - 0.04, 0));
        const f0T = s0.point.clone().addScaledVector(s0.right, centerOff0 - tiltIn).add(new THREE.Vector3(0, fenceTopH, 0));
        const f1T = s1.point.clone().addScaledVector(s1.right, centerOff1 - tiltIn).add(new THREE.Vector3(0, fenceTopH, 0));
        addRibbonQuad(fenceVerts, fenceUVs, fenceIdx, f0B, f0T, f1B, f1T, 0, 1, fu0, fu1);
      });
    }
  }

  const makeMesh = (
    verts: number[],
    uvs: number[] | null,
    idx: number[],
    mat: THREE.Material,
    receive = true,
    cast = false
  ) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = receive;
    m.castShadow = cast;
    groundGroup.add(m);
    return m;
  };

  const asphaltMaterial = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.18,
    roughnessMap: textures.asphaltRoughness,
    roughness: 1.0,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  makeMesh(roadVerts, roadUVs, roadIdx, asphaltMaterial, true, false);

  makeMesh(woodVerts, woodUVs, woodIdx, style.elevatedMaterial, true, true);

  makeMesh(
    deckVerts,
    null,
    deckIdx,
    style.deckMaterial,
    true,
    true
  );

  makeMesh(
    curbVerts,
    curbUVs,
    curbIdx,
    new THREE.MeshStandardMaterial({
      map: textures.curb,
      bumpMap: textures.curbBump,
      bumpScale: 0.22,
      roughness: 0.62,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    true,
    false
  );

  // Textured precast F1 concrete barrier wall (double-sided so visible from inside & outside circuit)
  makeMesh(
    barrierVerts,
    barrierUVs,
    barrierIdx,
    style.barrierMaterial,
    true,
    true
  );

  if (!style.fence) return asphaltMaterial;

  // Tall Formula 1 catch-fence wire mesh (lightweight transparent lattice)
  makeMesh(
    fenceVerts,
    fenceUVs,
    fenceIdx,
    new THREE.MeshStandardMaterial({
      map: textures.f1Fence,
      transparent: true,
      alphaTest: 0.08,
      roughness: 0.35,
      metalness: 0.78,
      side: THREE.DoubleSide,
    }),
    false,
    false
  );

  // Tall steel F1 catch-fence posts aligned EXACTLY to the barrier cap & canted wire mesh!
  const postData: Array<{ pStart: THREE.Vector3; pEnd: THREE.Vector3 }> = [];
  for (let i = 0; i < sampleCount; i += 5) {
    const s = samples[i];
    if (s.isJumpGap || s.isTunnel) continue;
    const elevated = s.isSpiral || s.isBridge || s.isRamp;
    const wallH = 1.08;
    const wallThick = 0.42;
    const fenceTopH = s.isSpiral ? 3.9 : 4.25;
    const tiltAmount = 0.36;
    [-1, 1].forEach((side) => {
      const hasCurb = side < 0 ? s.hasLeftCurb : s.hasRightCurb;
      const innerOff = elevated ? s.roadHalfWidth - 0.14 : hasCurb ? s.roadHalfWidth + 1.08 : s.roadHalfWidth - 0.05;
      const centerOff = side * (innerOff + wallThick * 0.5);
      const pStart = s.point.clone().addScaledVector(s.right, centerOff).add(new THREE.Vector3(0, wallH - 0.08, 0));
      const pEnd = s.point.clone().addScaledVector(s.right, centerOff - side * tiltAmount).add(new THREE.Vector3(0, fenceTopH + 0.08, 0));
      postData.push({ pStart, pEnd });
    });
  }
  if (postData.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.24, 1.0, 0.28);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.38,
      metalness: 0.72,
    });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, postData.length);
    const dummy = new THREE.Object3D();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    postData.forEach(({ pStart, pEnd }, idx) => {
      dir.subVectors(pEnd, pStart);
      const len = dir.length();
      dir.normalize();
      dummy.position.addVectors(pStart, pEnd).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(yAxis, dir);
      dummy.scale.set(1, len, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
    });
    postInst.castShadow = !isSoftwareGl;
    postInst.computeBoundingSphere();
    groundGroup.add(postInst);
  }

  // Continuous metallic top rail along the top of the F1 catch fence (single ribbon pass!)
  const railVerts: number[] = [];
  const railIdx: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const s0 = samples[i];
    const s1 = samples[(i + 1) % sampleCount];
    if (s0.isJumpGap || s0.isTunnel || s1.isTunnel) continue;
    const elev0 = s0.isSpiral || s0.isBridge || s0.isRamp;
    const elev1 = s1.isSpiral || s1.isBridge || s1.isRamp;
    const wallThick = 0.42;
    const topH0 = s0.isSpiral ? 3.9 : 4.25;
    const topH1 = s1.isSpiral ? 3.9 : 4.25;
    [-1, 1].forEach((side) => {
      const c0 = side * ((elev0 ? s0.roadHalfWidth - 0.14 : (side < 0 ? s0.hasLeftCurb : s0.hasRightCurb) ? s0.roadHalfWidth + 1.08 : s0.roadHalfWidth - 0.05) + wallThick * 0.5) - side * 0.36;
      const c1 = side * ((elev1 ? s1.roadHalfWidth - 0.14 : (side < 0 ? s1.hasLeftCurb : s1.hasRightCurb) ? s1.roadHalfWidth + 1.08 : s1.roadHalfWidth - 0.05) + wallThick * 0.5) - side * 0.36;
      const r0B = s0.point.clone().addScaledVector(s0.right, c0).add(new THREE.Vector3(0, topH0 - 0.06, 0));
      const r0T = s0.point.clone().addScaledVector(s0.right, c0).add(new THREE.Vector3(0, topH0 + 0.14, 0));
      const r1B = s1.point.clone().addScaledVector(s1.right, c1).add(new THREE.Vector3(0, topH1 - 0.06, 0));
      const r1T = s1.point.clone().addScaledVector(s1.right, c1).add(new THREE.Vector3(0, topH1 + 0.14, 0));
      addRibbonQuad(railVerts, null, railIdx, r0B, r0T, r1B, r1T);
    });
  }
  makeMesh(
    railVerts,
    null,
    railIdx,
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.35,
      metalness: 0.78,
      side: THREE.DoubleSide,
    }),
    false,
    false
  );

  return asphaltMaterial;
}

export function createHazardPlacer(
  groundGroup: THREE.Group,
  path: Pick<ReturnType<typeof createTrackPath>, 'getSampleAtS' | 'totalLength'>,
  textures: ProceduralTextureSet
) {
  const { getSampleAtS, totalLength } = path;
  const hazards: HazardZone[] = [];
  const placeHazard = (
    id: string,
    type: 'mud' | 'oil' | 'water',
    fracS: number,
    lateral: number,
    width: number,
    length: number
  ) => {
    const s = fracS * totalLength;
    const sample = getSampleAtS(s);
    const pos = sample.point.clone().addScaledVector(sample.right, lateral);
    pos.y += 0.11;
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);

    const tex = type === 'mud' ? textures.mud : type === 'oil' ? textures.oil : textures.shallowWater;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, length),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: type === 'mud' ? null : tex,
        emissive:
          type === 'oil'
            ? new THREE.Color(0xe9d5ff)
            : type === 'water'
              ? new THREE.Color(0x7dd3fc)
              : new THREE.Color(0x000000),
        emissiveIntensity: type === 'oil' ? 0.56 : type === 'water' ? 0.52 : 0,
        transparent: true,
        roughness: type === 'oil' ? 0.08 : type === 'water' ? 0.06 : 0.62,
        metalness: type === 'oil' ? 0.72 : type === 'water' ? 0.14 : 0.08,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      })
    );
    mesh.position.copy(pos);
    const hQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sample.up);
    const hYawQ = new THREE.Quaternion().setFromAxisAngle(sample.up, yaw);
    mesh.quaternion.copy(hYawQ).multiply(hQuat);
    mesh.rotateX(-Math.PI / 2);
    groundGroup.add(mesh);
    hazards.push({ id, type, s, lateral, width, length, position: pos.clone(), yaw, mesh, enabled: true });
  };
  return { hazards, placeHazard };
}

export function createBoostPadPlacer(
  groundGroup: THREE.Group,
  path: Pick<ReturnType<typeof createTrackPath>, 'getSampleAtS' | 'totalLength'>,
  pawBoostSystem: PawBoostPadSystem
) {
  const { getSampleAtS, totalLength } = path;
  const boostPads: BoostPad[] = [];
  const _pawFwd = new THREE.Vector3();
  const _pawUp = new THREE.Vector3();
  const _pawX = new THREE.Vector3();
  const _pawBasis = new THREE.Matrix4();

  const placeBoostPad = (
    id: string,
    fracS: number,
    lateral: number,
    width: number,
    length: number,
    strength: number,
    isLaunchPad = false
  ) => {
    const s = fracS * totalLength;
    const sample = getSampleAtS(s);
    const pos = sample.point.clone().addScaledVector(sample.right, lateral);
    pos.y += 0.05;

    boostPads.push({
      id,
      s,
      lateral,
      width,
      length,
      strength,
      isLaunchPad,
      position: pos.clone(),
      tangent: sample.tangent.clone(),
    });

    const pawGroup = pawBoostSystem.buildPadMesh(width, length, isLaunchPad);
    pawGroup.position.copy(pos);
    // Exact right-handed surface orientation: local +Y = road normal, local +Z = forward tangent (toes point ahead!)
    _pawFwd.copy(sample.tangent).normalize();
    _pawUp.copy(sample.up).normalize();
    _pawX.crossVectors(_pawUp, _pawFwd).normalize();
    _pawFwd.crossVectors(_pawX, _pawUp).normalize();
    _pawBasis.makeBasis(_pawX, _pawUp, _pawFwd);
    pawGroup.quaternion.setFromRotationMatrix(_pawBasis);
    groundGroup.add(pawGroup);
  };
  return { boostPads, placeBoostPad };
}
