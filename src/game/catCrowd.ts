import * as THREE from 'three';

/** Lugar de uma arquibancada na pista. */
interface Stand {
  x: number;
  z: number;
  rotY: number;
  length: number;
}

const CAT_HEIGHT = 1.35;
const MAX_CATS = 10;

/** Separa o modelo "cute_cat_group" em gatinhos individuais, com a origem nos pés. */
export function splitCatGroup(source: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  const pos = geo.getAttribute('position');
  const weld = new Map<string, number>();
  const ids = new Int32Array(pos.count);
  const parent: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let id = weld.get(key);
    if (id === undefined) {
      id = parent.length;
      parent.push(id);
      weld.set(key, id);
    }
    ids[i] = id;
  }
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const a = find(ids[t]);
    parent[find(ids[t + 1])] = a;
    parent[find(ids[t + 2])] = a;
  }

  const parts = new Map<number, { tris: number[]; box: THREE.Box3 }>();
  const v = new THREE.Vector3();
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const root = find(ids[t]);
    let part = parts.get(root);
    if (!part) parts.set(root, (part = { tris: [], box: new THREE.Box3() }));
    part.tris.push(t);
    for (let k = 0; k < 3; k++) part.box.expandByPoint(v.fromBufferAttribute(pos, t + k));
  }
  const sorted = [...parts.values()].sort((a, b) => b.tris.length - a.tris.length);
  if (sorted.length === 0) return [];
  const minTris = sorted[0].tris.length * 0.25;
  const cats = sorted.filter((p) => p.tris.length >= minTris).slice(0, MAX_CATS);
  const centers = cats.map((c) => c.box.getCenter(new THREE.Vector3()));
  const assigned = cats.map((c) => [...c.tris]);
  // Bandeiras, lenços e outros pedaços soltos vão para o gato mais próximo
  for (const part of sorted) {
    if (cats.includes(part)) continue;
    const center = part.box.getCenter(new THREE.Vector3());
    let best = 0;
    for (let i = 1; i < centers.length; i++) {
      if (center.distanceToSquared(centers[i]) < center.distanceToSquared(centers[best])) best = i;
    }
    assigned[best].push(...part.tris);
  }

  return assigned.map((tris, ci) => {
    const out = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) {
      const attr = geo.getAttribute(name);
      const data = new Float32Array(tris.length * 3 * attr.itemSize);
      let o = 0;
      for (const t of tris) {
        for (let k = 0; k < 3; k++) {
          for (let c = 0; c < attr.itemSize; c++) data[o++] = attr.getComponent(t + k, c);
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(data, attr.itemSize));
    }
    const box = cats[ci].box;
    const mid = box.getCenter(new THREE.Vector3());
    const scale = CAT_HEIGHT / Math.max(0.001, box.max.y - box.min.y);
    out.translate(-mid.x, -box.min.y, -mid.z);
    out.scale(scale, scale, scale);
    out.computeBoundingSphere();
    return out;
  });
}

/** Torcida de gatinhos individuais que pulam (esticando e achatando). */
export function buildJumpingCatCrowd(
  stands: Stand[],
  source: THREE.BufferGeometry,
  material: THREE.Material,
  lean: boolean
): { group: THREE.Group; geometries: THREE.BufferGeometry[]; update: (t: number, fx?: number, fz?: number) => void } {
  const group = new THREE.Group();
  group.name = 'grandstand_cat_crowds';
  const cats = splitCatGroup(source);
  if (cats.length === 0) return { group, geometries: [], update: () => {} };

  interface Seat {
    variant: number;
    slot: number;
    stand: Stand;
    position: THREE.Vector3;
    yaw: number;
    scale: number;
    phase: number;
    speed: number;
  }
  const seats: Seat[] = [];
  const used = cats.map(() => 0);
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const up = new THREE.Vector3(0, 1, 0);
  for (const stand of stands) {
    const width = Math.max(8, stand.length - 2.6);
    for (let tier = 0; tier < 3; tier++) {
      const n = Math.max(4, Math.round(width / (lean ? 2.4 : 1.5)));
      for (let col = 0; col < n; col++) {
        const variant = Math.floor(rand() * cats.length);
        const position = new THREE.Vector3(
          -width / 2 + ((col + 0.5) * width) / n + (rand() - 0.5) * 0.3,
          1.36 + tier * 1.12,
          -tier * 2.1 - 0.06 + (rand() - 0.5) * 0.15
        )
          .applyAxisAngle(up, stand.rotY)
          .add(new THREE.Vector3(stand.x, 0, stand.z));
        seats.push({
          variant,
          slot: used[variant]++,
          stand,
          position,
          yaw: stand.rotY + (rand() - 0.5) * 0.5,
          scale: 0.95 + rand() * 0.22,
          phase: rand() * Math.PI * 2,
          speed: 4.2 + rand() * 2.6,
        });
      }
    }
  }

  const meshes = cats.map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, used[i]));
    mesh.count = used[i];
    mesh.name = `crowd_cat_${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  });

  const dummy = new THREE.Object3D();
  const pose = (seat: Seat, time: number) => {
    const wave = Math.sin(time * seat.speed + seat.phase);
    const air = Math.max(0, wave);
    const land = Math.max(0, -wave);
    dummy.position.copy(seat.position);
    dummy.position.y += air * 0.42;
    dummy.rotation.set(0, seat.yaw, Math.sin(time * seat.speed * 0.5 + seat.phase) * 0.07);
    const stretch = 1 + air * 0.09 - land * 0.1;
    const squash = seat.scale / Math.sqrt(stretch);
    dummy.scale.set(squash, seat.scale * stretch, squash);
    dummy.updateMatrix();
    meshes[seat.variant].setMatrixAt(seat.slot, dummy.matrix);
  };
  for (const seat of seats) pose(seat, 0);

  let last = -1;
  const update = (time: number, fx?: number, fz?: number) => {
    if (last >= 0 && time - last < 1 / 30) return;
    last = time;
    for (const seat of seats) {
      if (fx !== undefined && fz !== undefined) {
        const dx = seat.stand.x - fx;
        const dz = seat.stand.z - fz;
        if (dx * dx + dz * dz > 100 * 100) continue;
      }
      pose(seat, time);
    }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  };

  return { group, geometries: cats, update };
}
