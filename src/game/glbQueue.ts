import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type GlbPriority = 'critical' | 'high' | 'normal' | 'low';
export type GlbPackGroup = 'pilots' | 'world' | 'trees' | 'props' | 'pilots_rest';

// Browser Cache Storage ('meow-kart-glb-v5') + parsed rig pools handle caching without bloating JS heap
THREE.Cache.enabled = false;

const GLB_CACHE_NAME = 'meow-kart-glb-v5';

export const PILOTS_PACK_URLS: string[] = [
  '/models/pilot_1.glb',
  '/models/pilot_2.glb',
  '/models/pilot_3.glb',
  '/models/pilot_4.glb',
];

export const WORLD_PACK_URLS: string[] = [
  '/models/props/trofeu.glb',
  '/models/props/cute_cat_group.glb',
  '/models/props/fish.glb',
  '/models/props/racing_cat_tires.glb',
  '/models/props/novelo.glb',
  '/models/props/catnip_jar.glb',
  '/models/trees/coconut_palm.glb',
  '/models/trees/palm_trees.glb',
  '/models/trees/tree_low_poly_lowpoly.glb',
  '/models/trees/green_tree_1.glb',
  '/models/trees/green_tree_2.glb',
];

const PRIORITY_RANK: Record<GlbPriority, number> = {
  critical: 0,
  high: 1,
  normal: 2,
  low: 3,
};

// Warm Meshopt WebAssembly decoder immediately on module load while network downloads fly in parallel
const meshoptReadyPromise: Promise<void> = Promise.resolve(
  (MeshoptDecoder as unknown as { ready?: Promise<void> }).ready
).catch(() => {});

const sharedGltfLoader = new GLTFLoader();
sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);

const inflightBuffers = new Map<string, Promise<ArrayBuffer>>();
const unpackedMemoryBuffers = new Map<string, ArrayBuffer>();
const inflightPacks = new Map<GlbPackGroup, Promise<boolean>>();
const packProgressMap = new Map<GlbPackGroup, number>();
const packProgressListeners = new Set<(fraction: number) => void>();

interface QueueEntry {
  url: string;
  priority: GlbPriority;
  onProgress?: (fraction: number) => void;
  resolve: (buf: ArrayBuffer) => void;
  reject: (err: unknown) => void;
}

const pendingQueue: QueueEntry[] = [];
const queuedByUrl = new Map<string, QueueEntry>();
let activeCount = 0;
const MAX_CONCURRENT_DOWNLOADS = 2; // Strictly 2 parallel streams (pilots + world packs -> zero rate-limit risk!)
let drainTimer: number | null = null;
let rateLimitUntil = 0;
let racingThrottleActive = false;
let cacheApiPromise: Promise<Cache | null> | null = null;

function openGlbCache(): Promise<Cache | null> {
  if (cacheApiPromise) return cacheApiPromise;
  if (typeof window === 'undefined' || !('caches' in window)) {
    cacheApiPromise = Promise.resolve(null);
    return cacheApiPromise;
  }
  cacheApiPromise = window.caches
    .open(GLB_CACHE_NAME)
    .then((cache) => {
      // Purge older larger GLB caches so browser disk stays lean
      void window.caches.delete('meow-kart-glb-v2').catch(() => {});
      void window.caches.delete('meow-kart-glb-v3').catch(() => {});
      void window.caches.delete('meow-kart-glb-v4').catch(() => {});
      return cache;
    })
    .catch(() => null);
  return cacheApiPromise;
}

async function readFromBrowserCache(url: string): Promise<ArrayBuffer | null> {
  const mem = unpackedMemoryBuffers.get(url);
  if (mem) {
    unpackedMemoryBuffers.delete(url);
    return mem;
  }
  const cache = await openGlbCache();
  if (!cache) return null;
  try {
    const match = await cache.match(url);
    if (!match || !match.ok) return null;
    const buf = await match.arrayBuffer();
    return buf.byteLength > 128 ? buf : null;
  } catch {
    return null;
  }
}

async function writeToBrowserCache(url: string, buf: ArrayBuffer): Promise<void> {
  const cache = await openGlbCache();
  if (!cache) return;
  try {
    const copy = buf.slice(0);
    await cache.put(
      url,
      new Response(copy, {
        status: 200,
        headers: {
          'Content-Type': 'model/gltf-binary',
          'Cache-Control': 'public, max-age=604800, immutable',
        },
      })
    );
  } catch {
    // Storage quota or private browsing mode — continue gracefully without throwing
  }
}

async function hasAllUrlsInBrowserCache(urls: string[]): Promise<boolean> {
  if (urls.length === 0) return true;
  const cache = await openGlbCache();
  if (!cache) return false;
  try {
    for (const url of urls) {
      if (unpackedMemoryBuffers.has(url)) continue;
      const match = await cache.match(url);
      if (!match || !match.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      // Com a aba em segundo plano o navegador pausa o rAF: o timer garante que o load não pare
      const timer = window.setTimeout(resolve, 60);
      window.requestAnimationFrame(() => {
        window.clearTimeout(timer);
        resolve();
      });
    } else {
      window.setTimeout(resolve, 16);
    }
  });
}

async function waitForParseSlot(priority: GlbPriority): Promise<void> {
  await meshoptReadyPromise;
  if (priority === 'critical') return;
  await yieldFrame();
  if (racingThrottleActive && PRIORITY_RANK[priority] >= PRIORITY_RANK.normal) {
    await yieldFrame();
  }
}

/**
 * Gently paces GLB parsing while the player is actively racing so frames stay smooth
 * without ever blocking world scenery & trees from finishing their load.
 */
export function setGlbQueueRacingMode(isRacing: boolean): void {
  if (racingThrottleActive === isRacing) return;
  racingThrottleActive = isRacing;
  if (!isRacing && pendingQueue.length > 0) {
    scheduleDrain(40);
  }
}

function pickNextEligibleIndex(): number {
  let bestIdx = -1;
  for (let i = 0; i < pendingQueue.length; i++) {
    const entry = pendingQueue[i];
    if (bestIdx === -1 || PRIORITY_RANK[entry.priority] < PRIORITY_RANK[pendingQueue[bestIdx].priority]) {
      bestIdx = i;
    }
  }
  return bestIdx;
}

function scheduleDrain(delayMs: number): void {
  if (pendingQueue.length === 0 || activeCount >= MAX_CONCURRENT_DOWNLOADS) return;
  if (pickNextEligibleIndex() === -1) return;
  const cooldownRemaining = Math.max(0, rateLimitUntil - Date.now());
  const effectiveDelay = Math.max(delayMs, cooldownRemaining);
  if (drainTimer !== null) {
    window.clearTimeout(drainTimer);
    drainTimer = null;
  }
  if (effectiveDelay <= 0) {
    drainQueue();
  } else {
    drainTimer = window.setTimeout(() => {
      drainTimer = null;
      drainQueue();
    }, effectiveDelay);
  }
}

async function readResponseWithProgress(
  res: Response,
  onProgress?: (fraction: number) => void
): Promise<ArrayBuffer> {
  if (!onProgress || !res.body || typeof res.body.getReader !== 'function') {
    const buf = await res.arrayBuffer();
    onProgress?.(1);
    return buf;
  }

  const rawHeader = Number(res.headers.get('x-pack-raw-length'));
  const contentLenHeader = Number(res.headers.get('content-length'));
  const expectedTotal =
    Number.isFinite(rawHeader) && rawHeader > 0
      ? rawHeader
      : Number.isFinite(contentLenHeader) && contentLenHeader > 0
        ? contentLenHeader
        : 0;

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      received += value.byteLength;
      if (expectedTotal > 0) {
        onProgress(Math.min(0.98, received / expectedTotal));
      }
    }
  }

  const out = new Uint8Array(received);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  onProgress(1);
  return out.buffer;
}

async function fetchBinaryWithBackoff(
  url: string,
  expectGlb: boolean,
  onProgress?: (fraction: number) => void
): Promise<ArrayBuffer> {
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const cooldownRemaining = rateLimitUntil - Date.now();
    if (cooldownRemaining > 0) {
      await sleep(cooldownRemaining);
    }

    try {
      const res = await fetch(url, { cache: 'force-cache' });
      if (res.ok) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('text/html')) {
          throw new Error(`Unexpected HTML response for binary asset: ${url}`);
        }
        const buf = await readResponseWithProgress(res, onProgress);
        if (expectGlb) {
          void writeToBrowserCache(url, buf);
        }
        return buf;
      }

      if (res.status === 429 || res.status === 503 || res.status === 502) {
        const retryAfterSec = Number(res.headers.get('retry-after'));
        const baseDelay =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : 4000 * Math.pow(2, attempt);
        const jitter = Math.floor(Math.random() * 600);
        const waitMs = Math.min(18000, baseDelay + jitter);
        rateLimitUntil = Math.max(rateLimitUntil, Date.now() + waitMs);
        await sleep(waitMs);
        continue;
      }

      throw new Error(`HTTP ${res.status} loading ${url}`);
    } catch (err) {
      if (attempt === maxAttempts - 1) {
        throw err;
      }
      const waitMs = Math.min(12000, 1800 * Math.pow(2, attempt));
      await sleep(waitMs);
    }
  }
  throw new Error(`Exhausted retries loading ${url}`);
}

function drainQueue(): void {
  while (pendingQueue.length > 0 && activeCount < MAX_CONCURRENT_DOWNLOADS) {
    const cooldownRemaining = rateLimitUntil - Date.now();
    if (cooldownRemaining > 0) {
      scheduleDrain(cooldownRemaining);
      return;
    }

    const bestIdx = pickNextEligibleIndex();
    if (bestIdx === -1) return;

    const entry = pendingQueue.splice(bestIdx, 1)[0];
    queuedByUrl.delete(entry.url);
    activeCount += 1;

    const isPack = entry.url.startsWith('/api/glb-pack/');

    void fetchBinaryWithBackoff(entry.url, !isPack, entry.onProgress)
      .then((buf) => {
        entry.resolve(buf);
      })
      .catch((err) => {
        entry.reject(err);
      })
      .finally(() => {
        activeCount -= 1;
        if (pendingQueue.length === 0) return;
        const nextIdx = pickNextEligibleIndex();
        if (nextIdx === -1) return;
        const nextPriority = pendingQueue[nextIdx].priority;
        const paceMs =
          nextPriority === 'critical'
            ? 30
            : nextPriority === 'high'
              ? 80
              : 140;
        scheduleDrain(paceMs);
      });
  }
}

function enqueueNetworkBufferFetch(
  url: string,
  priority: GlbPriority,
  onProgress?: (fraction: number) => void
): Promise<ArrayBuffer> {
  const inflight = inflightBuffers.get(url);
  if (inflight) {
    const queued = queuedByUrl.get(url);
    if (queued && PRIORITY_RANK[priority] < PRIORITY_RANK[queued.priority]) {
      queued.priority = priority;
      scheduleDrain(0);
    }
    return inflight;
  }

  const promise = new Promise<ArrayBuffer>((resolve, reject) => {
    const entry: QueueEntry = { url, priority, onProgress, resolve, reject };
    pendingQueue.push(entry);
    queuedByUrl.set(entry.url, entry);
    scheduleDrain(0);
  }).finally(() => {
    inflightBuffers.delete(url);
  });

  inflightBuffers.set(url, promise);
  return promise;
}

function emitCombinedPackProgress(): void {
  const pilotsFrac = packProgressMap.get('pilots') ?? 0;
  const worldFrac = packProgressMap.get('world') ?? 0;
  // Weighted roughly by pack size: pilots (~2.0MB = 58%), world (~1.4MB = 42%)
  const combined = pilotsFrac * 0.58 + worldFrac * 0.42;
  packProgressListeners.forEach((cb) => cb(combined));
}

export function subscribePackDownloadProgress(cb: (fraction: number) => void): () => void {
  packProgressListeners.add(cb);
  emitCombinedPackProgress();
  return () => {
    packProgressListeners.delete(cb);
  };
}

export function getCombinedPackDownloadProgress(): number {
  const pilotsFrac = packProgressMap.get('pilots') ?? 0;
  const worldFrac = packProgressMap.get('world') ?? 0;
  return pilotsFrac * 0.58 + worldFrac * 0.42;
}

/**
 * Fetches a server-packed group of WebP+Meshopt GLBs in ONE single gzipped HTTP request
 * (when not already present in browser Cache Storage), unpacks every model into Cache Storage +
 * short-lived memory buffer so subsequent loadGlbQueued calls fire ZERO network requests.
 */
export async function prefetchGlbPack(
  group: GlbPackGroup,
  expectedUrls: string[],
  priority: GlbPriority = 'normal'
): Promise<boolean> {
  const existing = inflightPacks.get(group);
  if (existing) return existing;

  const job = (async (): Promise<boolean> => {
    try {
      if (await hasAllUrlsInBrowserCache(expectedUrls)) {
        packProgressMap.set(group, 1);
        emitCombinedPackProgress();
        return true;
      }
      const packBuf = await enqueueNetworkBufferFetch(`/api/glb-pack/${group}`, priority, (frac) => {
        packProgressMap.set(group, frac);
        emitCombinedPackProgress();
      });
      const view = new DataView(packBuf);
      if (packBuf.byteLength < 4) return false;
      const count = view.getUint32(0, true);
      const decoder = new TextDecoder();
      let offset = 4;
      for (let i = 0; i < count; i++) {
        if (offset + 4 > packBuf.byteLength) break;
        const urlLen = view.getUint32(offset, true);
        offset += 4;
        if (offset + urlLen + 4 > packBuf.byteLength) break;
        const url = decoder.decode(new Uint8Array(packBuf, offset, urlLen));
        offset += urlLen;
        const dataLen = view.getUint32(offset, true);
        offset += 4;
        if (offset + dataLen > packBuf.byteLength) break;
        const glbSlice = packBuf.slice(offset, offset + dataLen);
        offset += dataLen;
        unpackedMemoryBuffers.set(url, glbSlice);
        void writeToBrowserCache(url, glbSlice);
      }
      packProgressMap.set(group, 1);
      emitCombinedPackProgress();
      return true;
    } catch {
      return false;
    } finally {
      inflightPacks.delete(group);
    }
  })();

  inflightPacks.set(group, job);
  return job;
}

/**
 * Immediately starts downloading BOTH consolidated packs (all 4 pilots + full 3D world)
 * in parallel — called right at app boot (even during the Login Gate!) so entering the
 * menu is near-instant with zero pop-in.
 */
export async function preloadAllGamePacks(): Promise<{ pilotsOk: boolean; worldOk: boolean }> {
  const [pilotsOk, worldOk] = await Promise.all([
    prefetchGlbPack('pilots', PILOTS_PACK_URLS, 'critical'),
    prefetchGlbPack('world', WORLD_PACK_URLS, 'high'),
  ]);
  return { pilotsOk, worldOk };
}

/**
 * Promotes an already-queued GLB URL to a higher priority so user-selected pilots jump to the front.
 */
export function promoteGlbPriority(url: string, targetPriority: GlbPriority = 'critical'): void {
  const queued = queuedByUrl.get(url);
  if (queued && PRIORITY_RANK[targetPriority] < PRIORITY_RANK[queued.priority]) {
    queued.priority = targetPriority;
    scheduleDrain(0);
  }
}

/**
 * Loads and parses a WebP+Meshopt GLB asset with persistent browser Cache Storage first
 * (ZERO network requests on repeat loads), falling back to the parallel-safe queue.
 */
export async function loadGlbQueued(url: string, priority: GlbPriority = 'normal'): Promise<GLTF> {
  // If this URL belongs to a pack currently downloading in parallel, await the pack so we never duplicate the HTTP fetch!
  if (PILOTS_PACK_URLS.includes(url)) {
    const pilotsPack = inflightPacks.get('pilots');
    if (pilotsPack) await pilotsPack;
  } else if (WORLD_PACK_URLS.includes(url)) {
    const worldPack = inflightPacks.get('world');
    if (worldPack) await worldPack;
  }

  let rawBuffer = await readFromBrowserCache(url);
  if (!rawBuffer) {
    rawBuffer = await enqueueNetworkBufferFetch(url, priority);
  }
  await waitForParseSlot(priority);
  return sharedGltfLoader.parseAsync(rawBuffer, '');
}
