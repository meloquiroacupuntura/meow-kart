import * as THREE from 'three';
import type { MinimapMeta, NitroPickup, TrackSample } from './types';
import type { ProceduralTextureSet } from './textures';
import type { TreeSpot, TreeZone } from './treeLoader';
import type {
  CatnipJarSpot,
  GrandstandSpot,
  SceneryPropSpot,
  SceneryPropsConfig,
  TireStackSpot,
  YarnBallSpot,
} from './sceneryPropsLoader';
import { createPawBoostPadSystem } from './pawBoostPad';
import { createGrandstandBuilder } from './grandstand';
import {
  buildRoadMeshes,
  createBoostPadPlacer,
  createHazardPlacer,
  createTrackPath,
  ROAD_HALF_WIDTH,
  type TrackData,
} from './trackCore';

const LAUNCH_TRIGGER_X = 39.2;
const SPIRAL_CENTER_X = 6;
const SPIRAL_CENTER_Z = -26;
const SPIRAL_RADIUS = 24.5;

function riverCenterX(z: number): number {
  return 56.0 + Math.sin((z - 2) * 0.04) * 3.8;
}

function createControlPoints(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];

  // Longer Start / Finish straight (heading -X through the MEOW KART arch at z = 92)
  pts.push(new THREE.Vector3(24, 0.3, 92));
  pts.push(new THREE.Vector3(-10, 0.3, 92)); // s ≈ 34m -> finish/start line!
  pts.push(new THREE.Vector3(-56, 0.3, 92));
  pts.push(new THREE.Vector3(-82, 0.3, 90));

  // Turn 1 — sweeping fluid right-hand corner toward the Giant Cat Mouth
  pts.push(new THREE.Vector3(-102, 0.3, 76));
  pts.push(new THREE.Vector3(-108, 0.3, 46));
  pts.push(new THREE.Vector3(-108, 0.3, 6));
  pts.push(new THREE.Vector3(-108, 0.3, -34)); // Cat mouth entrance

  // Inside the Giant Orange Tabby Cat Tunnel (widened smoothly for 20.8m road)
  pts.push(new THREE.Vector3(-104, 0.3, -58));
  pts.push(new THREE.Vector3(-86, 0.3, -74));
  pts.push(new THREE.Vector3(-62, 0.3, -70)); // Tunnel exit

  // Sweeping S-Curve chicane leading cleanly into the base of the Scratching-Post Spiral Tower
  pts.push(new THREE.Vector3(-46, 0.35, -46));
  pts.push(new THREE.Vector3(-44, 0.4, -10));
  pts.push(new THREE.Vector3(-26, 0.35, 6));
  pts.push(new THREE.Vector3(-4, 0.3, -1.5));

  // Ascending Spiral Tower (2 full smooth turns around the sisal post, R = 24.5m -> inner edge 14.1m!)
  const spiralTurns = 2.0;
  const stepsPerTurn = 18;
  const totalSpiralSteps = spiralTurns * stepsPerTurn;
  const baseHeight = 0.5;
  const totalRise = 26.0; // 13m headroom per turn!
  for (let i = 0; i <= totalSpiralSteps; i++) {
    const f = i / totalSpiralSteps;
    // Start at angle = +PI/2 (front bottom, heading +X) and go counterclockwise (decreasing angle)
    const angle = Math.PI * 0.5 - f * spiralTurns * Math.PI * 2;
    const x = SPIRAL_CENTER_X + Math.cos(angle) * SPIRAL_RADIUS;
    const z = SPIRAL_CENTER_Z + Math.sin(angle) * SPIRAL_RADIUS;
    const y = baseHeight + f * totalRise;
    pts.push(new THREE.Vector3(x, y, z));
  }

  // Launch deck at the top of the spiral (heading +X across the river at x = 56!)
  pts.push(new THREE.Vector3(24, 27.1, -1.5));
  pts.push(new THREE.Vector3(34, 27.55, -0.9));
  pts.push(new THREE.Vector3(42, 27.8, -0.5)); // Checkered launch lip

  // Airborne Jump Gap across the river (x ≈ 42.5..64.5 — exact 22m gap!)
  pts.push(new THREE.Vector3(53, 26.2, -0.1));
  pts.push(new THREE.Vector3(65, 22.8, 0.4));

  // Long, straight-aligned Wooden Trestle Landing Ramp + fast fluid east straight!
  pts.push(new THREE.Vector3(82, 18.0, 1.0));
  pts.push(new THREE.Vector3(104, 12.6, 1.6));
  pts.push(new THREE.Vector3(126, 7.2, 2.5));
  pts.push(new THREE.Vector3(144, 3.0, 11.0));
  pts.push(new THREE.Vector3(150, 0.85, 36.0));
  pts.push(new THREE.Vector3(142, 0.35, 66.0));
  pts.push(new THREE.Vector3(120, 0.35, 86.0));
  pts.push(new THREE.Vector3(88, 0.35, 92.0));

  // Wooden Arched Bridge crossing the blue river (x = 56)
  pts.push(new THREE.Vector3(68, 1.8, 92));
  pts.push(new THREE.Vector3(56, 3.2, 92)); // Bridge crest directly above river center
  pts.push(new THREE.Vector3(44, 1.8, 92));

  return pts;
}

export function buildTrackAndScenery(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): TrackData {
  const path = createTrackPath(createControlPoints(), (point) => {
    // Feature zone classifications derived from geometry
    const isBridge = point.z > 84 && point.x > 41 && point.x < 71;
    const isTunnel = point.x < -60 && point.z < -36;
    const distToSpiral = Math.hypot(point.x - SPIRAL_CENTER_X, point.z - SPIRAL_CENTER_Z);
    const isSpiral = distToSpiral < SPIRAL_RADIUS + 4.8 && point.y > 0.7 && point.x < 25.5;
    const isJumpGap = point.y > 19 && point.x > 42.5 && point.x < 64.5 && point.z > -10 && point.z < 12;
    const isRamp = point.x >= 64.5 && point.x < 158 && point.z > -6 && point.z < 72 && point.y > 0.6;

    // Red-and-white curbs on corners & straight approaches
    const isTurn1 = point.x < -68 && point.z > 62;
    const isSCurve = point.x > -56 && point.x < -8 && point.z > -52 && point.z < 18;
    const isEastTurn = point.x > 96 && point.z > 48;
    const isStartApproach = point.z > 84 && point.x > -42 && point.x < 42;

    // Generously widen landing deck along the whole straight runway after the jump!
    let roadHalfWidth = ROAD_HALF_WIDTH;
    if (isRamp && point.x < 132 && point.y > 4.2) {
      const landBlend = THREE.MathUtils.clamp((point.y - 4.2) / 8.0, 0, 1);
      roadHalfWidth = THREE.MathUtils.lerp(ROAD_HALF_WIDTH, 14.2, landBlend);
    }

    return {
      isBridge,
      isTunnel,
      isSpiral,
      isRamp,
      isJumpGap,
    hasLeftCurb: isTurn1 || isSCurve || isEastTurn || isStartApproach || isSpiral,
    hasRightCurb: isTurn1 || isSCurve || isEastTurn || isStartApproach,
    roadHalfWidth,
    };
  });
  const { curve, totalLength, sampleCount, samples, bounds, minimapPath, toMinimap, getSampleAtS, projectToTrack } =
    path;

  const riverPath: Array<{ x: number; y: number }> = [];
  for (let z = bounds.minZ - 8; z <= bounds.maxZ + 8; z += 10) {
    riverPath.push(toMinimap(riverCenterX(z), z));
  }

  const startRef = getSampleAtS(34);
  const tunnelRef = samples.find((s) => s.isTunnel) || samples[Math.floor(sampleCount * 0.22)];
  const minimapMeta: MinimapMeta = {
    riverPath,
    startPoint: toMinimap(startRef.point.x, startRef.point.z),
    spiralPoint: toMinimap(SPIRAL_CENTER_X, SPIRAL_CENTER_Z),
    tunnelPoint: toMinimap(tunnelRef.point.x, tunnelRef.point.z),
  };

  const groundGroup = new THREE.Group();
  scene.add(groundGroup);

  const animatedFlags: THREE.Mesh[] = [];

  // ─────────────────────────────────────────────────────────────────────────
  // 1. EXPANSIVE FLAT LUSH MEADOW TERRAIN (outer mountains removed for open horizon!)
  // ─────────────────────────────────────────────────────────────────────────
  const terrainGeo = new THREE.PlaneGeometry(760, 760, 64, 64);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const rc = riverCenterX(z);
    const distRiver = Math.abs(x - rc);

    let y = -0.05;
    // Carve smooth riverbed channel
    if (distRiver < 12.0) {
      const f = 1 - distRiver / 12.0;
      y -= f * f * 2.6;
    }
    tPos.setY(i, y);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.grass,
    bumpMap: textures.grassBump,
    bumpScale: 0.42,
    roughnessMap: textures.grassRoughness,
    roughness: 0.94,
    metalness: 0.0,
  });
  // World-space macro color modulation eliminates tile repetition across the vast outdoor meadow!
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGrassWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vGrassWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGrassWorldPos;
        float grassMacroWave(vec2 p) {
          float n1 = sin(p.x * 0.021 + sin(p.y * 0.016) * 1.45) * cos(p.y * 0.023 - cos(p.x * 0.014));
          float n2 = sin((p.x + p.y) * 0.052) * cos((p.x - p.y) * 0.046);
          return n1 * 0.65 + n2 * 0.35;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float gMacro = grassMacroWave(vGrassWorldPos.xz);
        float gDetail = grassMacroWave(vGrassWorldPos.xz * 2.5 + vec2(31.7, -19.3));
        vec3 warmMeadow = vec3(1.12, 1.10, 0.84);
        vec3 lushEmerald = vec3(0.84, 1.04, 0.80);
        vec3 shadedMoss = vec3(0.75, 0.88, 0.70);
        vec3 macroTint = mix(lushEmerald, warmMeadow, smoothstep(-0.65, 0.65, gMacro));
        macroTint = mix(macroTint, shadedMoss, smoothstep(0.22, 0.88, -gDetail) * 0.48);
        diffuseColor.rgb *= macroTint;`
      );
  };
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  groundGroup.add(terrain);

  // ─────────────────────────────────────────────────────────────────────────
  // 2. WINDING SPARKLING BLUE RIVER
  // ─────────────────────────────────────────────────────────────────────────
  const riverSegs = 80;
  const riverVerts: number[] = [];
  const riverUVs: number[] = [];
  const riverIdx: number[] = [];
  const riverHalfW = 7.4;
  for (let i = 0; i <= riverSegs; i++) {
    const f = i / riverSegs;
    const z = -260 + f * 520;
    const cx = riverCenterX(z);
    riverVerts.push(cx - riverHalfW, -1.05, z);
    riverVerts.push(cx + riverHalfW, -1.05, z);
    riverUVs.push(0, f * 12);
    riverUVs.push(1, f * 12);
    if (i < riverSegs) {
      const a = i * 2;
      riverIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverVerts, 3));
  riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(riverUVs, 2));
  riverGeo.setIndex(riverIdx);
  riverGeo.computeVertexNormals();
  const riverMat = new THREE.MeshStandardMaterial({
    map: textures.water,
    color: 0x38a3dc,
    emissive: 0x093554,
    emissiveIntensity: 0.24,
    roughness: 0.12,
    metalness: 0.28,
    envMapIntensity: 1.45,
    transparent: true,
    opacity: 0.94,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.receiveShadow = true;
  groundGroup.add(riverMesh);

  // Natural damp river earth/pebble banks lining both sides
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x5c5346, roughness: 0.94 });
  [-1, 1].forEach((side) => {
    const bVerts: number[] = [];
    const bIdx: number[] = [];
    for (let i = 0; i <= riverSegs; i++) {
      const z = -260 + (i / riverSegs) * 520;
      const cx = riverCenterX(z);
      bVerts.push(cx + side * (riverHalfW - 0.6), -0.95, z);
      bVerts.push(cx + side * (riverHalfW + 2.8), 0.02, z);
      if (i < riverSegs) {
        const a = i * 2;
        if (side > 0) bIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        else bIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bVerts, 3));
    bGeo.setIndex(bIdx);
    bGeo.computeVertexNormals();
    const bMesh = new THREE.Mesh(bGeo, bankMat);
    bMesh.receiveShadow = true;
    groundGroup.add(bMesh);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 3. CONTINUOUS ROAD RIBBON, DECK THICKNESS, CURBS & GUARDRAILS
  // ─────────────────────────────────────────────────────────────────────────
  const asphaltMaterial = buildRoadMeshes(groundGroup, path, textures, isSoftwareGl, {
    elevatedMaterial: new THREE.MeshStandardMaterial({
      map: textures.woodDeck,
      bumpMap: textures.woodBump,
      bumpScale: 0.14,
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    deckMaterial: new THREE.MeshStandardMaterial({ color: 0x6f4e30, roughness: 0.9 }),
    barrierMaterial: new THREE.MeshStandardMaterial({
      map: textures.concreteBarrier,
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
    fence: true,
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 4. ICONIC "MEOW KART" START/FINISH ARCH, CHECKER LINE & GRID
  // ─────────────────────────────────────────────────────────────────────────
  const finishSample = getSampleAtS(34); // right at x ≈ -10, z = 78
  const archGroup = new THREE.Group();
  archGroup.position.copy(finishSample.point);
  const archYaw = Math.atan2(finishSample.tangent.x, finishSample.tangent.z);
  archGroup.rotation.y = archYaw;
  groundGroup.add(archGroup);

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodBeam,
    color: 0xd4a068,
    roughness: 0.76,
  });

  // Two chunky wooden arch pillars spanning the wider 20.8m road!
  [-12.1, 12.1].forEach((px) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8.8, 2.2), woodMat);
    pillar.position.set(px, 4.4, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    archGroup.add(pillar);

    const basePlinth = new THREE.Mesh(
      new THREE.BoxGeometry(2.9, 0.9, 2.9),
      new THREE.MeshStandardMaterial({ color: 0x9c6e3f, roughness: 0.85 })
    );
    basePlinth.position.set(px, 0.45, 0);
    archGroup.add(basePlinth);
  });

  // Curved wooden cat-ear signboard spanning the wider road
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(26.6, 5.4, 1.8),
    new THREE.MeshStandardMaterial({
      map: textures.archSign,
      roughness: 0.65,
    })
  );
  signBoard.position.set(0, 10.0, 0);
  signBoard.castShadow = true;
  archGroup.add(signBoard);

  // Wooden cat ears crowning the arch!
  const earPinkMat = new THREE.MeshStandardMaterial({ color: 0xf4a5ae, roughness: 0.78 });
  [-8.6, 8.6].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(2.5, 4.0, 4), woodMat);
    ear.position.set(ex, 14.0, 0);
    ear.rotation.y = Math.PI * 0.25;
    ear.rotation.z = ex > 0 ? -0.18 : 0.18;
    ear.scale.set(1, 1, 0.55);
    ear.castShadow = true;
    archGroup.add(ear);

    const earInner = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.4, 4), earPinkMat);
    earInner.position.set(ex, 13.8, 0.7);
    earInner.rotation.y = Math.PI * 0.25;
    earInner.rotation.z = ex > 0 ? -0.18 : 0.18;
    earInner.scale.set(1, 1, 0.3);
    archGroup.add(earInner);
    const earInnerBack = earInner.clone();
    earInnerBack.position.z = -0.7;
    archGroup.add(earInnerBack);
  });

  // Checkered finish strip spanning full 20.8m asphalt width
  const finishLine = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 3.4),
    new THREE.MeshStandardMaterial({
      map: textures.checker,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  finishLine.rotation.x = -Math.PI / 2;
  finishLine.position.set(0, 0.08, 0);
  archGroup.add(finishLine);

  // White starting grid brackets behind the finish line
  // Note: in Three.js archGroup local space, +X = -finishSample.right, so gx = -lat!
  const bracketMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const gridOffsets = [
    [3.8, -6],
    [-3.8, -10],
    [3.8, -14],
    [-3.8, -18],
  ];
  gridOffsets.forEach(([gx, gz]) => {
    const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.34), bracketMat);
    frontBar.rotation.x = -Math.PI / 2;
    frontBar.position.set(gx, 0.07, gz + 1.45);
    archGroup.add(frontBar);

    [-1.55, 1.55].forEach((side) => {
      const sideBar = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 2.3), bracketMat);
      sideBar.rotation.x = -Math.PI / 2;
      sideBar.position.set(gx + side, 0.07, gz + 0.35);
      archGroup.add(sideBar);
    });
  });

  // Helper to create waving checkered flag poles
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.8 });
  const flagMat = new THREE.MeshStandardMaterial({
    map: textures.checker,
    side: THREE.DoubleSide,
    roughness: 0.7,
  });
  const addCheckeredFlag = (parent: THREE.Object3D, x: number, y: number, z: number, scale = 1) => {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * scale, 0.18 * scale, 7.2 * scale, 8), flagPoleMat);
    pole.position.y = 3.6 * scale;
    holder.add(pole);

    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(3.4 * scale, 2.2 * scale, 6, 2), flagMat);
    cloth.position.set(1.7 * scale, 5.8 * scale, 0);
    holder.add(cloth);
    animatedFlags.push(cloth);
    parent.add(holder);
  };

  addCheckeredFlag(archGroup, -14.2, 0, 1.2, 0.95);
  addCheckeredFlag(archGroup, 14.2, 0, 1.2, 0.95);

  // ─────────────────────────────────────────────────────────────────────────
  // 5. GIANT SMILING ORANGE TABBY CAT — TRUE SPLINE-ALIGNED HOLLOW MOUTH TUNNEL!
  // ─────────────────────────────────────────────────────────────────────────
  const furMat = new THREE.MeshStandardMaterial({
    map: textures.catFur,
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const innerMouthMat = new THREE.MeshStandardMaterial({
    color: 0x4b2421,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });
  const tongueMat = new THREE.MeshStandardMaterial({
    color: 0xe66a7f,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfff3de, roughness: 0.86, side: THREE.DoubleSide });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xf48b9c, roughness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfefefe, roughness: 0.35 });

  // Collect contiguous spline samples spanning the Cat Tunnel (entrance -> exit)
  const tunnelSamples: TrackSample[] = [];
  let tunnelStartIdx = -1;
  for (let i = 0; i < sampleCount; i++) {
    const s = samples[i];
    if (s.point.x < -60 && s.point.z < -30) {
      if (tunnelStartIdx < 0) tunnelStartIdx = i;
      tunnelSamples.push(s);
    } else if (tunnelStartIdx >= 0 && tunnelSamples.length > 10) {
      break;
    }
  }

  // Fallback safe indices if curve shifts
  const mouthSample = tunnelSamples[0] ?? getSampleAtS(totalLength * 0.2);
  const exitSample = tunnelSamples[tunnelSamples.length - 1] ?? getSampleAtS(totalLength * 0.26);

  // Build hollow curved outer fur arch & inner dark mouth lining widened cleanly for 20.8m road!
  const archSegs = 14;
  const rInnerX = 13.4; // wider than ROAD_HALF_WIDTH (10.4m) -> zero clipping!
  const rInnerY = 12.2; // generous ceiling well above kart & chase camera!
  const rOuterX = 16.4;
  const rOuterY = 15.0;

  const outerVerts: number[] = [];
  const outerUVs: number[] = [];
  const outerIdx: number[] = [];
  const innerVerts: number[] = [];
  const innerIdx: number[] = [];
  const lipVerts: number[] = [];
  const lipIdx: number[] = [];

  for (let i = 0; i < tunnelSamples.length; i++) {
    const ts = tunnelSamples[i];
    const v = i / Math.max(1, tunnelSamples.length - 1);
    for (let j = 0; j <= archSegs; j++) {
      const u = j / archSegs;
      const theta = Math.PI * (1 - u); // PI (left) -> 0 (right)
      const cx = Math.cos(theta);
      const sy = Math.sin(theta);

      // Outer fur arch vertex
      const ox = ts.point.x + ts.right.x * (cx * rOuterX);
      const oy = ts.point.y + sy * rOuterY - 0.6;
      const oz = ts.point.z + ts.right.z * (cx * rOuterX);
      outerVerts.push(ox, oy, oz);
      outerUVs.push(u * 2.2, v * 2.2);

      // Inner hollow tunnel ceiling vertex
      const ix = ts.point.x + ts.right.x * (cx * rInnerX);
      const iy = ts.point.y + sy * rInnerY - 0.2;
      const iz = ts.point.z + ts.right.z * (cx * rInnerX);
      innerVerts.push(ix, iy, iz);
    }

    if (i < tunnelSamples.length - 1) {
      const stride = archSegs + 1;
      for (let j = 0; j < archSegs; j++) {
        const a = i * stride + j;
        const b = a + 1;
        const c = (i + 1) * stride + j;
        const d = c + 1;
        outerIdx.push(a, c, b, b, c, d);
        innerIdx.push(a, b, c, b, d, c);
      }
    }
  }

  // Thick beveled arch rims sealing entrance & exit faces
  const sealEnd = (ts: TrackSample, flip: boolean) => {
    const base = lipVerts.length / 3;
    for (let j = 0; j <= archSegs; j++) {
      const u = j / archSegs;
      const theta = Math.PI * (1 - u);
      const cx = Math.cos(theta);
      const sy = Math.sin(theta);
      lipVerts.push(
        ts.point.x + ts.right.x * (cx * rInnerX),
        ts.point.y + sy * rInnerY - 0.2,
        ts.point.z + ts.right.z * (cx * rInnerX)
      );
      lipVerts.push(
        ts.point.x + ts.right.x * (cx * rOuterX),
        ts.point.y + sy * rOuterY - 0.6,
        ts.point.z + ts.right.z * (cx * rOuterX)
      );
    }
    for (let j = 0; j < archSegs; j++) {
      const a = base + j * 2;
      if (flip) lipIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else lipIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  };
  sealEnd(mouthSample, false);
  sealEnd(exitSample, true);

  const catGroup = new THREE.Group();
  groundGroup.add(catGroup);

  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(outerVerts, 3));
  outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outerUVs, 2));
  outerGeo.setIndex(outerIdx);
  outerGeo.computeVertexNormals();
  const outerMesh = new THREE.Mesh(outerGeo, furMat);
  outerMesh.castShadow = true;
  outerMesh.receiveShadow = true;
  outerMesh.frustumCulled = false; // Never cull cat body when turning inside/near mouth!
  catGroup.add(outerMesh);

  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(innerVerts, 3));
  innerGeo.setIndex(innerIdx);
  innerGeo.computeVertexNormals();
  const innerMesh = new THREE.Mesh(innerGeo, innerMouthMat);
  innerMesh.frustumCulled = false;
  catGroup.add(innerMesh);

  const lipGeo = new THREE.BufferGeometry();
  lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lipVerts, 3));
  lipGeo.setIndex(lipIdx);
  lipGeo.computeVertexNormals();
  const lipMesh = new THREE.Mesh(lipGeo, furMat);
  lipMesh.frustumCulled = false;
  catGroup.add(lipMesh);

  // Giant smiling cat face directly anchored to mouthSample facing approaching karts!
  const mouthYaw = Math.atan2(-mouthSample.tangent.x, -mouthSample.tangent.z);
  const catHead = new THREE.Group();
  catHead.position.copy(mouthSample.point);
  catHead.rotation.y = mouthYaw;
  catGroup.add(catHead);

  // Cute pink tongue carpet leading karts straight into the widened open smiling mouth!
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.08, 13.0), tongueMat);
  tongue.position.set(0, 0.05, 4.8);
  catHead.add(tongue);
  const tongueTip = new THREE.Mesh(new THREE.CylinderGeometry(6.7, 6.7, 0.08, 20), tongueMat);
  tongueTip.position.set(0, 0.05, 11.3);
  catHead.add(tongueTip);

  // Forehead dome sitting completely ABOVE the hollow mouth opening (y >= 12.2m!)
  const forehead = new THREE.Mesh(new THREE.SphereGeometry(14.8, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), furMat);
  forehead.scale.set(1.22, 0.72, 0.78);
  forehead.position.set(0, 12.4, -2.0);
  forehead.castShadow = true;
  forehead.frustumCulled = false;
  catHead.add(forehead);

  // Fluffy cream cheeks framing the LEFT & RIGHT outside edge of the widened road
  [-15.4, 15.4].forEach((cx) => {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(6.2, 16, 12), creamMat);
    cheek.scale.set(0.95, 0.92, 0.85);
    cheek.position.set(cx, 8.8, 1.4);
    cheek.castShadow = true;
    catHead.add(cheek);
  });

  // Big cartoon tabby ears crowning the head
  [-11.8, 11.8].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(5.2, 10.4, 4), furMat);
    ear.position.set(ex, 22.8, -1.4);
    ear.rotation.z = ex > 0 ? -0.32 : 0.32;
    ear.rotation.y = Math.PI * 0.25;
    ear.scale.set(1.0, 1.0, 0.55);
    ear.castShadow = true;
    catHead.add(ear);

    const earIn = new THREE.Mesh(new THREE.ConeGeometry(3.0, 6.2, 4), earPinkMat);
    earIn.position.set(ex * 0.97, 21.8, 1.0);
    earIn.rotation.z = ex > 0 ? -0.32 : 0.32;
    earIn.rotation.y = Math.PI * 0.25;
    earIn.scale.set(1.0, 1.0, 0.28);
    catHead.add(earIn);
  });

  // Cute pink nose perched cleanly above the open mouth arch
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.4, 14, 12), noseMat);
  nose.scale.set(1.35, 0.82, 0.8);
  nose.position.set(0, 14.2, 8.8);
  catHead.add(nose);

  // Happy closed smiling ^ ^ eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2b1b12 });
  [-7.0, 7.0].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.55, 8, 16, Math.PI), eyeMat);
    eye.position.set(ex, 17.6, 7.2);
    catHead.add(eye);
  });

  // Playful upper fangs framing the upper edges of the mouth opening (high & safe!)
  [-8.2, 8.2].forEach((fx) => {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.7, 8), whiteMat);
    fang.position.set(fx, 11.4, 2.2);
    fang.rotation.x = Math.PI;
    catHead.add(fang);
  });

  // Cute cartoon whiskers projecting outward past the cheeks
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0x2c1b18 });
  [-1, 1].forEach((side) => {
    [-0.18, 0.03, 0.24].forEach((ang, wi) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 10.6, 6), whiskerMat);
      w.position.set(side * 19.6, 9.0 - wi * 1.5, 3.2);
      w.rotation.z = Math.PI / 2 + side * ang;
      catHead.add(w);
    });
  });

  // Chunky cream paws resting cleanly on the grass OUTSIDE the wider road
  [-16.2, 16.2].forEach((px) => {
    const paw = new THREE.Mesh(new THREE.SphereGeometry(4.8, 14, 10), creamMat);
    paw.scale.set(1.0, 0.52, 1.35);
    paw.position.set(px, 1.7, 7.2);
    paw.castShadow = true;
    catHead.add(paw);
  });

  // Gently swaying tabby cat tail sticking up behind the exit arch!
  const exitYaw = Math.atan2(exitSample.tangent.x, exitSample.tangent.z);
  const animatedTail = new THREE.Group();
  animatedTail.position.set(
    exitSample.point.x + exitSample.right.x * 13.8,
    exitSample.point.y + 9.2,
    exitSample.point.z + exitSample.right.z * 13.8
  );
  animatedTail.rotation.y = exitYaw;
  const tailSeg1 = new THREE.Mesh(new THREE.CapsuleGeometry(2.2, 12.5, 8, 12), furMat);
  tailSeg1.position.set(0, 6.5, 0);
  tailSeg1.rotation.z = -0.18;
  tailSeg1.castShadow = true;
  animatedTail.add(tailSeg1);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(2.4, 12, 10), creamMat);
  tailTip.position.set(1.5, 13.5, 0);
  animatedTail.add(tailTip);
  catGroup.add(animatedTail);

  // Ensure no piece of the giant cat ever disappears during tight camera turns
  catGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.frustumCulled = false;
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 6. GIANT SISAL-ROPE SCRATCHING-POST SPIRAL TOWER
  // ─────────────────────────────────────────────────────────────────────────
  const towerGroup = new THREE.Group();
  towerGroup.position.set(SPIRAL_CENTER_X, 0, SPIRAL_CENTER_Z);
  groundGroup.add(towerGroup);

  const sisalMat = new THREE.MeshStandardMaterial({
    map: textures.sisal,
    bumpMap: textures.sisalBump,
    bumpScale: 0.25,
    roughness: 0.92,
    metalness: 0.02,
  });
  const sisalPillar = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 11.8, 34, 32), sisalMat);
  sisalPillar.position.y = 17;
  sisalPillar.castShadow = true;
  sisalPillar.receiveShadow = true;
  towerGroup.add(sisalPillar);

  // Compact wooden circular base snugly hugging the sisal post (stays well inside r=13.0 road inner edge!)
  const towerBase = new THREE.Mesh(
    new THREE.CylinderGeometry(12.15, 12.6, 1.0, 32),
    new THREE.MeshStandardMaterial({ color: 0x8f6034, roughness: 0.86 })
  );
  towerBase.position.y = 0.5;
  towerBase.receiveShadow = true;
  towerGroup.add(towerBase);

  // Top cap platform crowning the scratching post
  const towerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(13.2, 13.0, 1.8, 32),
    new THREE.MeshStandardMaterial({ color: 0xc9935b, roughness: 0.78 })
  );
  towerCap.position.y = 34.4;
  towerCap.castShadow = true;
  towerGroup.add(towerCap);

  // NOTE: Loose horizontal support beams that previously intersected the spiral road deck were removed!

  // Twin checkered flags at the top jump launch lip!
  const launchEdgeSample = samples.find((s) => s.point.y > 26 && s.point.x > 40 && s.point.x < 43.5);
  if (launchEdgeSample) {
    const lpL = launchEdgeSample.point.clone().addScaledVector(launchEdgeSample.right, -10.8);
    const lpR = launchEdgeSample.point.clone().addScaledVector(launchEdgeSample.right, 10.8);
    addCheckeredFlag(groundGroup, lpL.x, lpL.y, lpL.z, 1.15);
    addCheckeredFlag(groundGroup, lpR.x, lpR.y, lpR.z, 1.15);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 7. WOODEN TRESTLE SUPPORT SCAFFOLDING UNDER LANDING RAMP
  // ─────────────────────────────────────────────────────────────────────────
  const scaffoldMat = new THREE.MeshStandardMaterial({ color: 0x8d5e34, roughness: 0.86 });
  samples.forEach((s, idx) => {
    if (s.isRamp && idx % 16 === 0 && s.point.y > 2.2) {
      const legSpread = Math.min(s.roadHalfWidth * 0.78, 10.6);
      [-legSpread, legSpread].forEach((side) => {
        const px = s.point.x + s.right.x * side;
        const pz = s.point.z + s.right.z * side;
        const legH = s.point.y + 0.2;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, legH, 1.15), scaffoldMat);
        leg.position.set(px, legH * 0.5 - 0.4, pz);
        leg.castShadow = !isSoftwareGl;
        groundGroup.add(leg);
      });
      // Horizontal crossbeam matching exact deck width
      const beam = new THREE.Mesh(new THREE.BoxGeometry(legSpread * 2 + 1.4, 0.9, 0.95), scaffoldMat);
      beam.position.set(s.point.x, s.point.y - 1.15, s.point.z);
      beam.rotation.y = Math.atan2(s.right.x, s.right.z) + Math.PI * 0.5;
      groundGroup.add(beam);
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 8. GROUNDED ARCHITECTURAL CONCRETE GRANDSTANDS WITH SEATING & CANOPY ROOF
  // ─────────────────────────────────────────────────────────────────────────
  const buildGrandstand = createGrandstandBuilder(groundGroup, textures, isSoftwareGl);

  const grandstandSpots: GrandstandSpot[] = [
    { x: -44, z: 71.5, rotY: 0, length: 22 },
    { x: 22, z: 71.5, rotY: 0, length: 24 },
    { x: -32, z: 112, rotY: Math.PI, length: 22 },
    { x: 10, z: 112, rotY: Math.PI, length: 24 },
    { x: -130, z: 34, rotY: Math.PI * 0.5, length: 24 },
  ];
  grandstandSpots.forEach((gs) => buildGrandstand(gs.x, gs.z, gs.rotY, gs.length));

  // Small cat scratching post with dangling yarn ball
  const smallPost = new THREE.Group();
  smallPost.position.set(-72, 0, 48);
  groundGroup.add(smallPost);
  const spBase = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.8, 16), woodMat);
  spBase.position.y = 0.4;
  smallPost.add(spBase);
  const spPole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.95, 9.5, 16), sisalMat);
  spPole.position.y = 5.2;
  spPole.castShadow = true;
  smallPost.add(spPole);
  const spTop = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.7, 3.2), woodMat);
  spTop.position.set(1.2, 10.1, 0);
  smallPost.add(spTop);

  const animatedYarn = new THREE.Group();
  animatedYarn.position.set(3.2, 9.8, 0);
  const stringMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 6), creamMat);
  stringMesh.position.y = -2.1;
  animatedYarn.add(stringMesh);
  const yarnBall = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.88 })
  );
  yarnBall.position.y = -4.2;
  yarnBall.castShadow = true;
  animatedYarn.add(yarnBall);
  smallPost.add(animatedYarn);

  // ─────────────────────────────────────────────────────────────────────────
  // 9. DENSE REALISTIC GLB FOREST (6 SPECIES, HEAVY NEW GREEN TREES) + SCENERY PROPS
  // ─────────────────────────────────────────────────────────────────────────
  // Prominent Trophy + 3-Step Winner's Podium facing the open central meadow (yaw = Math.PI)
  // so the Champion Victory Camera views the trophy cleanly away from the Start/Finish arch!
  const trophyPosition = { x: -10, z: 70.5, yaw: Math.PI };
  // A taça gigante tem pedestal próprio, no vão entre o pódio e a arquibancada oeste
  const trophyStand = { x: -26.1, z: 68 };
  const isOnTrophyStand = (px: number, pz: number, radius: number): boolean =>
    (px - trophyStand.x) ** 2 + (pz - trophyStand.z) ** 2 < (5.4 + radius) ** 2;
  // Gramado por onde passa a câmera da cena final, do pódio até o close da taça: fica livre
  const victoryLawn = [
    { x: trophyPosition.x, z: trophyPosition.z - 22, radius: 17.5 },
    { x: trophyStand.x + 8, z: trophyStand.z - 22, radius: 18 },
  ];
  const treeSpots: TreeSpot[] = [];
  const standCenters: Array<[number, number]> = [
    [-44, 71.5], [22, 71.5], [-32, 112], [10, 112], [-130, 34],
  ];
  // Former outer cottage & church clearings — now open natural meadows populated with randomized GLB props & 3D tires!
  const outerMeadowZones: Array<[number, number]> = [
    [-148, 126], [-114, 152], [-174, -30], [-166, -68], [-110, -144],
    [22, -148], [54, -142], [140, -114], [194, -12], [198, 86], [122, 152],
  ];
  const landmarkClearances: Array<[number, number, number]> = [
    [trophyPosition.x, trophyPosition.z, 21.0],        // Giant Trophy + Podium plaza
    ...victoryLawn.map((l): [number, number, number] => [l.x, l.z, l.radius]),
    [trophyStand.x, trophyStand.z, 13.0],              // Pedestal da taça
    [SPIRAL_CENTER_X, SPIRAL_CENTER_Z, 34.5],          // Spiral tower footprint
    [-92, -62, 26.0],                                  // Giant Tabby Cat tunnel body
    [-72, 48, 9.5],                                    // Small scratching post
  ];

  const isSpotClearOfTrackAndObjects = (
    tx: number,
    tz: number,
    extraRoadMargin: number,
    riverMargin: number
  ): boolean => {
    const rc = riverCenterX(tz);
    if (Math.abs(tx - rc) <= riverMargin) return false;
    if (standCenters.some(([sx, sz]) => (tx - sx) * (tx - sx) + (tz - sz) * (tz - sz) < 380)) return false;
    if (
      landmarkClearances.some(([lx, lz, lr]) => (tx - lx) * (tx - lx) + (tz - lz) * (tz - lz) < lr * lr)
    ) {
      return false;
    }
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      const dx = tx - s.point.x;
      const dz = tz - s.point.z;
      const minR = s.roadHalfWidth + extraRoadMargin;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    return true;
  };

  // Curated hero roadside groves + lighter deterministic island-wide forest scatter (~105 lush trees total)
  const candidates: Array<[number, number]> = [
    // Prominent roadside & start-straight groves
    [-64, 66], [-80, 56], [-56, 68], [-28, 36], [28, 42], [36, 60],
    [30, 114], [-58, 116], [-88, 118], [-116, 108], [84, 114], [116, 114],
    [82, 46], [178, 22], [180, 54], [164, -18], [118, -32], [78, -54],
    [48, -82], [12, -92], [-34, -98], [-82, -104], [-132, -72], [-142, -22],
    [-142, 68], [-116, 122], [-66, 130], [-14, 136], [34, 136], [88, 132],
    [160, 112], [188, 48], [178, -30], [126, -84], [74, -118], [-8, -132],
    [-84, -132], [-152, -96], [-160, 18], [22, 24], [-18, -68], [80, 28],
    [34, -56], [76, -12], [78, 82], [34, 108], [-98, -114], [-168, 66],
    [138, 132], [176, -74], [102, -136], [-52, -148], [208, 14], [202, -44],
    [-186, 12], [-178, -56], [156, 142], [-148, 134], [22, 152], [96, 154],
  ];

  // Natural outer forest grid with generous spacing for smooth GPU performance
  for (let gx = -205; gx <= 215; gx += 28) {
    for (let gz = -165; gz <= 172; gz += 28) {
      const h1 = Math.sin(gx * 0.173 + gz * 0.311) * 43758.5453;
      const h2 = Math.sin(gx * 0.419 - gz * 0.227) * 29147.1823;
      const r1 = h1 - Math.floor(h1);
      const r2 = h2 - Math.floor(h2);
      const jx = gx + (r1 - 0.5) * 18;
      const jz = gz + (r2 - 0.5) * 18;
      // Keep organic meadow clearings for randomized GLB scenery props
      if (Math.sin(jx * 0.045) * Math.cos(jz * 0.045) < -0.35) continue;
      candidates.push([jx, jz]);
    }
  }

  const MAX_TREES = 104;
  candidates.forEach(([tx, tz], i) => {
    if (treeSpots.length >= MAX_TREES) return;
    if (!isSpotClearOfTrackAndObjects(tx, tz, 9.8, 11.5)) return;
    if (treeSpots.some((sp) => (tx - sp.x) * (tx - sp.x) + (tz - sp.z) * (tz - sp.z) < 165)) {
      return;
    }
    const distToRiver = Math.abs(tx - riverCenterX(tz));
    const zone: TreeZone = distToRiver < 30 ? 'river' : i % 4 === 0 ? 'village' : 'field';
    const seed = Math.abs(Math.sin((tx * 12.9898 + tz * 78.233 + i) * 0.1));
    treeSpots.push({
      x: tx,
      z: tz,
      zone,
      scale: 0.86 + seed * 0.44,
      yaw: seed * Math.PI * 2,
    });
  });

  // Deterministic RNG for rich, well-spaced randomized GLB scenery props across the whole terrain
  let propRngState = 774129;
  const propRand = (): number => {
    propRngState = (propRngState * 1664525 + 1013904223) >>> 0;
    return propRngState / 4294967296;
  };

  // 1) Randomized 3D GLB Yarn Balls (novelo.glb) along verges, open meadows & former house zones
  const yarnPalette = [0xf43f5e, 0xf59e0b, 0x06b6d4, 0x8b5cf6, 0x10b981, 0xec4899, 0x3b82f6, 0xfb7185];
  const yarnSpots: YarnBallSpot[] = [];
  const MAX_YARN_SPOTS = 28;

  const isYarnSpotClear = (yx: number, yz: number, radius: number): boolean => {
    const rc = riverCenterX(yz);
    if (Math.abs(yx - rc) <= 8.8 + radius) return false;
    if ((yx - trophyPosition.x) ** 2 + (yz - trophyPosition.z) ** 2 < (9.2 + radius) ** 2) return false;
    if (isOnTrophyStand(yx, yz, radius)) return false;
    if ((yx - SPIRAL_CENTER_X) ** 2 + (yz - SPIRAL_CENTER_Z) ** 2 < (33.5 + radius) ** 2) return false;
    if ((yx + 92) ** 2 + (yz + 62) ** 2 < (24.5 + radius) ** 2) return false;
    if (standCenters.some(([sx, sz]) => (yx - sx) ** 2 + (yz - sz) ** 2 < 145)) return false;
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      const dx = yx - s.point.x;
      const dz = yz - s.point.z;
      const minR = s.roadHalfWidth + 2.6 + radius;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    if (yarnSpots.some((sp) => (yx - sp.x) ** 2 + (yz - sp.z) ** 2 < (sp.radius + radius + 5.5) ** 2)) {
      return false;
    }
    return true;
  };

  const heroYarnCandidates: Array<[number, number, number]> = [
    [-16.0, 77.2, 1.85],
    [22.0, 77.2, 1.9],
    [-64.5, 76.5, 2.05],
    [-46.0, 107.2, 1.9],
    [22.0, 107.0, 1.8],
  ];
  heroYarnCandidates.forEach(([yx, yz, yr], idx) => {
    if (!isYarnSpotClear(yx, yz, yr)) return;
    yarnSpots.push({
      x: yx,
      z: yz,
      radius: yr,
      color: yarnPalette[idx % yarnPalette.length],
      yaw: idx * 1.15,
      useGlb: true,
    });
  });

  for (let i = 0; i < 24 && yarnSpots.length < MAX_YARN_SPOTS - 6; i++) {
    const frac = (i + 0.25 + propRand() * 0.5) / 24;
    const s = frac * totalLength;
    const sample = getSampleAtS(s);
    if (sample.isBridge || sample.isTunnel || sample.isSpiral || sample.isJumpGap || sample.isRamp) continue;
    if (sample.point.y > 1.2) continue;
    const side = propRand() > 0.5 ? 1 : -1;
    const radius = 1.55 + propRand() * 0.55;
    const vergeOffset = sample.roadHalfWidth + 4.2 + radius + propRand() * 9.5;
    const yx = sample.point.x + sample.right.x * side * vergeOffset;
    const yz = sample.point.z + sample.right.z * side * vergeOffset;
    if (isYarnSpotClear(yx, yz, radius)) {
      yarnSpots.push({
        x: yx,
        z: yz,
        radius,
        color: yarnPalette[(i + 2) % yarnPalette.length],
        yaw: propRand() * Math.PI * 2,
        useGlb: true,
      });
    }
  }

  // Scatter extra GLB yarn balls into the open outer meadow zones where cottages used to stand
  for (let i = 0; i < outerMeadowZones.length && yarnSpots.length < MAX_YARN_SPOTS; i++) {
    const [mx, mz] = outerMeadowZones[i];
    const yx = mx + (propRand() - 0.5) * 24;
    const yz = mz + (propRand() - 0.5) * 24;
    const radius = 1.7 + propRand() * 0.55;
    if (isYarnSpotClear(yx, yz, radius)) {
      yarnSpots.push({
        x: yx,
        z: yz,
        radius,
        color: yarnPalette[i % yarnPalette.length],
        yaw: propRand() * Math.PI * 2,
        useGlb: true,
      });
    }
  }

  // 2) Randomized 3D GLB Fish (fish.glb) evenly spread across verges, riverbanks & outer meadows
  const fishSpots: SceneryPropSpot[] = [];
  const MAX_FISH_SPOTS = 34;

  const isFishSpotClear = (fx: number, fz: number, fishRadius = 2.0): boolean => {
    const rc = riverCenterX(fz);
    if (Math.abs(fx - rc) <= 9.2 + fishRadius) return false;
    if ((fx - trophyPosition.x) ** 2 + (fz - trophyPosition.z) ** 2 < (13.0 + fishRadius) ** 2) return false;
    if (isOnTrophyStand(fx, fz, fishRadius)) return false;
    if ((fx - SPIRAL_CENTER_X) ** 2 + (fz - SPIRAL_CENTER_Z) ** 2 < (33.5 + fishRadius) ** 2) return false;
    if ((fx + 92) ** 2 + (fz + 62) ** 2 < (24.5 + fishRadius) ** 2) return false;
    if (standCenters.some(([sx, sz]) => (fx - sx) * (fx - sx) + (fz - sz) * (fz - sz) < 140)) return false;
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      const dx = fx - s.point.x;
      const dz = fz - s.point.z;
      const minR = s.roadHalfWidth + 2.8 + fishRadius;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    if (yarnSpots.some((sp) => (fx - sp.x) ** 2 + (fz - sp.z) ** 2 < (sp.radius + fishRadius + 1.5) ** 2)) {
      return false;
    }
    if (fishSpots.some((sp) => (fx - sp.x) ** 2 + (fz - sp.z) ** 2 < 260)) {
      return false;
    }
    return true;
  };

  const staticHeroFish: Array<[number, number, number]> = [
    [-9.0, 77.5, 0.98],
    [10.0, 77.5, 0.95],
    [-33.0, 107.2, 0.96],
    [35.2, 78.2, 1.06],
    [76.8, 78.0, 1.05],
  ];
  staticHeroFish.forEach(([fx, fz, fScale], idx) => {
    if (!isFishSpotClear(fx, fz, 1.9)) return;
    fishSpots.push({
      x: fx,
      z: fz,
      scale: fScale,
      yaw: (idx * 1.45 + 0.35) % (Math.PI * 2),
      pitch: 0,
      roll: 0,
      leaping: false,
    });
  });

  for (let i = 0; i < 24 && fishSpots.length < MAX_FISH_SPOTS - 8; i++) {
    const frac = (i + 0.25 + propRand() * 0.5) / 24;
    const s = frac * totalLength;
    const sample = getSampleAtS(s);
    if (sample.isBridge || sample.isTunnel || sample.isSpiral || sample.isJumpGap || sample.isRamp) continue;
    if (sample.point.y > 1.2) continue;
    const side = i % 2 === 0 ? 1 : -1;
    const vergeOffset = sample.roadHalfWidth + 5.2 + propRand() * 14.0;
    const fx = sample.point.x + sample.right.x * side * vergeOffset;
    const fz = sample.point.z + sample.right.z * side * vergeOffset;
    if (!isFishSpotClear(fx, fz, 1.9)) continue;
    fishSpots.push({
      x: fx,
      z: fz,
      scale: 0.85 + propRand() * 0.35,
      yaw: propRand() * Math.PI * 2,
      pitch: 0,
      roll: 0,
      leaping: false,
    });
  }

  for (let i = 0; i < 32 && fishSpots.length < MAX_FISH_SPOTS; i++) {
    const fx = -190 + propRand() * 380;
    const fz = -150 + propRand() * 300;
    if (!isFishSpotClear(fx, fz, 2.0)) continue;
    fishSpots.push({
      x: fx,
      z: fz,
      scale: 0.85 + propRand() * 0.38,
      yaw: propRand() * Math.PI * 2,
      pitch: 0,
      roll: 0,
      leaping: false,
    });
  }

  // 3) Randomized Catnip Jar 3D models (catnip_jar.glb) scattered around track verges & outer meadows
  const catnipSpots: CatnipJarSpot[] = [];
  const MAX_CATNIP_SPOTS = 28;
  const isCatnipClear = (cx: number, cz: number, minRad = 2.4): boolean => {
    const rc = riverCenterX(cz);
    if (Math.abs(cx - rc) <= 9.6 + minRad) return false;
    if ((cx - trophyPosition.x) ** 2 + (cz - trophyPosition.z) ** 2 < (13.8 + minRad) ** 2) return false;
    if (isOnTrophyStand(cx, cz, minRad)) return false;
    if ((cx - SPIRAL_CENTER_X) ** 2 + (cz - SPIRAL_CENTER_Z) ** 2 < (34.0 + minRad) ** 2) return false;
    if ((cx + 92) ** 2 + (cz + 62) ** 2 < (25.0 + minRad) ** 2) return false;
    if (standCenters.some(([sx, sz]) => (cx - sx) ** 2 + (cz - sz) ** 2 < 145)) return false;
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      const dx = cx - s.point.x;
      const dz = cz - s.point.z;
      const minR = s.roadHalfWidth + 3.2 + minRad;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    if (yarnSpots.some((sp) => (cx - sp.x) ** 2 + (cz - sp.z) ** 2 < (sp.radius + minRad + 1.5) ** 2)) {
      return false;
    }
    if (fishSpots.some((sp) => (cx - sp.x) ** 2 + (cz - sp.z) ** 2 < 26)) return false;
    if (catnipSpots.some((sp) => (cx - sp.x) ** 2 + (cz - sp.z) ** 2 < 310)) return false;
    return true;
  };

  const heroCatnip: Array<[number, number, number]> = [
    [-25.5, 77.6, 1.05],
    [15.5, 77.8, 0.95],
    [-58.0, 108.5, 1.1],
    [8.0, 107.8, 1.0],
  ];
  heroCatnip.forEach(([cx, cz, cScale], idx) => {
    if (!isCatnipClear(cx, cz, 2.2)) return;
    catnipSpots.push({ x: cx, z: cz, scale: cScale, yaw: idx * 1.3 });
  });

  for (let i = 0; i < 26 && catnipSpots.length < MAX_CATNIP_SPOTS - 7; i++) {
    const frac = (i + propRand()) / 26;
    const s = frac * totalLength;
    const sample = getSampleAtS(s);
    if (sample.isBridge || sample.isTunnel || sample.isSpiral || sample.isJumpGap || sample.isRamp) continue;
    if (sample.point.y > 1.2) continue;
    const side = propRand() > 0.5 ? 1 : -1;
    const offset = sample.roadHalfWidth + 5.0 + propRand() * 15.0;
    const cx = sample.point.x + sample.right.x * side * offset;
    const cz = sample.point.z + sample.right.z * side * offset;
    if (!isCatnipClear(cx, cz, 2.4)) continue;
    catnipSpots.push({
      x: cx,
      z: cz,
      scale: 0.85 + propRand() * 0.45,
      yaw: propRand() * Math.PI * 2,
    });
  }

  for (let i = 0; i < outerMeadowZones.length && catnipSpots.length < MAX_CATNIP_SPOTS; i++) {
    const [mx, mz] = outerMeadowZones[i];
    const cx = mx + (propRand() - 0.5) * 28;
    const cz = mz + (propRand() - 0.5) * 28;
    if (!isCatnipClear(cx, cz, 2.4)) continue;
    catnipSpots.push({
      x: cx,
      z: cz,
      scale: 0.9 + propRand() * 0.48,
      yaw: propRand() * Math.PI * 2,
    });
  }

  // Modern Paired Racing Dual-LED Trackside Light Poles lining BOTH sides of the ENTIRE track
  // (explicitly excludes the scratching post spiral, tunnel, jump gap & ramps; LEDs light up in Night & Snow!)
  const nightLampGroup = new THREE.Group();
  nightLampGroup.name = 'track_night_lamps';
  const lampBaseMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.82, metalness: 0.12 });
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.74 });
  const lampTrimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.8 });
  const lampBulbOffMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.2, metalness: 0.35 });
  const lampBulbOnMat = new THREE.MeshBasicMaterial({ color: 0xfefbe8 });
  const lampConeMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
    transparent: true,
    opacity: 0.07,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lampPoolMat = new THREE.MeshBasicMaterial({
    color: 0xffe8a8,
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const lampGlowGroup = new THREE.Group();
  lampGlowGroup.name = 'track_night_lamp_glows';
  lampGlowGroup.visible = false;
  nightLampGroup.add(lampGlowGroup);

  interface LampPlacement {
    x: number;
    y: number;
    z: number;
    yaw: number; // local -X points inward toward track center, local +Z runs along track
    inX: number;
    inZ: number;
  }

  const lampPlacements: LampPlacement[] = [];
  const lampPairSteps = 32; // balanced crisp racing corridor spacing on BOTH sides all the way around
  for (let i = 0; i < lampPairSteps; i++) {
    const frac = i / lampPairSteps;
    const sample = getSampleAtS(frac * totalLength);
    // Skip scratching post spiral, cat-mouth tunnel, jump gap, and ramps
    if (sample.isTunnel || sample.isSpiral || sample.isJumpGap || sample.isRamp) continue;
    const distFromSpiral = Math.hypot(sample.point.x - SPIRAL_CENTER_X, sample.point.z - SPIRAL_CENTER_Z);
    if (distFromSpiral < 31.0) continue;

    // Place symmetrical pair (left & right shoulders!) outside the barrier/catch fence
    for (const side of [-1, 1] as const) {
      const dist = sample.roadHalfWidth + 1.95;
      const lx = sample.point.x + sample.right.x * side * dist;
      const lz = sample.point.z + sample.right.z * side * dist;
      const ly = sample.point.y;
      const inX = -sample.right.x * side;
      const inZ = -sample.right.z * side;
      const yaw = Math.atan2(inX, inZ) + Math.PI * 0.5;
      // Avoid clipping directly into the spiral tower footprint on either side
      if (Math.hypot(lx - SPIRAL_CENTER_X, lz - SPIRAL_CENTER_Z) < 29.0) continue;
      lampPlacements.push({ x: lx, y: ly, z: lz, yaw, inX, inZ });
    }
  }

  const lampCount = lampPlacements.length;
  if (lampCount > 0) {
    const baseGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.48, 8);
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.2, 8.2, 8);
    const braceGeo = new THREE.BoxGeometry(1.55, 0.11, 0.14);
    const armGeo = new THREE.BoxGeometry(2.75, 0.16, 0.22);
    const headBarGeo = new THREE.BoxGeometry(0.32, 0.16, 1.95);
    const housingGeo = new THREE.BoxGeometry(0.86, 0.18, 0.72);
    const lensGeo = new THREE.PlaneGeometry(0.76, 0.6);
    lensGeo.rotateX(Math.PI / 2);
    const coneGeo = new THREE.ConeGeometry(4.0, 7.6, 12, 1, true);
    // Feixe suave: forte junto à lâmpada e some até o chão
    const conePos = coneGeo.getAttribute('position');
    const coneFade = new Float32Array(conePos.count * 3);
    for (let v = 0; v < conePos.count; v++) {
      coneFade.fill(Math.pow(THREE.MathUtils.clamp(conePos.getY(v) / 7.6 + 0.5, 0, 1), 1.6), v * 3, v * 3 + 3);
    }
    coneGeo.setAttribute('color', new THREE.BufferAttribute(coneFade, 3));
    const poolGeo = new THREE.CircleGeometry(6.8, 16);
    poolGeo.rotateX(-Math.PI / 2);

    const makeLampInst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, target: THREE.Group) => {
      const inst = new THREE.InstancedMesh(geo, mat, n);
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = false;
      target.add(inst);
      return inst;
    };

    const instBase = makeLampInst(baseGeo, lampBaseMat, lampCount, nightLampGroup);
    const instPole = makeLampInst(poleGeo, lampPoleMat, lampCount, nightLampGroup);
    const instBrace = makeLampInst(braceGeo, lampTrimMat, lampCount, nightLampGroup);
    const instArm = makeLampInst(armGeo, lampPoleMat, lampCount, nightLampGroup);
    const instHeadBar = makeLampInst(headBarGeo, lampTrimMat, lampCount, nightLampGroup);
    const instHousing = makeLampInst(housingGeo, lampPoleMat, lampCount * 2, nightLampGroup);
    const instLensOff = makeLampInst(lensGeo, lampBulbOffMat, lampCount * 2, nightLampGroup);

    // Night & Snow glow layers (only visible when nightLampGroup.visible === true)
    const instLensOn = makeLampInst(lensGeo, lampBulbOnMat, lampCount * 2, lampGlowGroup);
    const instCones = makeLampInst(coneGeo, lampConeMat, lampCount, lampGlowGroup);
    const instPools = makeLampInst(poolGeo, lampPoolMat, lampCount, lampGlowGroup);

    const rootM = new THREE.Matrix4();
    const localM = new THREE.Matrix4();
    const outM = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3(1, 1, 1);

    const setPart = (
      inst: THREE.InstancedMesh,
      idx: number,
      px: number,
      py: number,
      pz: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => {
      e.set(rx, ry, rz);
      q.setFromEuler(e);
      p.set(px, py, pz);
      localM.compose(p, q, s);
      outM.multiplyMatrices(rootM, localM);
      inst.setMatrixAt(idx, outM);
    };

    for (let i = 0; i < lampCount; i++) {
      const lp = lampPlacements[i];
      e.set(0, lp.yaw, 0);
      q.setFromEuler(e);
      p.set(lp.x, lp.y, lp.z);
      rootM.compose(p, q, s);

      setPart(instBase, i, 0, 0.24, 0);
      setPart(instPole, i, 0, 4.55, 0);
      setPart(instBrace, i, -0.62, 7.62, 0, 0, 0, 0.62);
      setPart(instArm, i, -1.25, 8.58, 0, 0, 0, -0.06);
      setPart(instHeadBar, i, -2.55, 8.46, 0);

      // Dual side-by-side modern racing LED luminaire heads
      [-0.56, 0.56].forEach((hz, sideIdx) => {
        const hi = i * 2 + sideIdx;
        setPart(instHousing, hi, -2.55, 8.34, hz, 0, 0, -0.1);
        setPart(instLensOff, hi, -2.55, 8.235, hz, 0, 0, -0.1);
        setPart(instLensOn, hi, -2.55, 8.225, hz, 0, 0, -0.1);
      });

      // Soft downward LED cone + wide warm-white pool over the road lane
      setPart(instCones, i, -2.95, 4.45, 0, 0, 0, 0.1);
      e.set(0, 0, 0);
      q.setFromEuler(e);
      p.set(lp.x + lp.inX * 4.4, lp.y + 0.08, lp.z + lp.inZ * 4.4);
      outM.compose(p, q, s);
      instPools.setMatrixAt(i, outM);
    }

    instBase.instanceMatrix.needsUpdate = true;
    instPole.instanceMatrix.needsUpdate = true;
    instBrace.instanceMatrix.needsUpdate = true;
    instArm.instanceMatrix.needsUpdate = true;
    instHeadBar.instanceMatrix.needsUpdate = true;
    instHousing.instanceMatrix.needsUpdate = true;
    instLensOff.instanceMatrix.needsUpdate = true;
    instLensOn.instanceMatrix.needsUpdate = true;
    instCones.instanceMatrix.needsUpdate = true;
    instPools.instanceMatrix.needsUpdate = true;
  }
  groundGroup.add(nightLampGroup);

  // Visual-only Racing Cat Tires (racing_cat_tires.glb) scattered randomly across curves,
  // open verges, AND all former house/church meadows around the entire terrain!
  const tireSpots: TireStackSpot[] = [];
  const MAX_TIRE_STACKS = 34;
  const isTireSpotClear = (tx: number, tz: number, minRad = 3.1): boolean => {
    const rc = riverCenterX(tz);
    if (Math.abs(tx - rc) <= 8.5 + minRad) return false;
    if ((tx - trophyPosition.x) ** 2 + (tz - trophyPosition.z) ** 2 < (13.2 + minRad) ** 2) return false;
    if (isOnTrophyStand(tx, tz, minRad)) return false;
    if ((tx - SPIRAL_CENTER_X) ** 2 + (tz - SPIRAL_CENTER_Z) ** 2 < (32.5 + minRad) ** 2) return false;
    if ((tx + 92) ** 2 + (tz + 62) ** 2 < (24.0 + minRad) ** 2) return false;
    if (standCenters.some(([sx, sz]) => (tx - sx) * (tx - sx) + (tz - sz) * (tz - sz) < 165)) return false;
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      const dx = tx - s.point.x;
      const dz = tz - s.point.z;
      const minR = s.roadHalfWidth + 5.2;
      if (dx * dx + dz * dz < minR * minR) return false;
    }
    if (yarnSpots.some((sp) => (tx - sp.x) ** 2 + (tz - sp.z) ** 2 < 38)) return false;
    if (catnipSpots.some((sp) => (tx - sp.x) ** 2 + (tz - sp.z) ** 2 < 38)) return false;
    if (tireSpots.some((sp) => (tx - sp.x) ** 2 + (tz - sp.z) ** 2 < 16 * 16)) return false;
    return true;
  };

  // Todos os .glb do cenário têm a frente em +Z: vira o modelo para o ponto mais próximo da pista
  const computeYawTowardTrack = (tx: number, tz: number, maxJitterRad = 0.16): number => {
    let bestDistSq = Infinity;
    let targetX = 0;
    let targetZ = 0;
    for (let si = 0; si < samples.length; si += 2) {
      const sp = samples[si].point;
      const dx = sp.x - tx;
      const dz = sp.z - tz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        targetX = sp.x;
        targetZ = sp.z;
      }
    }
    const baseYaw = Math.atan2(targetX - tx, targetZ - tz);
    return baseYaw + (propRand() - 0.5) * 2 * maxJitterRad;
  };

  // A) Randomized 3D tire stacks placed across all former house/church meadows around the entire valley
  for (let i = 0; i < outerMeadowZones.length && tireSpots.length < 15; i++) {
    const [mx, mz] = outerMeadowZones[i];
    const tx = mx + (propRand() - 0.5) * 18;
    const tz = mz + (propRand() - 0.5) * 18;
    if (isTireSpotClear(tx, tz, 3.1)) {
      tireSpots.push({
        x: tx,
        z: tz,
        scale: 0.92 + propRand() * 0.3,
        yaw: computeYawTowardTrack(tx, tz, 0.16),
      });
    }
  }

  // B) Randomized 3D tire stacks along outer curves & trackside verges (cleanly outside barriers)
  const tireSampleCount = 54;
  for (let i = 0; i < tireSampleCount && tireSpots.length < MAX_TIRE_STACKS - 6; i++) {
    const frac = (i + propRand() * 0.6) / tireSampleCount;
    const s = frac * totalLength;
    const sample = getSampleAtS(s);
    if (sample.isBridge || sample.isTunnel || sample.isSpiral || sample.isJumpGap || sample.isRamp) continue;
    if (sample.point.y > 1.2) continue;

    const prevSample = getSampleAtS((s - 8 + totalLength) % totalLength);
    const nextSample = getSampleAtS((s + 8) % totalLength);
    const turnCrossY =
      prevSample.tangent.z * nextSample.tangent.x - prevSample.tangent.x * nextSample.tangent.z;
    const curvature = Math.abs(turnCrossY);
    const side = curvature >= 0.08 ? (turnCrossY > 0 ? -1 : 1) : propRand() > 0.5 ? 1 : -1;
    const vergeOffset = sample.roadHalfWidth + 5.5 + propRand() * 10.5;
    const tx = sample.point.x + sample.right.x * side * vergeOffset;
    const tz = sample.point.z + sample.right.z * side * vergeOffset;

    if (isTireSpotClear(tx, tz, 3.1)) {
      tireSpots.push({
        x: tx,
        z: tz,
        scale: 0.88 + propRand() * 0.28,
        yaw: computeYawTowardTrack(tx, tz, 0.14),
      });
    }
  }

  // C) Extra random terrain scatter across open grassy fields
  for (let i = 0; i < 40 && tireSpots.length < MAX_TIRE_STACKS; i++) {
    const tx = -185 + propRand() * 370;
    const tz = -150 + propRand() * 300;
    if (isTireSpotClear(tx, tz, 3.1)) {
      tireSpots.push({
        x: tx,
        z: tz,
        scale: 0.9 + propRand() * 0.32,
        yaw: computeYawTowardTrack(tx, tz, 0.16),
      });
    }
  }

  // Acerto final: tira cada .glb de dentro de árvores, arquibancadas, praça da taça e uns dos outros
  // (desloca só quem estiver em conflito, para o ponto livre mais próximo) e vira a frente para a pista
  interface PlacedProp {
    spot: { x: number; z: number; yaw: number };
    radius: number;
    yawJitter: number;
  }
  const placedProps: PlacedProp[] = [
    ...yarnSpots.map((spot) => ({ spot, radius: Math.max(0.75, spot.radius / 1.7) * 2.0, yawJitter: 0.7 })),
    ...fishSpots.map((spot) => ({ spot, radius: spot.scale * 2.45, yawJitter: 0.4 })),
    ...catnipSpots.map((spot) => ({ spot, radius: spot.scale * 2.2, yawJitter: 0.3 })),
    ...tireSpots.map((spot) => ({ spot, radius: spot.scale * 3.05, yawJitter: 0.15 })),
  ];
  const isPropSpotFree = (px: number, pz: number, prop: PlacedProp): boolean => {
    const r = prop.radius;
    if (Math.abs(px - riverCenterX(pz)) < 16 + r) return false; // margem onde o gramado já desce
    if (isOnTrophyStand(px, pz, r)) return false;
    if (victoryLawn.some((l) => Math.hypot(px - l.x, pz - l.z) < l.radius + r)) return false;
    if (Math.abs(px - trophyPosition.x) < 11 + r && Math.abs(pz - trophyPosition.z) < 7.5 + r) return false;
    if (Math.hypot(px - SPIRAL_CENTER_X, pz - SPIRAL_CENTER_Z) < 33.5 + r) return false;
    if (Math.hypot(px + 92, pz + 62) < 24.5 + r) return false;
    if (Math.hypot(px + 72, pz - 48) < 4.5 + r) return false;
    for (const gs of grandstandSpots) {
      const dx = px - gs.x;
      const dz = pz - gs.z;
      const lx = dx * Math.cos(gs.rotY) - dz * Math.sin(gs.rotY);
      const lz = dx * Math.sin(gs.rotY) + dz * Math.cos(gs.rotY);
      if (Math.abs(lx) < gs.length * 0.5 + 1.2 + r && lz > -6.4 - r && lz < 2.4 + r) return false;
    }
    for (const tree of treeSpots) {
      if (Math.hypot(px - tree.x, pz - tree.z) < 4.1 * tree.scale + r + 0.4) return false;
    }
    for (const other of placedProps) {
      if (other !== prop && Math.hypot(px - other.spot.x, pz - other.spot.z) < other.radius + r + 0.5) return false;
    }
    for (let si = 0; si < samples.length; si += 2) {
      const s = samples[si];
      if (Math.hypot(px - s.point.x, pz - s.point.z) < s.roadHalfWidth + 2.6 + r) return false;
    }
    return true;
  };
  for (const prop of placedProps) {
    const { x, z } = prop.spot;
    for (let step = 0; step < 24 * 16 && !isPropSpotFree(prop.spot.x, prop.spot.z, prop); step++) {
      const ring = 1 + Math.floor(step / 16);
      const ang = (step % 16) * (Math.PI / 8);
      prop.spot.x = x + Math.cos(ang) * ring;
      prop.spot.z = z + Math.sin(ang) * ring;
    }
    prop.spot.yaw = computeYawTowardTrack(prop.spot.x, prop.spot.z, prop.yawJitter);
  }
  const sceneryProps: SceneryPropsConfig = {
    trophyPosition,
    trophyStand,
    fishSpots,
    yarnSpots,
    catnipSpots,
    tireSpots,
    grandstandSpots,
  };
  const podiumFocus = {
    x: trophyPosition.x,
    y: 4.5,
    z: trophyPosition.z,
    yaw: trophyPosition.yaw,
  };


  // ─────────────────────────────────────────────────────────────────────────
  // 10. SLOWDOWN HAZARDS (Mud, Oil Slicks, Shallow Water) & BOOST PADS
  // ─────────────────────────────────────────────────────────────────────────
  const { hazards, placeHazard } = createHazardPlacer(groundGroup, path, textures);

  // Placed deliberately in their own clean stretches — zero overlap or crowding near any turbo paw pad!
  placeHazard('oil_turn1', 'oil', 0.132, -2.5, 6.4, 9.5);
  placeHazard('mud_scurve', 'mud', 0.315, 2.2, 5.6, 8.8);
  placeHazard('water_east', 'water', 0.848, 2.2, 8.1, 12.8);
  placeHazard('oil_bridge', 'oil', 0.928, -2.3, 6.2, 9.0);

  // ─────────────────────────────────────────────────────────────────────────
  // 10B. INSTANCED 3D EXTERIOR GRASS TUFTS (Single Draw Call for Lush Depth!)
  // ─────────────────────────────────────────────────────────────────────────
  const createGrassTuftGeo = (): THREE.BufferGeometry => {
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    // 5 fanned, curved tapered blades arranged radially in one cohesive natural tuft
    const bladeCount = 5;
    for (let b = 0; b < bladeCount; b++) {
      const ang = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const tx = -sa;
      const tz = ca;
      const baseOff = 0.08 + (b % 2) * 0.05;
      const bw = 0.14;
      const h = 0.58 + (b % 3) * 0.16;
      const lean = 0.24 + (b % 2) * 0.12;
      const v0 = pos.length / 3;
      // Bottom left & right
      pos.push(ca * baseOff - tx * bw, 0, sa * baseOff - tz * bw);
      pos.push(ca * baseOff + tx * bw, 0, sa * baseOff + tz * bw);
      // Mid left & right (curved gently outward)
      pos.push(ca * (baseOff + lean * 0.45) - tx * (bw * 0.62), h * 0.54, sa * (baseOff + lean * 0.45) - tz * (bw * 0.62));
      pos.push(ca * (baseOff + lean * 0.45) + tx * (bw * 0.62), h * 0.54, sa * (baseOff + lean * 0.45) + tz * (bw * 0.62));
      // Tapered tip
      pos.push(ca * (baseOff + lean), h, sa * (baseOff + lean));
      for (let n = 0; n < 5; n++) {
        norm.push(ca * 0.25, 0.94, sa * 0.25);
      }
      idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2, v0 + 2, v0 + 3, v0 + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    g.setIndex(idx);
    return g;
  };

  const tuftMatrices: THREE.Matrix4[] = [];
  const tuftColors: THREE.Color[] = [];
  const tuftDummy = new THREE.Object3D();
  const tuftPalette = [0x3d7d2c, 0x4e9436, 0x62aa3f, 0x2f6823, 0x76b447];
  const tuftCheckVec = new THREE.Vector3();
  let tuftSeed = 1337;
  const tuftRand = () => {
    tuftSeed = (tuftSeed * 1664525 + 1013904223) >>> 0;
    return tuftSeed / 4294967296;
  };

  // Scatter crisp 3D grass tufts lining both verges just outside barriers + natural exterior pockets
  const totalGrassTufts = isSoftwareGl ? 260 : 680;
  const vergeGrassTufts = isSoftwareGl ? 190 : 460;
  for (let i = 0; i < totalGrassTufts; i++) {
    let tx: number;
    let tz: number;
    if (i < vergeGrassTufts) {
      // Hug along track exterior verges so the player sees rich 3D tufts whipping past!
      const s = (i / vergeGrassTufts) * totalLength;
      const sample = getSampleAtS(s);
      if (sample.isBridge || sample.isSpiral || sample.isRamp || sample.isTunnel || sample.point.y > 1.2) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const distOut = sample.roadHalfWidth + 1.8 + tuftRand() * 14.5;
      tx = sample.point.x + sample.right.x * side * distOut;
      tz = sample.point.z + sample.right.z * side * distOut;
    } else {
      tx = (tuftRand() - 0.5) * 340;
      tz = (tuftRand() - 0.5) * 320;
    }
    // Keep strictly off the river channel and off any low road surface
    if (Math.abs(tx - riverCenterX(tz)) < 11.2) continue;
    tuftCheckVec.set(tx, 0.3, tz);
    const proj = projectToTrack(tuftCheckVec);
    if (proj.sample.point.y < 3.0 && Math.abs(proj.lateral) < proj.sample.roadHalfWidth + 1.45) continue;

    tuftDummy.position.set(tx, -0.04, tz);
    tuftDummy.rotation.set(0, tuftRand() * Math.PI * 2, (tuftRand() - 0.5) * 0.12);
    const scXZ = 0.85 + tuftRand() * 1.15;
    const scY = 0.72 + tuftRand() * 1.05;
    tuftDummy.scale.set(scXZ, scY, scXZ);
    tuftDummy.updateMatrix();
    tuftMatrices.push(tuftDummy.matrix.clone());
    tuftColors.push(new THREE.Color(tuftPalette[Math.floor(tuftRand() * tuftPalette.length)]));
  }

  if (tuftMatrices.length > 0) {
    const tuftGeo = createGrassTuftGeo();
    const tuftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftMatrices.length);
    tuftMesh.receiveShadow = true;
    for (let i = 0; i < tuftMatrices.length; i++) {
      tuftMesh.setMatrixAt(i, tuftMatrices[i]);
      tuftMesh.setColorAt(i, tuftColors[i]);
    }
    tuftMesh.instanceMatrix.needsUpdate = true;
    if (tuftMesh.instanceColor) tuftMesh.instanceColor.needsUpdate = true;
    tuftMesh.computeBoundingSphere();
    groundGroup.add(tuftMesh);
  }

  // 3D Sculpted Cat Paw Turbo Boost Pads (ramp launch lip + straights!)
  const pawBoostSystem = createPawBoostPadSystem();
  const { boostPads, placeBoostPad } = createBoostPadPlacer(groundGroup, path, pawBoostSystem);

  // Sequential 3D Neon Pink Cat Paw turbo pads — every pad stands completely alone on clear track!
  placeBoostPad('boost_main_1', 0.055, -2.6, 5.6, 10.0, 15);
  placeBoostPad('boost_main_2', 0.092, 2.4, 5.6, 10.0, 16);
  // Chained speed paws cleanly AFTER Turn 1 oil slick, entering the Giant Cat mouth!
  placeBoostPad('boost_cat_1', 0.178, 0, 5.8, 10.5, 16);
  placeBoostPad('boost_cat_2', 0.222, 0, 5.8, 10.5, 17);
  // Boost paw entering the spiral tower (well clear of S-curve mud)
  placeBoostPad('boost_spiral_in', 0.395, 0, 5.8, 10.5, 17);
  // Launch Super-Paw strictly AFTER exiting the spiral, right at the checkered-flag launch lip!
  const launchSample = samples.find(
    (s) => !s.isSpiral && s.point.y > 26 && s.point.x > 33 && s.point.x < 40.5
  );
  if (launchSample) {
    placeBoostPad('boost_launch', launchSample.s / totalLength, 0, 13.5, 11.5, 22, true);
  }
  // Turbo paw chain on the wooden trestle landing ramp + clean east straight & bridge sprint!
  const rampBoost = samples.find((s) => s.isRamp && s.point.y < 16 && s.point.y > 9);
  if (rampBoost) {
    placeBoostPad('boost_ramp_1', rampBoost.s / totalLength, 0, 7.0, 12.0, 18);
  }
  placeBoostPad('boost_east_chain', 0.892, -1.8, 5.8, 10.5, 16);
  placeBoostPad('boost_bridge_sprint', 0.962, 0, 5.8, 10.5, 17);

  // Old floating turbo crystals removed — only the sculpted 3D Cat Paw boost pads on the ground grant turbo + nitro!
  const nitroPickups: NitroPickup[] = [];

  return {
    id: 'vale',
    events: null,
    // Reta de abertura, curva depois do túnel e chegada ao estádio
    itemRows: [0.14, 0.44, 0.84],
    curve,
    totalLength,
    samples,
    sampleCount,
    hazards,
    boostPads,
    nitroPickups,
    minimapPath,
    minimapMeta,
    bounds,
    getSampleAtS,
    projectToTrack,
    groundGroup,
    animatedFlags,
    animatedWaterTex: textures.water,
    animatedBoostTex: textures.boostPad,
    pawBoostSystem,
    animatedTail,
    animatedYarn,
    treeSpots,
    sceneryProps,
    asphaltMaterial,
    nightLampGroup: lampGlowGroup,
    podiumFocus,
    trophyStand,
    canLaunchFrom: (pos) => pos.x >= LAUNCH_TRIGGER_X,
  };
}
