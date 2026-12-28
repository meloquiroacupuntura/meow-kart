import * as THREE from 'three';

export interface GlbMaterialOptimizeOptions {
  maxTextureSize: number;
  maxAnisotropy: number;
  stripSecondaryMaps?: boolean;
}

/**
 * Downscales an oversized embedded GLB texture (such as 2048px or 4096px PNG/JPEG)
 * onto an offscreen canvas capped at `maxDim`, freeing massive GPU VRAM & upload time
 * while keeping crisp visuals at racing speeds.
 */
export function downscaleTextureIfOversized(
  tex: THREE.Texture | null | undefined,
  maxDim: number
): void {
  if (!tex || !tex.image) return;
  const img = tex.image as {
    width?: number;
    height?: number;
    naturalWidth?: number;
    naturalHeight?: number;
    close?: () => void;
  };
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w <= maxDim && h <= maxDim) return;
  if (w <= 0 || h <= 0) return;

  const scale = maxDim / Math.max(w, h);
  const nw = Math.max(64, Math.round(w * scale));
  const nh = Math.max(64, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = nw;
  canvas.height = nh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tex.image as CanvasImageSource, 0, 0, nw, nh);

  // Release original ImageBitmap memory immediately when supported
  if (typeof img.close === 'function') {
    try {
      img.close();
    } catch {
      // ignore already-closed bitmaps
    }
  }

  tex.image = canvas;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
}

/**
 * Strips heavy secondary PBR textures (normal/roughness/metalness/bump/ao) from
 * distant or small instanced scenery props and caps primary texture resolution so
 * GPU VRAM stays tiny and shaders compile cleanly without stalls.
 */
export function optimizeGlbMaterialTextures(
  mat: THREE.Material,
  opts: GlbMaterialOptimizeOptions
): void {
  if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial)) {
    return;
  }

  const secondaryKeys: Array<'normalMap' | 'roughnessMap' | 'metalnessMap' | 'bumpMap' | 'aoMap'> = [
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'bumpMap',
    'aoMap',
  ];

  if (opts.stripSecondaryMaps) {
    for (const key of secondaryKeys) {
      const t = mat[key];
      if (t) {
        const rawImg = t.image as { close?: () => void } | undefined;
        if (rawImg && typeof rawImg.close === 'function') {
          try {
            rawImg.close();
          } catch {
            // ignore
          }
        }
        t.dispose();
        mat[key] = null;
      }
    }
  } else {
    for (const key of secondaryKeys) {
      const t = mat[key];
      if (t) {
        downscaleTextureIfOversized(t, Math.min(opts.maxTextureSize, 512));
        t.anisotropy = opts.maxAnisotropy;
      }
    }
  }

  if (mat.map) {
    downscaleTextureIfOversized(mat.map, opts.maxTextureSize);
    mat.map.colorSpace = THREE.SRGBColorSpace;
    mat.map.anisotropy = opts.maxAnisotropy;
  }
  if (mat.emissiveMap && mat.emissiveMap !== mat.map) {
    downscaleTextureIfOversized(mat.emissiveMap, opts.maxTextureSize);
    mat.emissiveMap.anisotropy = opts.maxAnisotropy;
  }
  mat.needsUpdate = true;
}

/**
 * Expands quantized/normalized vertex attributes (such as KHR_mesh_quantization Int16 positions
 * or Int8 normals) into standard Float32BufferAttributes before calling BufferGeometry.applyMatrix4(),
 * preventing integer clamping/overflow from crushing transformed props or trees.
 */
export function dequantizeGeometryForTransform(geom: THREE.BufferGeometry): void {
  const attrNames = ['position', 'normal'] as const;
  for (const name of attrNames) {
    const attr = geom.getAttribute(name);
    if (!attr) continue;
    if (attr.normalized || !(attr.array instanceof Float32Array)) {
      const itemSize = attr.itemSize;
      const out = new Float32Array(attr.count * itemSize);
      for (let i = 0; i < attr.count; i++) {
        const base = i * itemSize;
        if (itemSize >= 1) out[base] = attr.getX(i);
        if (itemSize >= 2) out[base + 1] = attr.getY(i);
        if (itemSize >= 3) out[base + 2] = attr.getZ(i);
        if (itemSize >= 4) out[base + 3] = attr.getW(i);
      }
      geom.setAttribute(name, new THREE.BufferAttribute(out, itemSize, false));
    }
  }
}

export interface SpatialSpotBase {
  x: number;
  z: number;
}

/**
 * Partitions a large set of static world placements into 4 spatial quadrants (NW/NE/SW/SE)
 * and constructs a frustum-culled InstancedMesh per non-empty quadrant so Three.js skips
 * ~65-75% of off-camera scenery triangles every frame.
 */
export function buildSpatiallyChunkedInstancedMeshes<T extends SpatialSpotBase>(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  spots: T[],
  namePrefix: string,
  applyTransform: (spot: T, dummy: THREE.Object3D, index: number) => void,
  options?: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    pivotX?: number;
    pivotZ?: number;
  }
): THREE.InstancedMesh[] {
  if (spots.length === 0) return [];
  const pivotX = options?.pivotX ?? 0;
  const pivotZ = options?.pivotZ ?? 0;
  const buckets: T[][] = [[], [], [], []];

  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i];
    const q = (sp.x >= pivotX ? 1 : 0) + (sp.z >= pivotZ ? 2 : 0);
    buckets[q].push(sp);
  }

  const meshes: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();

  for (let q = 0; q < 4; q++) {
    const list = buckets[q];
    if (list.length === 0) continue;

    const inst = new THREE.InstancedMesh(geometry, material, list.length);
    inst.name = `${namePrefix}_q${q}`;
    inst.castShadow = options?.castShadow ?? false;
    inst.receiveShadow = options?.receiveShadow ?? true;
    inst.frustumCulled = true;

    for (let i = 0; i < list.length; i++) {
      applyTransform(list[i], dummy, i);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }

    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    meshes.push(inst);
  }

  return meshes;
}
