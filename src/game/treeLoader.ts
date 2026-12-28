import * as THREE from 'three';
import { loadGlbQueued, prefetchGlbPack, WORLD_PACK_URLS } from './glbQueue';
import {
  buildSpatiallyChunkedInstancedMeshes,
  dequantizeGeometryForTransform,
  optimizeGlbMaterialTextures,
} from './glbOptimizer';

export type TreeZone = 'river' | 'village' | 'field' | 'desert';

export interface TreeSpot {
  x: number;
  z: number;
  zone: TreeZone;
  scale: number;
  yaw: number;
}

type TreeSpeciesKey = 'coconut' | 'palm' | 'lowpoly' | 'green1' | 'green2';

interface TreeSpeciesSpec {
  key: TreeSpeciesKey;
  url: string;
  targetHeight: number;
}

const TREE_SPECIES: TreeSpeciesSpec[] = [
  { key: 'coconut', url: '/models/trees/coconut_palm.glb', targetHeight: 15.5 },
  { key: 'palm', url: '/models/trees/palm_trees.glb', targetHeight: 14.5 },
  { key: 'lowpoly', url: '/models/trees/tree_low_poly_lowpoly.glb', targetHeight: 11.5 },
  { key: 'green1', url: '/models/trees/green_tree_1.glb', targetHeight: 14.8 },
  { key: 'green2', url: '/models/trees/green_tree_2.glb', targetHeight: 13.4 },
];

interface NormalizedPrimitive {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

function pickSpeciesForSpot(spot: TreeSpot, idx: number): TreeSpeciesKey {
  const r = idx % 10;
  if (spot.zone === 'desert') return r < 6 ? 'coconut' : 'palm';
  if (spot.zone === 'river') {
    if (r < 3) return 'green1';
    if (r < 5) return 'green2';
    if (r < 8) return 'coconut';
    return 'palm';
  }
  if (spot.zone === 'village') {
    if (r < 4) return 'green2';
    if (r < 8) return 'green1';
    return 'lowpoly';
  }
  const cycle: TreeSpeciesKey[] = [
    'green1',
    'green2',
    'green1',
    'green2',
    'green1',
    'lowpoly',
    'green2',
    'coconut',
    'green1',
    'lowpoly',
  ];
  return cycle[idx % cycle.length];
}

function tuneTreeMaterial(
  rawMat: THREE.Material,
  maxAnisotropy: number
): THREE.Material {
  const mat = rawMat.clone();
  if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
    optimizeGlbMaterialTextures(mat, {
      maxTextureSize: 384,
      maxAnisotropy: Math.min(4, maxAnisotropy),
      stripSecondaryMaps: true,
    });

    const nameLower = (mat.name || '').toLowerCase();
    const isFoliage =
      mat.transparent ||
      mat.alphaTest > 0 ||
      nameLower.includes('leaf') ||
      nameLower.includes('leaves') ||
      nameLower.includes('frond') ||
      nameLower.includes('foliage') ||
      nameLower.includes('palm') ||
      nameLower.includes('branch');

    if (isFoliage) {
      // Crisp leaf cutout shadows & double-sided palm fronds with zero z-sorting flicker
      if (mat.transparent || mat.alphaTest > 0) {
        mat.alphaTest = Math.max(mat.alphaTest, 0.42);
        mat.transparent = false;
        mat.depthWrite = true;
      }
      mat.side = THREE.DoubleSide;
      mat.roughness = Math.max(mat.roughness, 0.72);
    } else {
      mat.roughness = Math.max(mat.roughness, 0.8);
    }
    mat.needsUpdate = true;
  }
  return mat;
}

async function loadNormalizedPrimitives(
  spec: TreeSpeciesSpec,
  maxAnisotropy: number
): Promise<NormalizedPrimitive[]> {
  const gltf = await loadGlbQueued(spec.url, 'low');
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const rawHeight = Math.max(0.01, size.y);
  const normScale = spec.targetHeight / rawHeight;

  // Build transform that shifts base strictly to Y=0, centers X/Z, and scales to targetHeight
  const normalizeMat = new THREE.Matrix4().compose(
    new THREE.Vector3(-center.x * normScale, -box.min.y * normScale, -center.z * normScale),
    new THREE.Quaternion(),
    new THREE.Vector3(normScale, normScale, normScale)
  );

  const primitives: NormalizedPrimitive[] = [];
  const bakedMat = new THREE.Matrix4();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!obj.geometry) return;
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
      material: tuneTreeMaterial(rawMat, maxAnisotropy),
    });
  });

  return primitives;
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

export interface LoadedTreeForest {
  group: THREE.Group;
  readyPromise: Promise<void>;
  dispose: () => void;
}

/**
 * Loads all user-supplied GLB tree models from the unified world pack, normalizes their pivots
 * flush to Y=0, and renders every tree spot across the map via InstancedMesh with
 * full original textures, foliage cutouts, and real shadows.
 */
export async function loadAndPlaceGlbTrees(
  spots: TreeSpot[],
  renderer: THREE.WebGLRenderer,
  _isSoftwareGl: boolean,
  contactShadowTex?: THREE.Texture,
  onTreeMounted?: (mounted: number, total: number) => void
): Promise<LoadedTreeForest> {
  const group = new THREE.Group();
  group.name = 'glb_tree_forest';

  const buckets: Record<TreeSpeciesKey, TreeSpot[]> = {
    coconut: [],
    palm: [],
    lowpoly: [],
    green1: [],
    green2: [],
  };
  spots.forEach((spot, i) => {
    buckets[pickSpeciesForSpot(spot, i)].push(spot);
  });

  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  let disposed = false;

  // Spatially chunked soft contact shadow discs beneath every tree (frustum-culled!)
  if (contactShadowTex && spots.length > 0) {
    const shadowGeo = new THREE.PlaneGeometry(8.2, 8.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    ownedGeometries.push(shadowGeo);
    ownedMaterials.push(shadowMat);

    const shadowChunks = buildSpatiallyChunkedInstancedMeshes(
      shadowGeo,
      shadowMat,
      spots,
      'tree_contact_shadows',
      (sp, d) => {
        d.position.set(sp.x, 0, sp.z);
        d.rotation.set(0, 0, 0);
        d.scale.setScalar(sp.scale);
      },
      { castShadow: false, receiveShadow: false }
    );
    for (const ch of shadowChunks) group.add(ch);
  }

  // Share the single unified 'world' WebP+Meshopt pack (0 extra network requests!)
  // then parse & mount each tree species progressively with clean rAF frame breathers
  const populateTreesSequentially = async (): Promise<void> => {
    await prefetchGlbPack('world', WORLD_PACK_URLS, 'high');
    let mountedTrees = 0;
    const totalTrees = TREE_SPECIES.length;
    for (const spec of TREE_SPECIES) {
      if (disposed) return;
      const assigned = buckets[spec.key];
      if (assigned.length === 0) {
        mountedTrees += 1;
        onTreeMounted?.(mountedTrees, totalTrees);
        continue;
      }
      try {
        const primitives = await loadNormalizedPrimitives(spec, maxAnisotropy);
        if (disposed) {
          for (const prim of primitives) {
            prim.geometry.dispose();
            disposeMaterialAndTextures(prim.material);
          }
          return;
        }
        for (let pIdx = 0; pIdx < primitives.length; pIdx++) {
          const prim = primitives[pIdx];
          ownedGeometries.push(prim.geometry);
          ownedMaterials.push(prim.material);

          const chunks = buildSpatiallyChunkedInstancedMeshes(
            prim.geometry,
            prim.material,
            assigned,
            `tree_inst_${spec.key}_${pIdx}`,
            (sp, d) => {
              // Raízes um pouco dentro do gramado (y = -0.05), que desce perto do rio
              d.position.set(sp.x, sp.zone === 'river' ? -0.35 : -0.12, sp.z);
              d.rotation.set(0, sp.yaw, 0);
              d.scale.setScalar(sp.scale);
            },
            { castShadow: false, receiveShadow: true }
          );
          for (const ch of chunks) group.add(ch);
        }
      } catch (err) {
        console.warn(`[treeLoader] Failed to load GLB tree ${spec.key}:`, err);
      }
      mountedTrees += 1;
      onTreeMounted?.(mountedTrees, totalTrees);
    }
  };

  const readyPromise = populateTreesSequentially();

  return {
    group,
    readyPromise,
    dispose: () => {
      disposed = true;
      group.clear();
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) disposeMaterialAndTextures(m);
    },
  };
}
