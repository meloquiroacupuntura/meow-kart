import * as THREE from 'three';
import type { CatItemKind, RaceMedal, RaceSummary } from './types';

export interface ItemBoxEntity {
  id: string;
  s: number;
  lateral: number;
  position: THREE.Vector3;
  baseY: number;
  respawnTimer: number; // 0 = active
  group: THREE.Group;
  outerShell: THREE.Mesh;
  innerCore: THREE.Group;
  ring: THREE.Mesh;
  phaseOffset: number;
}

export interface YarnProjectile {
  id: number;
  ownerId: string;
  targetId: string | null;
  s: number;
  lateral: number;
  speed: number;
  ttl: number;
  position: THREE.Vector3;
  mesh: THREE.Group;
}

export interface MilkSpillHazard {
  id: number;
  ownerId: string;
  s: number;
  lateral: number;
  ttl: number;
  armTimer: number; // brief grace so dropper never slips on own milk
  position: THREE.Vector3;
  mesh: THREE.Group;
}

export const CAT_ITEM_CYCLE: CatItemKind[] = [
  'yarn_homing',
  'catnip_shield',
  'turbo_fish',
  'milk_spill',
];

export const CAT_ITEM_META: Record<
  Exclude<CatItemKind, 'none'>,
  { name: string; shortDesc: string; color: string; accent: string }
> = {
  yarn_homing: {
    name: 'Bola de Lã',
    shortDesc: 'Persegue o rival à frente',
    color: '#FB7185',
    accent: '#FFE4E6',
  },
  catnip_shield: {
    name: 'Escudo Catnip',
    shortDesc: 'Protege contra 1 impacto',
    color: '#10B981',
    accent: '#D1FAE5',
  },
  turbo_fish: {
    name: 'Peixe-Turbo',
    shortDesc: 'Arrancada + 35% Nitro',
    color: '#F59E0B',
    accent: '#FEF3C7',
  },
  milk_spill: {
    name: 'Poça de Leite',
    shortDesc: 'Armadilha atrás do kart',
    color: '#38BDF8',
    accent: '#E0F2FE',
  },
};

/**
 * Mario Kart 8-style position-weighted item probability table.
 * Leaders tend to get defensive/trap items; trailing racers get comeback speed/offense!
 */
export function rollWeightedCatItem(position: number, totalRacers: number): Exclude<CatItemKind, 'none'> {
  const rank = Math.max(1, Math.min(totalRacers, position));
  const r = Math.random();
  if (rank === 1) {
    // 1st place: Shield (44%), Milk Spill (38%), Turbo Fish (12%), Homing Yarn (6%)
    if (r < 0.44) return 'catnip_shield';
    if (r < 0.82) return 'milk_spill';
    if (r < 0.94) return 'turbo_fish';
    return 'yarn_homing';
  }
  if (rank === 2) {
    // 2nd place: Homing Yarn (36%), Turbo Fish (28%), Shield (22%), Milk (14%)
    if (r < 0.36) return 'yarn_homing';
    if (r < 0.64) return 'turbo_fish';
    if (r < 0.86) return 'catnip_shield';
    return 'milk_spill';
  }
  if (rank === 3) {
    // 3rd place: Homing Yarn (40%), Turbo Fish (42%), Shield (14%), Milk (4%)
    if (r < 0.4) return 'yarn_homing';
    if (r < 0.82) return 'turbo_fish';
    if (r < 0.96) return 'catnip_shield';
    return 'milk_spill';
  }
  // 4th place: Comeback Turbo Fish (52%), Homing Yarn (38%), Shield (10%)
  if (r < 0.52) return 'turbo_fish';
  if (r < 0.9) return 'yarn_homing';
  return 'catnip_shield';
}

export interface TrackItemBoxSystem {
  group: THREE.Group;
  boxes: ItemBoxEntity[];
  update: (dt: number, elapsed: number) => void;
  resetAll: () => void;
  dispose: () => void;
}

/**
 * Composite 4-part Homing Yarn Ball projectile mesh (coral-rose yarn sphere + wool bands + glow halo).
 */
export function createHomingYarnMesh(): THREE.Group {
  const group = new THREE.Group();

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 0.55,
    roughness: 0.72,
    metalness: 0.05,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0xfda4af,
    emissive: 0xfb7185,
    emissiveIntensity: 0.4,
    roughness: 0.65,
    metalness: 0.08,
  });
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xfb7185,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.76, 1), coreMat);
  group.add(core);

  const bandGeo = new THREE.TorusGeometry(0.77, 0.09, 6, 20);
  for (let i = 0; i < 3; i++) {
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.rotation.set(i * 1.05, i * 0.75, i * 0.5);
    group.add(band);
  }

  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.06, 12, 10), auraMat);
  group.add(aura);

  return group;
}

/**
 * Composite organic Milk Spill puddle mesh flush on asphalt with anti-Z-fighting polygonOffset.
 */
export function createMilkSpillMesh(): THREE.Group {
  const group = new THREE.Group();

  const milkMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.22,
    roughness: 0.14,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    roughness: 0.25,
    metalness: 0.02,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mainGeo = new THREE.CircleGeometry(1.95, 20);
  mainGeo.rotateX(-Math.PI / 2);
  const main = new THREE.Mesh(mainGeo, milkMat);
  main.scale.set(1.15, 1, 0.88);
  group.add(main);

  const rimGeo = new THREE.RingGeometry(1.85, 2.18, 20);
  rimGeo.rotateX(-Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.scale.set(1.15, 1, 0.88);
  rim.position.y = -0.004;
  group.add(rim);

  const dropGeo = new THREE.CircleGeometry(0.55, 12);
  dropGeo.rotateX(-Math.PI / 2);
  const drops: Array<[number, number, number]> = [
    [1.75, 0.85, 1.05],
    [-1.65, 1.05, 0.9],
    [1.35, -1.25, 0.8],
    [-1.45, -1.1, 0.95],
  ];
  for (const [dx, dz, sc] of drops) {
    const drop = new THREE.Mesh(dropGeo, milkMat);
    drop.position.set(dx, 0.003, dz);
    drop.scale.setScalar(sc);
    group.add(drop);
  }

  return group;
}

/**
 * Composite Catnip Shield energy dome + dual orbiting emerald rings attached to a kart rig.
 */
export function createCatnipShieldMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CatnipShieldBubble';
  group.visible = false;

  const domeMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 0.55,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xa7f3d0,
    emissive: 0x34d399,
    emissiveIntensity: 0.95,
    roughness: 0.15,
    metalness: 0.65,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.05, 18, 14), domeMat);
  dome.position.y = 1.05;
  dome.scale.set(1.0, 0.84, 1.18);
  dome.renderOrder = 6;
  group.add(dome);

  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.06, 8, 32), ringMat);
  ring1.position.y = 1.02;
  ring1.rotation.x = Math.PI * 0.42;
  ring1.name = 'ring1';
  group.add(ring1);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.96, 0.05, 8, 28), ringMat);
  ring2.position.y = 1.02;
  ring2.rotation.x = -Math.PI * 0.38;
  ring2.rotation.y = Math.PI * 0.25;
  ring2.name = 'ring2';
  group.add(ring2);

  return group;
}

export function disposeObject3DTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.geometry?.dispose();
      if (Array.isArray(m.material)) {
        m.material.forEach((mat) => mat.dispose());
      } else {
        m.material?.dispose();
      }
    }
  });
}

export interface RaceTelemetryStats {
  position: number;
  lapSplits: number[];
  rocketStartHit: boolean;
  airTricks: number;
  slipstreams: number;
  itemHits: number;
  shieldBlocks: number;
  driftTurbos: number;
  hardHits: number;
}

/**
 * Evaluates Mario Kart 8-style 1-3★ Star Rating and up to 4 contextual Race Medals.
 */
export function evaluateRaceSummary(stats: RaceTelemetryStats): RaceSummary {
  const cleanRace = stats.hardHits === 0;
  let bestLapIndex = 0;
  for (let i = 1; i < stats.lapSplits.length; i++) {
    if (stats.lapSplits[i] < stats.lapSplits[bestLapIndex]) {
      bestLapIndex = i;
    }
  }

  // Star rating: 3★ for dominant 1st place, 2★ for 1st/2nd solid run, 1★ otherwise
  let stars: 1 | 2 | 3 = 1;
  const stylePoints =
    (stats.rocketStartHit ? 1 : 0) +
    (stats.airTricks >= 1 ? 1 : 0) +
    (stats.driftTurbos >= 3 ? 1 : 0) +
    (stats.slipstreams >= 1 ? 1 : 0) +
    (stats.itemHits + stats.shieldBlocks >= 1 ? 1 : 0) +
    (cleanRace ? 1 : 0);

  if (stats.position === 1 && stylePoints >= 2) {
    stars = 3;
  } else if (stats.position <= 2) {
    stars = 2;
  }

  const medals: RaceMedal[] = [];

  if (stats.rocketStartHit) {
    medals.push({
      id: 'rocket_start',
      title: 'Largada Relâmpago',
      subtitle: 'Turbo perfeito no 3-2-1',
      tone: 'gold',
    });
  }
  if (stats.airTricks >= 1) {
    medals.push({
      id: 'air_acrobat',
      title: 'Acrobata Aéreo',
      subtitle: `${stats.airTricks} ${stats.airTricks === 1 ? 'manobra 360°' : 'manobras 360°'}`,
      tone: 'cyan',
    });
  }
  if (stats.driftTurbos >= 4) {
    medals.push({
      id: 'drift_king',
      title: 'Rei do Drift',
      subtitle: `${stats.driftTurbos} mini-turbos encadeados`,
      tone: 'gold',
    });
  }
  if (stats.slipstreams >= 1) {
    medals.push({
      id: 'slipstream_master',
      title: 'Mestre do Vácuo',
      subtitle: `${stats.slipstreams} ${stats.slipstreams === 1 ? 'estilingue' : 'estilingues'}`,
      tone: 'cyan',
    });
  }
  if (stats.itemHits + stats.shieldBlocks >= 1) {
    medals.push({
      id: 'item_hunter',
      title: 'Tático de Itens',
      subtitle: `${stats.itemHits + stats.shieldBlocks} jogadas decisivas`,
      tone: 'rose',
    });
  }
  if (cleanRace) {
    medals.push({
      id: 'clean_driver',
      title: 'Piloto Limpo',
      subtitle: 'Zero acidentes pesados',
      tone: 'emerald',
    });
  }

  if (medals.length === 0) {
    medals.push({
      id: 'finisher',
      title: stats.position === 1 ? 'Campeão da Ilha' : 'Pata Firme',
      subtitle: stats.position === 1 ? 'Vitória no circuito Meow Kart' : 'Corrida completa com garra',
      tone: 'gold',
    });
  }

  return {
    stars,
    lapSplits: [...stats.lapSplits],
    bestLapIndex,
    medals: medals.slice(0, 4),
    rocketStartHit: stats.rocketStartHit,
    airTricks: stats.airTricks,
    slipstreams: stats.slipstreams,
    itemHits: stats.itemHits + stats.shieldBlocks,
    driftTurbos: stats.driftTurbos,
    cleanRace,
  };
}
