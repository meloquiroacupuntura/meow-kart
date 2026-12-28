import * as THREE from 'three';
import { ROAD_HALF_WIDTH, type TrackSectionInfo } from './trackCore';

/**
 * Traçado da pista do deserto (norte = -Z, leste = +X), percorrido no sentido horário:
 * reta → túnel da Esfinge de Gato → cânion → viaduto → salto da pirâmide → descida → grampo.
 */
const POINTS: ReadonlyArray<readonly [number, number, number]> = [
  // Reta de largada, rumo ao peito da esfinge
  [0, 0.3, 150],
  [0, 0.3, 116],
  [0, 0.3, 70],
  [0, 0.3, 30],
  // Túnel: entra pelo peito e sai pelo flanco traseiro direito
  [0, 0.3, 4],
  [6, 0.3, -20],
  [23, 0.3, -38],
  [48, 0.3, -43],
  [71, 0.35, -33],
  [84, 0.5, -10],
  // Descida para o grampo leste
  [84, 0.7, 22],
  [79, 1.0, 54],
  [84, 1.4, 86],
  [104, 1.9, 108],
  [132, 2.6, 108],
  [150, 3.6, 88],
  // Subida do cânion
  [152, 5.0, 56],
  [144, 7.8, 22],
  [146, 10.8, -12],
  [162, 13.8, -44],
  [166, 16.6, -78],
  [150, 18.8, -108],
  // Viaduto, o ponto mais alto
  [120, 20.3, -124],
  [84, 21.0, -128],
  [48, 21.0, -128],
  [12, 21.0, -128],
  [-14, 20.6, -125],
  // Contorno até a rampa da pirâmide
  [-36, 20.2, -113],
  [-49, 19.8, -91],
  [-56, 19.7, -70],
  [-70, 19.9, -54.5],
  [-83, 20.15, -50],
  [-92, 20.35, -49.5],
  [-100, 20.6, -49.5],
  // Vão do salto e pouso
  [-111, 19.0, -49.5],
  [-123, 15.6, -49.5],
  [-140, 10.8, -48.5],
  [-160, 6.2, -43],
  // Ponte de pedra e cânion oeste
  [-178, 4.4, -28],
  [-186, 3.8, -4],
  [-181, 3.2, 20],
  [-165, 2.6, 42],
  [-147, 2.0, 60],
  [-138, 1.5, 84],
  [-145, 1.0, 110],
  [-154, 0.7, 138],
  // Arco antigo e grampo de volta à reta
  [-142, 0.5, 168],
  [-114, 0.35, 188],
  [-76, 0.3, 196],
  [-36, 0.3, 196],
  [-10, 0.3, 180],
];

export const JUMP_LIP_X = -100.6;
const JUMP_LAND_X = -122.5;

export const PYRAMID = { x: -130, z: -113, base: 104, height: 78 };
export const OASIS = { x: -66, z: 30, radius: 15 };
export const PODIUM = { x: -72, z: 122 };

export const createDesertControlPoints = (): THREE.Vector3[] => POINTS.map((p) => new THREE.Vector3(...p));

const inSphinx = (p: THREE.Vector3) => p.z < 16 && p.z > -56 && p.x > -14 && p.x < 44 && p.y < 2;

export function classifyDesertSection(point: THREE.Vector3): TrackSectionInfo {
  const { x, y, z } = point;
  const isJumpGap = z < -40 && z > -60 && x < JUMP_LIP_X && x > JUMP_LAND_X;
  const isViaduct = z < -112 && x < 118 && x > -34;
  const isStoneBridge = x < -166 && z < 4 && z > -36;
  const isApproach = !isViaduct && y > 19 && x <= -34 && x >= JUMP_LIP_X && z < -40;
  const isLanding = x <= JUMP_LAND_X && x > -166 && z < -36 && z > -60;
  const isTunnel = inSphinx(point);
  const elevated = isViaduct || isStoneBridge || isApproach || isLanding || isJumpGap;

  // O pouso é mais largo, para receber quem chega torto do salto
  const landing = isLanding ? THREE.MathUtils.clamp((y - 6) / 5, 0, 1) : 0;
  const curbs = !elevated && !isTunnel;
  return {
    isBridge: isViaduct || isStoneBridge,
    isTunnel,
    isSpiral: false,
    isRamp: isApproach || isLanding,
    isJumpGap,
    hasLeftCurb: curbs,
    hasRightCurb: curbs,
    roadHalfWidth: THREE.MathUtils.lerp(ROAD_HALF_WIDTH, 14.2, landing),
  };
}

/** Quanto o paredão do cânion acompanha cada trecho (0 = aberto, 1 = parede alta) */
export function canyonWallAt(point: THREE.Vector3): number {
  const { x, z } = point;
  const east = THREE.MathUtils.smoothstep(x, 118, 140) * THREE.MathUtils.smoothstep(78 - z, 0, 26);
  const west =
    THREE.MathUtils.smoothstep(-x, 120, 136) *
    THREE.MathUtils.smoothstep(z, 22, 42) *
    (1 - THREE.MathUtils.smoothstep(z, 128, 156));
  return Math.max(east, west);
}
