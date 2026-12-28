import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadGlbQueued, promoteGlbPriority, type GlbPriority } from './glbQueue';
import { optimizeGlbMaterialTextures } from './glbOptimizer';

export interface CalibratedBone {
  bone: THREE.Object3D;
  restQuat: THREE.Quaternion;
  axisYaw: THREE.Vector3;
  axisPitch: THREE.Vector3;
  axisRoll: THREE.Vector3;
  // Optional child bone pinned to its exact rest world transform (keeps kart chassis/wheels 100% rigid!)
  lockedChild?: THREE.Object3D;
  lockedChildRestQuat?: THREE.Quaternion;
  lockedChildRestPos?: THREE.Vector3;
}

export interface CatDriverRig {
  neck: CalibratedBone | null;
  head: CalibratedBone | null;
  earL: CalibratedBone | null;
  earR: CalibratedBone | null;
  armL: CalibratedBone | null;
  forearmL: CalibratedBone | null;
  armR: CalibratedBone | null;
  forearmR: CalibratedBone | null;
  tailBase: CalibratedBone | null;
  tailTip: CalibratedBone | null;
  // Smoothed kinematic state (updated with exponential damping, zero GC)
  headYaw: number;
  headPitch: number;
  headRoll: number;
  steerSmooth: number;
  earSweep: number;
  earBounce: number;
  tailPhase: number;
  tailSway: number;
}

export interface CatDriverAnimInput {
  steerAngle: number; // ~ -0.56 .. +0.56 (+ = left, - = right)
  driftDir: -1 | 0 | 1; // +1 = left drift, -1 = right drift
  forwardVel: number; // m/s (negative = reverse)
  speedNorm: number; // 0 .. ~1.5
  accelerating: boolean;
  braking: boolean;
  boostActive: boolean;
  nitroActive: boolean;
  airborne: boolean;
  vy: number;
  suspVel: number;
  oilSpinning: boolean;
  roughSurface: boolean;
  driftTier: number;
  celebration: number; // 0..1 joyful reaction on turbo, mini-turbo burst, overtake or finish
  animTime: number;
}

export interface DriftVfxRig {
  group: THREE.Group;
  starLeft: THREE.Mesh;
  starRight: THREE.Mesh;
  coreLeft: THREE.Mesh;
  coreRight: THREE.Mesh;
  starMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
  pulseRing: THREE.Mesh;
  pulseMat: THREE.MeshBasicMaterial;
}

export interface KartVisualRig {
  root: THREE.Group; // world position + heading
  bodyPivot: THREE.Group; // suspension bounce, pitch, roll, drift yaw, anime squash/stretch
  frontSteerPivots: THREE.Object3D[]; // steer left/right
  allWheelSpinners: THREE.Object3D[]; // spin forward/backward proportional to speed
  wheelRadii: number[]; // physical radius per wheel for true v / R angular velocity
  wheelBlurDiscs: THREE.Mesh[]; // translucent high-RPM radial motion-blur discs
  customWheelGroup?: THREE.Group; // procedurally mounted spinning wheel assemblies for single-mesh GLBs
  steeringWheel: THREE.Object3D | null;
  driverHead: THREE.Object3D | null;
  catDriverRig: CatDriverRig | null;
  nitroFlames: THREE.Mesh[];
  driftVfx: DriftVfxRig;
  mixer: THREE.AnimationMixer | null;
  contactShadow: THREE.Mesh;
  isCustomModel: boolean;
  isSharedCache?: boolean;
}

export interface KartStyleColors {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  furColor: string;
}

interface CachedGltfAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  baseScaleForUnit: number; // scale factor to normalize max(size.x, size.z) -> 3.0
  rawCenterX: number;
  rawCenterZ: number;
  rawMinY: number;
}

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const gltfUrlCache = new Map<string, Promise<CachedGltfAsset>>();

// Pre-allocated math scratch objects for zero-GC 60 FPS skeletal animation
const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _parentWorldQ = new THREE.Quaternion();
const _parentWorldQInv = new THREE.Quaternion();
const _worldY = new THREE.Vector3(0, 1, 0);
const _worldX = new THREE.Vector3(1, 0, 0);
const _worldZ = new THREE.Vector3(0, 0, 1);

let cachedAnimeStarTex: THREE.CanvasTexture | null = null;
let cachedWheelBlurTex: THREE.CanvasTexture | null = null;

/**
 * Crisp 4-point Anime Starburst Glint texture (razor-sharp cel-shaded racing spark,
 * zero muddy glow blobs!).
 */
function getAnimeStarburstTexture(): THREE.CanvasTexture {
  if (cachedAnimeStarTex) return cachedAnimeStarTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);

  // Subtle tight core bloom
  const coreGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, 26);
  coreGrad.addColorStop(0, 'rgba(255,255,255,1)');
  coreGrad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();

  // Sharp 4-point main anime cross star
  const drawSpike = (len: number, width: number, alpha: number) => {
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.quadraticCurveTo(width * 0.4, -width * 0.4, len, 0);
    ctx.quadraticCurveTo(width * 0.4, width * 0.4, 0, len);
    ctx.quadraticCurveTo(-width * 0.4, width * 0.4, -len, 0);
    ctx.quadraticCurveTo(-width * 0.4, -width * 0.4, 0, -len);
    ctx.closePath();
    ctx.fill();
  };

  drawSpike(60, 11, 0.98);
  ctx.rotate(Math.PI / 4);
  drawSpike(34, 7, 0.78);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedAnimeStarTex = tex;
  return tex;
}

/**
 * Translucent radial motion-blur spoke texture for silky high-RPM wheel spin.
 */
function getWheelBlurTexture(): THREE.CanvasTexture {
  if (cachedWheelBlurTex) return cachedWheelBlurTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);

  // Soft brushed metallic speed streaks
  for (let i = 0; i < 10; i++) {
    const start = (i / 10) * Math.PI * 2;
    const sweep = 0.28;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(241,245,249,0.55)' : 'rgba(148,163,184,0.32)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 38, start, start + sweep);
    ctx.stroke();
  }
  // Crisp outer tire sidewall speed arc
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0.1, 1.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 52, Math.PI + 0.1, Math.PI + 1.35);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedWheelBlurTex = tex;
  return tex;
}

function createDriftVfxRig(): DriftVfxRig {
  const group = new THREE.Group();
  const starTex = getAnimeStarburstTexture();

  const starMat = new THREE.MeshBasicMaterial({
    map: starTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const starGeo = new THREE.PlaneGeometry(0.86, 0.86);
  const coreGeo = new THREE.OctahedronGeometry(0.11, 0);

  const starLeft = new THREE.Mesh(starGeo, starMat);
  starLeft.position.set(-0.98, 0.26, -0.94);
  starLeft.visible = false;
  starLeft.frustumCulled = false;
  group.add(starLeft);

  const starRight = new THREE.Mesh(starGeo, starMat);
  starRight.position.set(0.98, 0.26, -0.94);
  starRight.visible = false;
  starRight.frustumCulled = false;
  group.add(starRight);

  const coreLeft = new THREE.Mesh(coreGeo, coreMat);
  coreLeft.position.set(-0.98, 0.24, -0.94);
  coreLeft.visible = false;
  coreLeft.frustumCulled = false;
  group.add(coreLeft);

  const coreRight = new THREE.Mesh(coreGeo, coreMat);
  coreRight.position.set(0.98, 0.24, -0.94);
  coreRight.visible = false;
  coreRight.frustumCulled = false;
  group.add(coreRight);

  // Razor-thin anime impact shockwave ring on tier-up & mini-turbo release
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.84, 0.96, 36), pulseMat);
  pulseRing.position.set(0, 0.58, -1.12);
  pulseRing.visible = false;
  pulseRing.frustumCulled = false;
  group.add(pulseRing);

  return {
    group,
    starLeft,
    starRight,
    coreLeft,
    coreRight,
    starMat,
    coreMat,
    pulseRing,
    pulseMat,
  };
}

/**
 * Builds a clean dual-layer stylized anime turbo exhaust cone (bright white-hot
 * inner needle nested inside a vivid translucent outer energy shell).
 */
function buildAnimeExhaustFlame(outerMat: THREE.MeshBasicMaterial, coreMat: THREE.MeshBasicMaterial): THREE.Mesh {
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.92, 10, 1, true), outerMat);
  outer.rotation.x = -Math.PI * 0.5;
  outer.visible = false;
  outer.frustumCulled = false;

  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.64, 8), coreMat);
  inner.position.y = -0.1;
  inner.frustumCulled = false;
  outer.add(inner);

  return outer;
}

/**
 * Builds a realistic, high-contrast 3D spinning racing wheel (chunky rubber tire
 * with tread blocks + crisp sidewall speed stripes, 5-spoke metallic alloy rim,
 * center lug nut, and translucent high-RPM radial motion-blur face).
 */
function buildSpinningRacingWheel(
  radius: number,
  width: number,
  sideSign: number,
  accentColor: THREE.ColorRepresentation,
  blurDiscOut: THREE.Mesh[]
): THREE.Group {
  const spinGroup = new THREE.Group();

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1d2027,
    roughness: 0.88,
    metalness: 0.05,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: 0x101218,
    roughness: 0.95,
    metalness: 0.04,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.86,
    envMapIntensity: 1.35,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.28,
    metalness: 0.62,
    envMapIntensity: 1.25,
  });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  // Main racing slick cylinder
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 20), rubberMat);
  tire.rotation.z = Math.PI / 2;
  spinGroup.add(tire);

  // Subtle tread lugs around the tire circumference so forward rolling reads crisply
  const treadCount = 10;
  const treadGeo = new THREE.BoxGeometry(width * 0.94, 0.028, Math.max(0.055, radius * 0.18));
  for (let i = 0; i < treadCount; i++) {
    const ang = (i / treadCount) * Math.PI * 2;
    const rib = new THREE.Mesh(treadGeo, treadMat);
    rib.position.set(0, Math.sin(ang) * radius, Math.cos(ang) * radius);
    rib.rotation.x = -ang;
    spinGroup.add(rib);
  }

  // Metallic alloy rim barrel
  const rimR = radius * 0.64;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, width + 0.02, 16), rimMat);
  rim.rotation.z = Math.PI / 2;
  spinGroup.add(rim);

  // 5-spoke star racing alloy spokes (super sharp visual spin even at moderate speed!)
  const spokeGeo = new THREE.BoxGeometry(width + 0.045, rimR * 0.92, Math.max(0.042, radius * 0.14));
  for (let s = 0; s < 5; s++) {
    const ang = (s / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, spokeMat);
    spoke.position.set(0, Math.sin(ang) * (rimR * 0.44), Math.cos(ang) * (rimR * 0.44));
    spoke.rotation.x = -ang + Math.PI * 0.5;
    spinGroup.add(spoke);
  }

  // Twin high-contrast white motorsport tire sidewall marks on outer face
  const markGeo = new THREE.RingGeometry(radius * 0.72, radius * 0.85, 8, 1, 0, Math.PI * 0.36);
  for (let m = 0; m < 2; m++) {
    const mark = new THREE.Mesh(markGeo, stripeMat);
    mark.position.x = sideSign * (width * 0.5 + 0.008);
    mark.rotation.y = sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    mark.rotation.z = m * Math.PI;
    spinGroup.add(mark);
  }

  // Polished center lug nut
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.17, radius * 0.17, width + 0.075, 10),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  spinGroup.add(hub);

  // Translucent radial motion-blur disc on outer wheel face (fades in smoothly at high speed!)
  const blurMat = new THREE.MeshBasicMaterial({
    map: getWheelBlurTexture(),
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.92, 18), blurMat);
  blurDisc.position.x = sideSign * (width * 0.5 + 0.028);
  blurDisc.rotation.y = sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
  blurDisc.visible = false;
  spinGroup.add(blurDisc);
  blurDiscOut.push(blurDisc);

  return spinGroup;
}

/**
 * Precision flush-mounted 3D spinning alloy wheel rim spinner for single-mesh
 * sculpted GLB karts (Nene, Banguela, Harry, Ozzy). Mounted INSIDE bodyPivot on
 * the exact outer wheel face so it never clips fenders, never detaches on bumps
 * or drifts, never forms a double-X wheel on steering, and uses minimal draw calls.
 */
function buildFlushWheelSpinner(
  rimRadius: number,
  sideSign: number,
  accentColor: THREE.ColorRepresentation,
  blurDiscOut: THREE.Mesh[]
): THREE.Group {
  const spinGroup = new THREE.Group();
  const faceDepth = 0.014;

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.85,
    envMapIntensity: 1.3,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.28,
    metalness: 0.62,
    envMapIntensity: 1.2,
  });
  const darkBackingMat = new THREE.MeshStandardMaterial({
    color: 0x151922,
    roughness: 0.9,
    metalness: 0.1,
  });

  // Inward-extending recessed dark brake-dish barrel so the rim never appears floating from any angle
  const backing = new THREE.Mesh(
    new THREE.CylinderGeometry(rimRadius * 0.94, rimRadius * 0.94, 0.068, 18),
    darkBackingMat
  );
  backing.rotation.z = Math.PI / 2;
  backing.position.x = -sideSign * 0.028;
  spinGroup.add(backing);

  // Outer polished metallic lip ring seated flush against the sculpted tire face
  const lipRing = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius * 0.92, Math.max(0.013, rimRadius * 0.09), 8, 20),
    rimMat
  );
  lipRing.rotation.y = Math.PI / 2;
  lipRing.position.x = sideSign * 0.002;
  spinGroup.add(lipRing);

  // 5-spoke star alloy racing spokes recessed cleanly inside the lip
  const spokeGeo = new THREE.BoxGeometry(faceDepth, rimRadius * 0.82, Math.max(0.024, rimRadius * 0.17));
  for (let s = 0; s < 5; s++) {
    const ang = (s / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, spokeMat);
    spoke.position.set(
      sideSign * 0.002,
      Math.sin(ang) * (rimRadius * 0.43),
      Math.cos(ang) * (rimRadius * 0.43)
    );
    spoke.rotation.x = -ang + Math.PI * 0.5;
    spinGroup.add(spoke);
  }

  // Polished center lug cap
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(rimRadius * 0.24, rimRadius * 0.24, 0.024, 10),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.x = sideSign * 0.003;
  spinGroup.add(hub);

  // Translucent high-RPM radial motion-blur disc tight against the rim face
  const blurMat = new THREE.MeshBasicMaterial({
    map: getWheelBlurTexture(),
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(rimRadius * 1.06, 16), blurMat);
  blurDisc.position.x = sideSign * 0.008;
  blurDisc.rotation.y = sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
  blurDisc.visible = false;
  spinGroup.add(blurDisc);
  blurDiscOut.push(blurDisc);

  return spinGroup;
}

function calibrateBone(bone: THREE.Object3D | null, lockedChild?: THREE.Object3D | null): CalibratedBone | null {
  if (!bone || !bone.parent) return null;
  bone.parent.getWorldQuaternion(_parentWorldQ);
  _parentWorldQInv.copy(_parentWorldQ).invert();
  const entry: CalibratedBone = {
    bone,
    restQuat: bone.quaternion.clone(),
    axisYaw: _worldY.clone().applyQuaternion(_parentWorldQInv).normalize(),
    axisPitch: _worldX.clone().applyQuaternion(_parentWorldQInv).normalize(),
    axisRoll: _worldZ.clone().applyQuaternion(_parentWorldQInv).normalize(),
  };
  if (lockedChild && lockedChild.parent === bone) {
    entry.lockedChild = lockedChild;
    entry.lockedChildRestQuat = lockedChild.quaternion.clone();
    entry.lockedChildRestPos = lockedChild.position.clone();
  }
  return entry;
}

function applyBoneEuler(entry: CalibratedBone | null, yaw: number, pitch: number, roll: number): void {
  if (!entry) return;
  _qYaw.setFromAxisAngle(entry.axisYaw, yaw);
  _qPitch.setFromAxisAngle(entry.axisPitch, pitch);
  _qRoll.setFromAxisAngle(entry.axisRoll, roll);
  entry.bone.quaternion
    .copy(entry.restQuat)
    .premultiply(_qRoll)
    .premultiply(_qPitch)
    .premultiply(_qYaw);

  // If a child bone controls kart chassis/wheels, apply the exact inverse transform so it stays 100% rigid!
  if (entry.lockedChild && entry.lockedChildRestQuat && entry.lockedChildRestPos) {
    _qInv.copy(entry.bone.quaternion).invert();
    entry.lockedChild.quaternion
      .copy(_qInv)
      .multiply(entry.restQuat)
      .multiply(entry.lockedChildRestQuat);
    entry.lockedChild.position
      .copy(entry.lockedChildRestPos)
      .applyQuaternion(entry.restQuat)
      .applyQuaternion(_qInv);
  }
}

/**
 * Expressive Cat Driver skeletal animation: dynamic corner & drift apex lean,
 * wind-swept / jump-perked reactive ears, energetic turbo/overtake celebration,
 * steering wheel arm choreography, and lively tail wag — keeping chassis 100% rigid.
 */
export function updateCatDriverAnimation(rig: CatDriverRig, inp: CatDriverAnimInput, dt: number): void {
  const t = inp.animTime;
  const speed = Math.max(0, Math.min(1.45, inp.speedNorm));
  const isIdle = speed < 0.06 && Math.abs(inp.forwardVel) < 1.2 && !inp.airborne;
  const isReverse = inp.forwardVel < -1.5;
  const steerNorm = THREE.MathUtils.clamp(inp.steerAngle / 0.56, -1, 1);
  const boostForce = inp.nitroActive ? 1.15 : inp.boostActive ? 0.78 : 0;
  const celeb = THREE.MathUtils.clamp(inp.celebration, 0, 1);
  const driftCharge = inp.driftDir !== 0 ? 0.45 + inp.driftTier * 0.22 : 0;

  // Smooth steering & drift blend for arms and upper body
  rig.steerSmooth = THREE.MathUtils.damp(rig.steerSmooth, steerNorm, 15, dt);

  // Joyful rhythmic celebration wave (head bob, happy tilt, ear cheer!)
  const celebBob = celeb * Math.sin(t * 17.5);
  const celebTilt = celeb * Math.sin(t * 9.5);

  // 1. Head & Neck: expressive corner lean into apex, drift focus, turbo tuck & joyful boost celebration
  let targetHeadYaw =
    rig.steerSmooth * 0.46 +
    inp.driftDir * (0.24 + inp.driftTier * 0.04) +
    celebTilt * 0.18;
  if (isIdle) {
    // Curious lively look-around on select screen / start grid
    targetHeadYaw += Math.sin(t * 0.95) * 0.24 + Math.sin(t * 2.1) * 0.06;
  } else if (isReverse) {
    targetHeadYaw = (rig.steerSmooth >= 0 ? 1 : -1) * 0.56;
  } else if (inp.oilSpinning) {
    targetHeadYaw = Math.sin(t * 16) * 0.48;
  }

  let targetHeadPitch =
    (isIdle ? Math.sin(t * 2.5) * 0.048 : 0.04 * speed) -
    boostForce * 0.2 -
    (inp.accelerating && !isIdle ? 0.055 : 0) +
    (inp.braking ? 0.16 : 0) -
    celeb * 0.11 +
    celebBob * 0.12;
  if (inp.airborne) {
    targetHeadPitch += THREE.MathUtils.clamp(-inp.vy * 0.02, -0.18, 0.18);
  }
  const suspKick = THREE.MathUtils.clamp(-inp.suspVel * 0.038, -0.2, 0.22);
  const roadRumble = inp.roughSurface && !isIdle ? Math.sin(t * 32) * 0.045 : 0;
  targetHeadPitch += suspKick + roadRumble;

  // Expressive cornering & drift lean roll (leans eagerly INTO the turn!)
  let targetHeadRoll =
    -(rig.steerSmooth * 0.26 + inp.driftDir * (0.18 + driftCharge * 0.08)) *
      Math.min(1.15, 0.45 + speed * 0.75) +
    celebTilt * 0.14;
  if (isIdle) {
    targetHeadRoll = Math.sin(t * 1.25) * 0.085;
  } else if (inp.oilSpinning) {
    targetHeadRoll = Math.cos(t * 16) * 0.3;
  }

  rig.headYaw = THREE.MathUtils.damp(rig.headYaw, targetHeadYaw, 11.5, dt);
  rig.headPitch = THREE.MathUtils.damp(rig.headPitch, targetHeadPitch, 12.5, dt);
  rig.headRoll = THREE.MathUtils.damp(rig.headRoll, targetHeadRoll, 11.0, dt);

  applyBoneEuler(rig.neck, rig.headYaw * 0.38, rig.headPitch * 0.42, rig.headRoll * 0.42);
  applyBoneEuler(rig.head, rig.headYaw * 0.68, rig.headPitch * 0.65, rig.headRoll * 0.68);

  // 2. Reactive Cat Ears: aero wind-sweep on speed/nitro, excited perk on jumps & turbo celebration!
  const targetEarSweep =
    -speed * 0.24 -
    boostForce * 0.34 +
    (inp.airborne ? 0.32 : 0) +
    celeb * 0.28 +
    (inp.oilSpinning ? 0.24 : 0);
  rig.earSweep = THREE.MathUtils.damp(rig.earSweep, targetEarSweep, 10.5, dt);
  rig.earBounce = THREE.MathUtils.damp(
    rig.earBounce,
    THREE.MathUtils.clamp(-inp.suspVel * 0.068, -0.3, 0.3) + celebBob * 0.16,
    13.5,
    dt
  );

  // Playful independent idle ear twitches + high-speed wind flutter + drift tension wiggle
  const twitchPulseL = isIdle ? Math.pow(Math.max(0, Math.sin(t * 1.45)), 10) * 0.28 : 0;
  const twitchPulseR = isIdle ? Math.pow(Math.max(0, Math.sin(t * 1.45 + 2.3)), 12) * 0.26 : 0;
  const windFlutter = !isIdle
    ? Math.sin(t * (16 + speed * 16 + driftCharge * 8)) * (0.035 + boostForce * 0.065 + driftCharge * 0.03)
    : 0;

  applyBoneEuler(
    rig.earL,
    rig.steerSmooth * 0.12 + twitchPulseL * 0.55,
    rig.earSweep + rig.earBounce + windFlutter - twitchPulseL * 0.65,
    -0.08 * speed - 0.14 * boostForce - rig.headRoll * 0.35 + twitchPulseL + celeb * 0.14
  );
  applyBoneEuler(
    rig.earR,
    rig.steerSmooth * 0.12 - twitchPulseR * 0.55,
    rig.earSweep + rig.earBounce - windFlutter - twitchPulseR * 0.65,
    0.08 * speed + 0.14 * boostForce - rig.headRoll * 0.35 - twitchPulseR - celeb * 0.14
  );

  // 3. Steering Arms & Forearms/Paws: ZERO forward/back pitch or yaw push-pull (keeps steering wheel 100% rigid!),
  // applying ONLY a very subtle lateral steering roll around the forward axis during turns.
  const lateralSteer = THREE.MathUtils.clamp(rig.steerSmooth + inp.driftDir * 0.16, -1, 1);
  const armLateralRoll = -lateralSteer * 0.065;
  const forearmLateralRoll = -lateralSteer * 0.045;

  applyBoneEuler(rig.armL, 0, 0, armLateralRoll);
  applyBoneEuler(rig.armR, 0, 0, armLateralRoll);
  applyBoneEuler(rig.forearmL, 0, 0, forearmLateralRoll);
  applyBoneEuler(rig.forearmR, 0, 0, forearmLateralRoll);

  // 4. Expressive Cat Tail: curious idle sway, dramatic drift whip & rapid excited celebration wag!
  const tailFreq = isIdle ? 2.6 : 4.8 + speed * 5.0 + boostForce * 6.5 + celeb * 9.0;
  rig.tailPhase += dt * tailFreq;
  const targetTailCorner = -(rig.steerSmooth * 0.22 + inp.driftDir * 0.2);
  rig.tailSway = THREE.MathUtils.damp(rig.tailSway, targetTailCorner, 9.0, dt);

  const wagAmp =
    (isIdle ? 0.13 : 0.1 + speed * 0.07 + boostForce * 0.13 + celeb * 0.16) +
    (inp.oilSpinning ? 0.22 : 0);
  const wagBase = Math.sin(rig.tailPhase) * wagAmp;
  const wagTip = Math.sin(rig.tailPhase - 0.85) * wagAmp * 2.0;
  const tailLift =
    (inp.airborne ? -0.2 : 0) - boostForce * 0.15 - celeb * 0.18 + Math.cos(rig.tailPhase * 0.5) * 0.05;

  applyBoneEuler(rig.tailBase, rig.tailSway + wagBase, tailLift * 0.5, wagBase * 0.72);
  applyBoneEuler(rig.tailTip, rig.tailSway * 1.25 + wagTip, tailLift, wagTip * 0.92);
}

/**
 * Builds a rich multi-part procedural cartoon Cat-Racer + Kart composite THREE.Group.
 * Used as the default visual until a custom .glb/.gltf model is uploaded, and for AI rivals.
 */
export function buildProceduralKart(
  colors: KartStyleColors,
  shadowTexture: THREE.CanvasTexture
): KartVisualRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Materials with varied roughness/metalness for crisp specular response
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colors.primaryColor),
    roughness: 0.24,
    metalness: 0.15,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.secondaryColor),
    roughness: 0.42,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.accentColor),
    roughness: 0.3,
    metalness: 0.25,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x262c36,
    roughness: 0.72,
    metalness: 0.35,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    roughness: 0.18,
    metalness: 0.92,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x202328,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.accentColor),
    roughness: 0.28,
    metalness: 0.65,
  });
  const furMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.furColor),
    roughness: 0.82,
    metalness: 0.02,
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: 0xf7a1a8,
    roughness: 0.75,
    metalness: 0.0,
  });

  // Ground contact shadow plane
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 4.1),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.05;
  root.add(contactShadow);

  // Chassis base floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.2, 2.55), chassisMat);
  floor.position.set(0, 0.42, 0.05);
  floor.castShadow = true;
  floor.receiveShadow = true;
  bodyPivot.add(floor);

  // Front rounded bumper
  const bumper = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.38, 6, 12), trimMat);
  bumper.rotation.z = Math.PI / 2;
  bumper.position.set(0, 0.44, 1.48);
  bumper.castShadow = true;
  bodyPivot.add(bumper);

  // Sculpted nose cowl (forward = +Z)
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.42, 1.25), paintMat);
  nose.position.set(0, 0.68, 0.78);
  nose.rotation.x = 0.14;
  nose.castShadow = true;
  nose.receiveShadow = true;
  bodyPivot.add(nose);

  // Racing stripe along nose
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.45, 1.18), trimMat);
  stripe.position.set(0, 0.69, 0.78);
  stripe.rotation.x = 0.14;
  bodyPivot.add(stripe);

  // Side pods
  [-0.86, 0.86].forEach((sx) => {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.38), paintMat);
    pod.position.set(sx, 0.54, 0.05);
    pod.castShadow = true;
    pod.receiveShadow = true;
    bodyPivot.add(pod);

    const podAccent = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.09, 1.1), accentMat);
    podAccent.position.set(sx, 0.58, 0.05);
    bodyPivot.add(podAccent);
  });

  // Seat bucket
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.76, 0.2), chassisMat);
  seatBack.position.set(0, 0.86, -0.58);
  seatBack.rotation.x = -0.22;
  seatBack.castShadow = true;
  bodyPivot.add(seatBack);

  // Rear engine block + spoiler
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.46, 0.68), chassisMat);
  engine.position.set(0, 0.7, -0.95);
  engine.castShadow = true;
  bodyPivot.add(engine);

  const spoilerSupportL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.22), chromeMat);
  spoilerSupportL.position.set(-0.46, 1.06, -1.16);
  bodyPivot.add(spoilerSupportL);
  const spoilerSupportR = spoilerSupportL.clone();
  spoilerSupportR.position.x = 0.46;
  bodyPivot.add(spoilerSupportR);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.09, 0.42), accentMat);
  wing.position.set(0, 1.3, -1.24);
  wing.rotation.x = 0.18;
  wing.castShadow = true;
  bodyPivot.add(wing);

  // Dual chrome exhaust pipes + animated nitro flames
  const nitroFlames: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
  });
  [-0.36, 0.36].forEach((ex) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.62, 10), chromeMat);
    pipe.rotation.x = Math.PI * 0.42;
    pipe.position.set(ex, 0.88, -1.26);
    pipe.castShadow = true;
    bodyPivot.add(pipe);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 8), flameMat);
    flame.rotation.x = -Math.PI * 0.5;
    flame.position.set(ex, 0.96, -1.85);
    flame.visible = false;
    bodyPivot.add(flame);
    nitroFlames.push(flame);
  });

  // Steering column & rotating steering wheel
  const steeringCol = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.48, 8), chromeMat);
  steeringCol.rotation.x = -0.7;
  steeringCol.position.set(0, 0.94, 0.42);
  bodyPivot.add(steeringCol);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 1.09, 0.25);
  steeringWheel.rotation.x = -0.65;
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 18), chassisMat);
  steeringWheel.add(wheelRim);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.04), accentMat);
  steeringWheel.add(spoke);
  bodyPivot.add(steeringWheel);

  // Cute cartoon Cat Driver seated inside the kart
  const driverGroup = new THREE.Group();
  driverGroup.position.set(0, 0.86, -0.18);
  bodyPivot.add(driverGroup);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.28, 6, 12), paintMat);
  torso.position.set(0, 0.2, -0.05);
  torso.castShadow = true;
  driverGroup.add(torso);

  // Driver arms reaching toward steering wheel
  [-0.28, 0.28].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.34, 4, 8), furMat);
    arm.position.set(ax * 0.95, 0.32, 0.22);
    arm.rotation.x = 1.15;
    arm.rotation.z = ax > 0 ? 0.25 : -0.25;
    arm.castShadow = true;
    driverGroup.add(arm);
  });

  // Head pivot (leans into turns!)
  const driverHead = new THREE.Group();
  driverHead.position.set(0, 0.64, -0.04);
  driverGroup.add(driverHead);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 14), furMat);
  headSphere.castShadow = true;
  driverHead.add(headSphere);

  // Helmet / goggles strap
  const helmetBand = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 8, 20), accentMat);
  helmetBand.rotation.x = Math.PI / 2 - 0.18;
  helmetBand.position.set(0, 0.08, 0.04);
  driverHead.add(helmetBand);

  // Cartoon cat ears
  [-0.2, 0.2].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 4), furMat);
    ear.position.set(ex, 0.34, -0.02);
    ear.rotation.z = ex > 0 ? -0.28 : 0.28;
    ear.rotation.y = Math.PI * 0.25;
    ear.castShadow = true;
    driverHead.add(ear);

    const earIn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 4), innerEarMat);
    earIn.position.set(ex * 0.98, 0.32, 0.05);
    earIn.rotation.z = ex > 0 ? -0.28 : 0.28;
    earIn.rotation.y = Math.PI * 0.25;
    driverHead.add(earIn);
  });

  // Visor goggles on the front (+Z)
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.16), new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.12,
    metalness: 0.7,
  }));
  visor.position.set(0, 0.07, 0.26);
  driverHead.add(visor);

  // Tiny scarf flapping behind
  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.44), accentMat);
  scarf.position.set(0, 0.42, -0.34);
  scarf.rotation.x = 0.24;
  driverGroup.add(scarf);

  // 4 Wheels (Front pivot + spin, Rear spin) with high-contrast 5-spoke alloys & motion-blur discs
  const frontSteerPivots: THREE.Object3D[] = [];
  const allWheelSpinners: THREE.Object3D[] = [];
  const wheelRadii: number[] = [];
  const wheelBlurDiscs: THREE.Mesh[] = [];

  // Front wheels (FL, FR — flush on y=0)
  [
    [-0.98, 0.374, 0.96, -1],
    [0.98, 0.374, 0.96, 1],
  ].forEach(([wx, wy, wz, sideSign]) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    const wheel = buildSpinningRacingWheel(0.36, 0.32, sideSign, colors.accentColor, wheelBlurDiscs);
    pivot.add(wheel);
    root.add(pivot);
    frontSteerPivots.push(pivot);
    allWheelSpinners.push(wheel);
    wheelRadii.push(0.36);
  });

  // Rear wheels (RL, RR — wider chunky kart slicks, flush on y=0!)
  [
    [-1.08, 0.454, -0.84, -1],
    [1.08, 0.454, -0.84, 1],
  ].forEach(([wx, wy, wz, sideSign]) => {
    const wheel = buildSpinningRacingWheel(0.44, 0.44, sideSign, colors.accentColor, wheelBlurDiscs);
    wheel.position.set(wx, wy, wz);
    root.add(wheel);
    allWheelSpinners.push(wheel);
    wheelRadii.push(0.44);
  });

  const driftVfx = createDriftVfxRig();
  bodyPivot.add(driftVfx.group);

  // Prevent bounding-sphere culling glitches when karts bounce or pass near camera
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.frustumCulled = false;
    }
  });

  return {
    root,
    bodyPivot,
    frontSteerPivots,
    allWheelSpinners,
    wheelRadii,
    wheelBlurDiscs,
    steeringWheel,
    driverHead,
    catDriverRig: null,
    nitroFlames,
    driftVfx,
    mixer: null,
    contactShadow,
    isCustomModel: false,
  };
}

/**
 * Accurate scene bounding box computation: evaluates SkinnedMesh.computeBoundingBox()
 * (accounting for KHR_mesh_quantization inverseBindMatrices!) once on initial cache load
 * and uses geometry.boundingBox for static meshes.
 */
function computeFastSceneBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  root.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const sm = child as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      sm.skeleton.update();
      sm.computeBoundingBox();
      if (sm.boundingBox) {
        meshBox.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld);
        box.union(meshBox);
        return;
      }
    }
    if (!m.geometry.boundingBox) {
      m.geometry.computeBoundingBox();
    }
    if (m.geometry.boundingBox) {
      meshBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      box.union(meshBox);
    }
  });
  return box;
}

function loadCachedGltfUrl(url: string, priority: GlbPriority = 'high'): Promise<CachedGltfAsset> {
  const existing = gltfUrlCache.get(url);
  if (existing) {
    promoteGlbPriority(url, priority);
    return existing;
  }
  const promise = loadGlbQueued(url, priority)
    .then((gltf) => {
      const scene = gltf.scene;
      // Cap pilot kart textures at crisp 512px once on load for instant GPU upload & lean VRAM
      scene.traverse((child) => {
        const m = child as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          optimizeGlbMaterialTextures(mat, {
            maxTextureSize: 512,
            maxAnisotropy: 4,
            stripSecondaryMaps: false,
          });
        }
      });
      const box = computeFastSceneBounds(scene);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxHoriz = Math.max(size.x, size.z, 0.001);
      return {
        scene,
        animations: gltf.animations || [],
        baseScaleForUnit: 3.0 / maxHoriz,
        rawCenterX: center.x,
        rawCenterZ: center.z,
        rawMinY: box.min.y,
      };
    })
    .catch((err) => {
      gltfUrlCache.delete(url);
      throw err;
    });
  gltfUrlCache.set(url, promise);
  return promise;
}

/**
 * Loads a custom GLB/GLTF model (character + kart combined), normalizes its size and
 * ground pivot using precomputed fast bounds, binds animations, and calibrates either
 * wheel/steering meshes or a rigged Tripo3D cat-driver skeleton for realistic driving animation.
 */
export async function loadCustomKartModel(
  source: string | ArrayBuffer,
  shadowTexture: THREE.CanvasTexture,
  scaleMultiplier = 1,
  yawOffset = 0,
  priority: GlbPriority = 'high'
): Promise<KartVisualRig> {
  let model: THREE.Object3D;
  let animations: THREE.AnimationClip[];
  let isSharedCache = false;
  let baseScale = 1;
  let rawCenterX = 0;
  let rawCenterZ = 0;
  let rawMinY = 0;

  if (typeof source === 'string') {
    const asset = await loadCachedGltfUrl(source, priority);
    model = SkeletonUtils.clone(asset.scene);
    animations = asset.animations;
    isSharedCache = true;
    baseScale = asset.baseScaleForUnit;
    rawCenterX = asset.rawCenterX;
    rawCenterZ = asset.rawCenterZ;
    rawMinY = asset.rawMinY;
  } else {
    const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
      (resolve, reject) => {
        gltfLoader.parse(source, '', resolve, reject);
      }
    );
    model = gltf.scene;
    animations = gltf.animations || [];
    const box = computeFastSceneBounds(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    baseScale = 3.0 / Math.max(size.x, size.z, 0.001);
    rawCenterX = center.x;
    rawCenterZ = center.z;
    rawMinY = box.min.y;
  }

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Instant O(1) normalization using cached bounds (zero 100k-vertex CPU skinning!)
  const s = baseScale * scaleMultiplier;
  model.scale.setScalar(s);
  model.rotation.y = yawOffset;
  const cosY = Math.cos(yawOffset);
  const sinY = Math.sin(yawOffset);
  const rotatedCx = rawCenterX * cosY + rawCenterZ * sinY;
  const rotatedCz = -rawCenterX * sinY + rawCenterZ * cosY;
  model.position.set(-rotatedCx * s, -rawMinY * s, -rotatedCz * s);

  const frontSteerPivots: THREE.Object3D[] = [];
  const allWheelSpinners: THREE.Object3D[] = [];
  let steeringWheel: THREE.Object3D | null = null;
  let driverHead: THREE.Object3D | null = null;

  // Bone lookup map for rigged Tripo3D cat-kart models
  const boneMap = new Map<string, THREE.Object3D>();

  model.traverse((child) => {
    if (child.name) {
      boneMap.set(child.name, child);
    }

    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      // High-poly 100k-tri GLB karts use crisp radial contactShadow planes instead of heavy shadow-map passes
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.0;
        }
      });
    }

    const name = child.name.toLowerCase();
    if (!steeringWheel && (name.includes('steering') || name.includes('volante') || name.includes('wheel_steer'))) {
      steeringWheel = child;
    } else if (!driverHead && (name === 'head' || name.includes('cabeca') || name.includes('driver_head'))) {
      driverHead = child;
    } else if (
      name.includes('wheel_fl') ||
      name.includes('wheel_fr') ||
      name.includes('front_left') ||
      name.includes('front_right') ||
      name.includes('roda_dianteira') ||
      name.includes('frontwheel')
    ) {
      // Create a clean steer pivot wrapper so steering yaw and wheel spin don't gimbal-lock
      if (child.parent) {
        const pivot = new THREE.Group();
        pivot.position.copy(child.position);
        child.position.set(0, 0, 0);
        child.parent.add(pivot);
        pivot.add(child);
        frontSteerPivots.push(pivot);
        allWheelSpinners.push(child);
      } else {
        frontSteerPivots.push(child);
        allWheelSpinners.push(child);
      }
    } else if (
      name.includes('wheel_rl') ||
      name.includes('wheel_rr') ||
      name.includes('rear_left') ||
      name.includes('rear_right') ||
      name.includes('roda_traseira') ||
      name.includes('rearwheel')
    ) {
      allWheelSpinners.push(child);
    }
  });

  bodyPivot.add(model);
  root.updateMatrixWorld(true);

  // GLTFLoader sanitizes node names (stripping '::' from 'tripo::*'), so resolve both raw and sanitized keys
  const getBone = (name: string): THREE.Object3D | null =>
    boneMap.get(name) ?? boneMap.get(THREE.PropertyBinding.sanitizeNodeName(name)) ?? null;
  const hasBone = (name: string): boolean => getBone(name) !== null;

  // Calibrate rigged Tripo3D driver bones in exact kart-space axes (zero chassis/wheel distortion!)
  let catDriverRig: CatDriverRig | null = null;
  const isBanguelaRig = hasBone('tripo::Head_4') && hasBone('tripo::0_Right_Limb_3');
  const isOzzyRig = hasBone('tripo::Head_3') && hasBone('tripo::Spine_0') && !hasBone('tripo::Head_4');
  const neneHead = getBone('tripo::Head_1');
  const neneNeck = getBone('tripo::Head_0');
  const humanoidHead = getBone('Head');
  const humanoidNeck = getBone('NeckTwist01');

  if (isBanguelaRig) {
    // Profile Banguela (pilot_2.glb): head, neck & ears ONLY (lock limb bones so fenders/wheels stay 100% rigid!)
    catDriverRig = {
      neck: calibrateBone(getBone('tripo::Head_0')),
      head: calibrateBone(getBone('tripo::Head_2')),
      earL: calibrateBone(getBone('bone_6')),
      earR: calibrateBone(getBone('bone_7')),
      armL: null,
      forearmL: null,
      armR: null,
      forearmR: null,
      tailBase: null,
      tailTip: null,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      steerSmooth: 0,
      earSweep: 0,
      earBounce: 0,
      tailPhase: Math.random() * Math.PI * 2,
      tailSway: 0,
    };
  } else if (isOzzyRig) {
    // Profile Ozzy (pilot_4.glb): torso/neck, head, and ears ONLY (limb bones skin front wheels, kept 100% rigid!)
    catDriverRig = {
      neck: calibrateBone(getBone('tripo::Spine_0')),
      head: calibrateBone(getBone('tripo::Head_0')),
      earL: calibrateBone(getBone('bone_3')),
      earR: calibrateBone(getBone('bone_4')),
      armL: null,
      forearmL: null,
      armR: null,
      forearmR: null,
      tailBase: null,
      tailTip: null,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      steerSmooth: 0,
      earSweep: 0,
      earBounce: 0,
      tailPhase: Math.random() * Math.PI * 2,
      tailSway: 0,
    };
  } else if (neneHead || neneNeck) {
    // Profile A: Nene Tripo3D cat-kart skeleton (neck, head, ears, arms/paws, tail)
    catDriverRig = {
      neck: calibrateBone(neneNeck),
      head: calibrateBone(neneHead),
      earL: calibrateBone(getBone('tripo::Head_2')),
      earR: calibrateBone(getBone('bone_5')),
      armL: calibrateBone(getBone('bone_10')),
      forearmL: calibrateBone(getBone('bone_11')),
      armR: calibrateBone(getBone('bone_12')),
      forearmR: calibrateBone(getBone('bone_13')),
      tailBase: calibrateBone(getBone('bone_17')),
      tailTip: calibrateBone(getBone('bone_18')),
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      steerSmooth: 0,
      earSweep: 0,
      earBounce: 0,
      tailPhase: Math.random() * Math.PI * 2,
      tailSway: 0,
    };
  } else if (humanoidHead || humanoidNeck) {
    // Profile B: Harry humanoid Tripo3D kart skeleton (neck & head ONLY — clavicle/upperarm bones skin front wheels, kept 100% rigid!)
    catDriverRig = {
      neck: calibrateBone(humanoidNeck),
      head: calibrateBone(humanoidHead),
      earL: null,
      earR: null,
      armL: null,
      forearmL: null,
      armR: null,
      forearmR: null,
      tailBase: null,
      tailTip: null,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      steerSmooth: 0,
      earSweep: 0,
      earBounce: 0,
      tailPhase: Math.random() * Math.PI * 2,
      tailSway: 0,
    };
  }

  // Mount millimeter-calibrated flush 3D spinning alloy rim spinners INSIDE bodyPivot
  // so they stay 100% locked to the sculpted GLB tires during bounce, pitch, roll & drift!
  const wheelRadii: number[] = allWheelSpinners.map(() => 0.4);
  const wheelBlurDiscs: THREE.Mesh[] = [];
  let customWheelGroup: THREE.Group | undefined;

  if (allWheelSpinners.length === 0) {
    customWheelGroup = new THREE.Group();
    bodyPivot.add(customWheelGroup);

    // Recessed outer wheel-face centers & alloy rim radii calibrated inside each pilot's sculpted tire sidewalls
    const wheelSpec = isBanguelaRig
      ? {
          fx: 0.858,
          fy: 0.236,
          fz: 0.916,
          fr: 0.228,
          fRim: 0.146,
          rx: 0.864,
          ry: 0.27,
          rz: -0.617,
          rr: 0.264,
          rRim: 0.168,
          accent: 0x38bdf8,
        }
      : isOzzyRig
        ? {
            fx: 0.86,
            fy: 0.232,
            fz: 0.842,
            fr: 0.216,
            fRim: 0.142,
            rx: 0.876,
            ry: 0.258,
            rz: -0.77,
            rr: 0.256,
            rRim: 0.166,
            accent: 0xc084fc,
          }
        : humanoidHead || humanoidNeck
          ? {
              fx: 0.935,
              fy: 0.236,
              fz: 0.818,
              fr: 0.228,
              fRim: 0.15,
              rx: 0.962,
              ry: 0.267,
              rz: -0.846,
              rr: 0.267,
              rRim: 0.174,
              accent: 0x34d399,
            }
          : {
              fx: 0.902,
              fy: 0.236,
              fz: 0.808,
              fr: 0.224,
              fRim: 0.148,
              rx: 0.934,
              ry: 0.266,
              rz: -0.836,
              rr: 0.259,
              rRim: 0.172,
              accent: 0xfb923c,
            };

    const sm = scaleMultiplier;
    // Front spinning alloy rims (flush on sculpted GLB front wheel faces)
    [-1, 1].forEach((sideSign) => {
      const wheel = buildFlushWheelSpinner(wheelSpec.fRim * sm, sideSign, wheelSpec.accent, wheelBlurDiscs);
      wheel.position.set(sideSign * wheelSpec.fx * sm, wheelSpec.fy * sm, wheelSpec.fz * sm);
      customWheelGroup!.add(wheel);
      allWheelSpinners.push(wheel);
      wheelRadii.push(wheelSpec.fr * sm);
    });

    // Rear spinning alloy rims (flush on sculpted GLB rear wheel faces)
    [-1, 1].forEach((sideSign) => {
      const wheel = buildFlushWheelSpinner(wheelSpec.rRim * sm, sideSign, wheelSpec.accent, wheelBlurDiscs);
      wheel.position.set(sideSign * wheelSpec.rx * sm, wheelSpec.ry * sm, wheelSpec.rz * sm);
      customWheelGroup!.add(wheel);
      allWheelSpinners.push(wheel);
      wheelRadii.push(wheelSpec.rr * sm);
    });
  }

  // Add subtle contact shadow underneath custom model
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 3.8),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.05;
  root.add(contactShadow);

  // Clean dual-layer stylized anime exhaust flames aligned behind rear pipes
  const nitroFlames: THREE.Mesh[] = [];
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  [-0.34, 0.34].forEach((ex) => {
    const flame = buildAnimeExhaustFlame(flameOuterMat, flameCoreMat);
    flame.position.set(ex, 0.56, -1.62);
    bodyPivot.add(flame);
    nitroFlames.push(flame);
  });

  const driftVfx = createDriftVfxRig();
  bodyPivot.add(driftVfx.group);

  let mixer: THREE.AnimationMixer | null = null;
  if (animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    animations.forEach((clip) => {
      mixer!.clipAction(clip).play();
    });
  }

  return {
    root,
    bodyPivot,
    frontSteerPivots,
    allWheelSpinners,
    wheelRadii,
    wheelBlurDiscs,
    customWheelGroup,
    steeringWheel,
    driverHead,
    catDriverRig,
    nitroFlames,
    driftVfx,
    mixer,
    contactShadow,
    isCustomModel: true,
    isSharedCache,
  };
}

/**
 * Safely disposes geometries and materials owned by a KartVisualRig.
 * Shared textures (contactShadow map, anime starburst & wheel blur textures) and cached GLB templates are NOT disposed here.
 */
export function disposeKartRig(rig: KartVisualRig): void {
  if (rig.mixer) {
    rig.mixer.stopAllAction();
  }
  if (rig.isSharedCache) {
    rig.contactShadow.geometry.dispose();
    (rig.contactShadow.material as THREE.Material).dispose();
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    const disposeTree = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        const m = child as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry && !seenGeos.has(m.geometry)) {
          seenGeos.add(m.geometry);
          m.geometry.dispose();
        }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (mat && !seenMats.has(mat)) {
            seenMats.add(mat);
            mat.dispose();
          }
        });
      });
    };
    for (const flame of rig.nitroFlames) {
      disposeTree(flame);
    }
    disposeTree(rig.driftVfx.group);
    if (rig.customWheelGroup) {
      disposeTree(rig.customWheelGroup);
    }
    return;
  }
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  rig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat) => {
      if (mat && !seenMats.has(mat)) {
        seenMats.add(mat);
        mat.dispose();
      }
    });
  });
}

