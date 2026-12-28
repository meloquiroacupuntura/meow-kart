import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

type ServerPilotId = 'pilot_1' | 'pilot_2' | 'pilot_3' | 'pilot_4';
type ServerBotDifficulty = 'easy' | 'medium' | 'hard';

const MAX_ROOM_COMPETITORS = 4;

const SERVER_PILOT_CATALOG: Array<{ id: ServerPilotId; name: string; color: string }> = [
  { id: 'pilot_1', name: 'Nene', color: '#F4822A' },
  { id: 'pilot_2', name: 'Banguela', color: '#2A7DE1' },
  { id: 'pilot_3', name: 'Harry', color: '#10B981' },
  { id: 'pilot_4', name: 'Ozzy', color: '#8B5CF6' },
];

function parseDifficulty(val: unknown): ServerBotDifficulty {
  if (val === 'easy' || val === 'hard') return val;
  return 'medium';
}

interface ServerTrackHazards {
  oil: boolean;
  water: boolean;
  yarn: boolean;
  storm: boolean;
  traps: boolean;
}

type ServerTrackId = 'vale' | 'deserto';
const parseTrackId = (val: unknown): ServerTrackId => (val === 'deserto' ? 'deserto' : 'vale');

/** Só um `false` explícito desliga; campo ausente (cliente antigo) ou inválido fica ligado. */
function parseTrackHazards(val: unknown): ServerTrackHazards {
  const src = (val && typeof val === 'object' ? val : {}) as Record<string, unknown>;
  return {
    oil: src.oil !== false,
    water: src.water !== false,
    yarn: src.yarn !== false,
    storm: src.storm !== false,
    traps: src.traps !== false,
  };
}

interface PlayerSession {
  id: string;
  name: string;
  pilotId: ServerPilotId;
  color: string;
  slot: number;
  ws: WebSocket;
  state: RemoteKartPayload | null;
  finished: boolean;
  finishTime: number | null;
}

interface RoomBotSession {
  id: string;
  name: string;
  pilotId: ServerPilotId;
  color: string;
  slot: number;
  state: RemoteKartPayload | null;
  finished: boolean;
  finishTime: number | null;
  replacedPlayerId?: string;
}

interface RemoteKartPayload {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  steerAngle: number;
  driftDir: -1 | 0 | 1;
  driftTier: 0 | 1 | 2 | 3;
  nitroActive: boolean;
  lap: number;
  progress: number;
  finished: boolean;
  finishTime: number | null;
}

interface Room {
  code: string;
  hostId: string;
  phase: 'lobby' | 'countdown' | 'racing' | 'finished';
  difficulty: ServerBotDifficulty;
  hazards: ServerTrackHazards;
  trackId: ServerTrackId;
  players: Map<string, PlayerSession>;
  bots: RoomBotSession[];
  raceStartAt: number | null;
  createdAt: number;
}

const rooms = new Map<string, Room>();
const socketMeta = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();
let broadcastPublicRoomsFn: () => void = () => {};

function makePlayerId(): string {
  return 'p_' + Math.random().toString(36).slice(2, 9);
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'MEOW-';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function send(ws: WebSocket, msg: object): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: Room, msg: object, excludeId?: string): void {
  const payload = JSON.stringify(msg);
  room.players.forEach((p) => {
    if (p.id !== excludeId && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  });
}

function sanitizeKartPayload(rawSt: Record<string, unknown>): RemoteKartPayload {
  const num = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const driftDirRaw = num(rawSt.driftDir, 0);
  const driftTierRaw = num(rawSt.driftTier, 0);
  return {
    x: num(rawSt.x),
    y: num(rawSt.y),
    z: num(rawSt.z),
    heading: num(rawSt.heading),
    speed: num(rawSt.speed),
    steerAngle: num(rawSt.steerAngle),
    driftDir: driftDirRaw < 0 ? -1 : driftDirRaw > 0 ? 1 : 0,
    driftTier: driftTierRaw === 3 ? 3 : driftTierRaw === 2 ? 2 : driftTierRaw === 1 ? 1 : 0,
    nitroActive: Boolean(rawSt.nitroActive),
    lap: Math.max(1, Math.min(3, Math.round(num(rawSt.lap, 1)))),
    progress: num(rawSt.progress),
    finished: Boolean(rawSt.finished),
    finishTime:
      typeof rawSt.finishTime === 'number' && Number.isFinite(rawSt.finishTime)
        ? rawSt.finishTime
        : null,
  };
}

function serializeRoom(room: Room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    difficulty: room.difficulty,
    hazards: room.hazards,
    trackId: room.trackId,
    raceStartAt: room.raceStartAt,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      pilotId: p.pilotId,
      color: p.color,
      slot: p.slot,
      finished: p.finished,
      finishTime: p.finishTime,
    })),
    bots: room.bots.map((b) => ({
      id: b.id,
      name: b.name,
      pilotId: b.pilotId,
      color: b.color,
      slot: b.slot,
      finished: b.finished,
      finishTime: b.finishTime,
      replacedPlayerId: b.replacedPlayerId,
    })),
  };
}

function serializePublicRooms() {
  return Array.from(rooms.values())
    .filter((r) => r.players.size > 0)
    .sort((a, b) => {
      // Open lobby rooms first, newest on top
      const aOpen = a.phase === 'lobby' && a.players.size < MAX_ROOM_COMPETITORS ? 1 : 0;
      const bOpen = b.phase === 'lobby' && b.players.size < MAX_ROOM_COMPETITORS ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      return b.createdAt - a.createdAt;
    })
    .map((r) => {
      const host = r.players.get(r.hostId) ?? r.players.values().next().value;
      return {
        code: r.code,
        hostName: host?.name ?? 'Piloto',
        playerCount: r.players.size,
        maxPlayers: MAX_ROOM_COMPETITORS,
        phase: r.phase,
        difficulty: r.difficulty,
        trackId: r.trackId,
        createdAt: r.createdAt,
      };
    });
}

function reassignSlots(room: Room): void {
  let idx = 0;
  room.players.forEach((p) => {
    p.slot = idx++;
  });
}

/**
 * Inspects which playable characters were NOT chosen by connected human players
 * and creates exactly (4 - humanCount) bots to guarantee a full 4-competitor grid.
 */
function buildRaceBots(room: Room): RoomBotSession[] {
  const occupiedSlots = new Set<number>();
  const chosenPilots = new Set<ServerPilotId>();
  room.players.forEach((p) => {
    occupiedSlots.add(p.slot);
    chosenPilots.add(p.pilotId);
  });

  const botsNeeded = Math.max(0, MAX_ROOM_COMPETITORS - room.players.size);
  if (botsNeeded === 0) return [];

  const unchosen = SERVER_PILOT_CATALOG.filter((c) => !chosenPilots.has(c.id));
  const fallback = SERVER_PILOT_CATALOG.filter((c) => chosenPilots.has(c.id));
  const candidatePool = [...unchosen, ...fallback];

  const openSlots: number[] = [];
  for (let s = 0; s < MAX_ROOM_COMPETITORS; s++) {
    if (!occupiedSlots.has(s)) openSlots.push(s);
  }

  const bots: RoomBotSession[] = [];
  for (let i = 0; i < botsNeeded && i < openSlots.length; i++) {
    const slot = openSlots[i];
    const pilot = candidatePool[i % candidatePool.length];
    bots.push({
      id: `bot_slot_${slot}`,
      name: pilot.name,
      pilotId: pilot.id,
      color: pilot.color,
      slot,
      state: null,
      finished: false,
      finishTime: null,
    });
  }
  return bots;
}

function cleanupPlayer(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  socketMeta.delete(ws);
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const departing = room.players.get(meta.playerId);
  room.players.delete(meta.playerId);
  if (room.players.size === 0) {
    rooms.delete(meta.roomCode);
    broadcastPublicRoomsFn();
    return;
  }
  if (room.hostId === meta.playerId) {
    const next = room.players.values().next().value;
    if (next) room.hostId = next.id;
  }

  // If a human leaves mid-race, seamlessly convert their kart into a host-controlled bot!
  if (departing && (room.phase === 'countdown' || room.phase === 'racing')) {
    const botLabel = departing.name.endsWith('(Bot)')
      ? departing.name
      : `${departing.name.slice(0, 12)} (Bot)`;
    room.bots.push({
      id: `bot_takeover_${departing.slot}_${Date.now().toString(36).slice(-4)}`,
      name: botLabel,
      pilotId: departing.pilotId,
      color: departing.color,
      slot: departing.slot,
      state: departing.state,
      finished: departing.finished,
      finishTime: departing.finishTime,
      replacedPlayerId: departing.id,
    });
  } else {
    reassignSlots(room);
    if (room.phase === 'lobby') {
      room.bots = [];
    }
  }
  broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
  broadcastPublicRoomsFn();
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Health & room summary endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  // Lightweight on-demand gzip delivery for 3D GLB models with fast level-1 compression,
  // in-flight deduplication, and cache covering all 15 GLBs so reloads never re-compress!
  const modelsDir = path.resolve(__dirname, 'public/models');
  const MAX_GZIP_CACHE_ENTRIES = 24;
  const glbGzipCache = new Map<string, { gz: Buffer; mtimeMs: number }>();
  const glbGzipInflight = new Map<string, Promise<Buffer | null>>();

  const getOrCompressGlb = async (absPath: string): Promise<Buffer | null> => {
    const existingInflight = glbGzipInflight.get(absPath);
    if (existingInflight) return existingInflight;

    const job = (async (): Promise<Buffer | null> => {
      try {
        const stat = await fs.promises.stat(absPath);
        if (!stat.isFile()) return null;
        const cached = glbGzipCache.get(absPath);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
          // Refresh LRU order
          glbGzipCache.delete(absPath);
          glbGzipCache.set(absPath, cached);
          return cached.gz;
        }
        const raw = await fs.promises.readFile(absPath);
        const gz = await new Promise<Buffer>((resolve, reject) => {
          zlib.gzip(raw, { level: 1 }, (err, out) => (err ? reject(err) : resolve(out)));
        });
        glbGzipCache.set(absPath, { gz, mtimeMs: stat.mtimeMs });
        if (glbGzipCache.size > MAX_GZIP_CACHE_ENTRIES) {
          const oldestKey = glbGzipCache.keys().next().value;
          if (oldestKey) glbGzipCache.delete(oldestKey);
        }
        return gz;
      } catch {
        return null;
      } finally {
        glbGzipInflight.delete(absPath);
      }
    })();

    glbGzipInflight.set(absPath, job);
    return job;
  };

  app.get('/models/*', async (req, res, next) => {
    const reqPath = req.path.replace(/^\/models\/?/, '');
    if (!reqPath.toLowerCase().endsWith('.glb')) return next();
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip')) return next();

    const absPath = path.resolve(modelsDir, reqPath);
    if (!absPath.startsWith(modelsDir + path.sep)) {
      res.status(403).end();
      return;
    }

    const gz = await getOrCompressGlb(absPath);
    if (!gz) return next();

    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('Content-Length', String(gz.length));
    res.status(200).send(gz);
  });

  // Single-request binary pack endpoint for grouped GLBs (2 parallel packs for ALL 15 3D models!)
  const GLB_PACK_GROUPS: Record<string, string[]> = {
    pilots: [
      '/models/pilot_1.glb',
      '/models/pilot_2.glb',
      '/models/pilot_3.glb',
      '/models/pilot_4.glb',
    ],
    pilots_rest: [
      '/models/pilot_2.glb',
      '/models/pilot_3.glb',
      '/models/pilot_4.glb',
    ],
    world: [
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
    ],
    props: [
      '/models/props/trofeu.glb',
      '/models/props/cute_cat_group.glb',
      '/models/props/fish.glb',
      '/models/props/racing_cat_tires.glb',
      '/models/props/novelo.glb',
      '/models/props/catnip_jar.glb',
    ],
    trees: [
      '/models/trees/coconut_palm.glb',
      '/models/trees/palm_trees.glb',
      '/models/trees/tree_low_poly_lowpoly.glb',
      '/models/trees/green_tree_1.glb',
      '/models/trees/green_tree_2.glb',
    ],
  };
  const packCache = new Map<string, { raw: Buffer; gz: Buffer }>();
  const packInflight = new Map<string, Promise<{ raw: Buffer; gz: Buffer } | null>>();

  const getOrBuildGlbPack = async (groupName: string): Promise<{ raw: Buffer; gz: Buffer } | null> => {
    const cached = packCache.get(groupName);
    if (cached) return cached;
    const inflight = packInflight.get(groupName);
    if (inflight) return inflight;

    const urls = GLB_PACK_GROUPS[groupName];
    if (!urls) return null;

    const job = (async () => {
      try {
        const entries: Array<{ urlBuf: Buffer; dataBuf: Buffer }> = [];
        for (const url of urls) {
          const rel = url.replace(/^\/models\/?/, '');
          const abs = path.resolve(modelsDir, rel);
          if (!abs.startsWith(modelsDir + path.sep)) continue;
          try {
            const dataBuf = await fs.promises.readFile(abs);
            entries.push({ urlBuf: Buffer.from(url, 'utf8'), dataBuf });
          } catch {
            // Skip missing optional asset
          }
        }
        let totalLen = 4;
        for (const e of entries) {
          totalLen += 4 + e.urlBuf.length + 4 + e.dataBuf.length;
        }
        const raw = Buffer.allocUnsafe(totalLen);
        let offset = 0;
        raw.writeUInt32LE(entries.length, offset);
        offset += 4;
        for (const e of entries) {
          raw.writeUInt32LE(e.urlBuf.length, offset);
          offset += 4;
          e.urlBuf.copy(raw, offset);
          offset += e.urlBuf.length;
          raw.writeUInt32LE(e.dataBuf.length, offset);
          offset += 4;
          e.dataBuf.copy(raw, offset);
          offset += e.dataBuf.length;
        }
        const gz = await new Promise<Buffer>((resolve, reject) => {
          zlib.gzip(raw, { level: 5 }, (err, out) => (err ? reject(err) : resolve(out)));
        });
        const built = { raw, gz };
        packCache.set(groupName, built);
        return built;
      } catch {
        return null;
      } finally {
        packInflight.delete(groupName);
      }
    })();

    packInflight.set(groupName, job);
    return job;
  };

  // Pre-warm both packed binary bundles in RAM right on boot so the very first user request has 0ms build latency
  setImmediate(() => {
    void getOrBuildGlbPack('pilots');
    void getOrBuildGlbPack('world');
  });

  app.get('/api/glb-pack/:group', async (req, res) => {
    const groupName = String(req.params.group || '');
    if (!Object.prototype.hasOwnProperty.call(GLB_PACK_GROUPS, groupName)) {
      res.status(404).end();
      return;
    }
    const pack = await getOrBuildGlbPack(groupName);
    if (!pack) {
      res.status(500).end();
      return;
    }
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('X-Pack-Raw-Length', String(pack.raw.length));
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(pack.gz.length));
      res.status(200).send(pack.gz);
    } else {
      res.setHeader('Content-Length', String(pack.raw.length));
      res.status(200).send(pack.raw);
    }
  });

  app.use(
    '/models',
    express.static(modelsDir, {
      maxAge: '7d',
      immutable: true,
      etag: true,
      lastModified: true,
    })
  );

  const server = http.createServer(app);

  // WebSocket server mounted on the same HTTP server (port 3000)
  const wss = new WebSocketServer({ server, path: '/ws' });

  broadcastPublicRoomsFn = () => {
    const payload = JSON.stringify({ type: 'rooms:list', rooms: serializePublicRooms() });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    });
  };

  wss.on('connection', (ws) => {
    const playerId = makePlayerId();
    send(ws, { type: 'welcome', playerId });
    send(ws, { type: 'rooms:list', rooms: serializePublicRooms() });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'rooms:refresh') {
        send(ws, { type: 'rooms:list', rooms: serializePublicRooms() });
        return;
      }

      if (type === 'room:create' || type === 'room:join') {
        cleanupPlayer(ws);
        const requestedCode =
          type === 'room:create'
            ? (typeof msg.code === 'string' && msg.code.trim() ? msg.code.trim().toUpperCase().slice(0, 12) : makeRoomCode())
            : (typeof msg.code === 'string' ? msg.code.trim().toUpperCase().slice(0, 12) : 'MEOW-1');

        let room = rooms.get(requestedCode);
        if (type === 'room:create' && room) {
          if (typeof msg.code === 'string' && msg.code.trim()) {
            send(ws, { type: 'error', message: `A sala ${requestedCode} já existe. Escolha outro código.` });
            return;
          }
          // Generate a guaranteed free random room code
          let fresh = makeRoomCode();
          while (rooms.has(fresh)) fresh = makeRoomCode();
          room = {
            code: fresh,
            trackId: parseTrackId(msg.trackId),
            hostId: playerId,
            phase: 'lobby',
            difficulty: parseDifficulty(msg.difficulty),
            hazards: parseTrackHazards(msg.hazards),
            players: new Map(),
            bots: [],
            raceStartAt: null,
            createdAt: Date.now(),
          };
          rooms.set(fresh, room);
        } else if (!room) {
          room = {
            code: requestedCode,
            trackId: parseTrackId(msg.trackId),
            hostId: playerId,
            phase: 'lobby',
            difficulty: parseDifficulty(msg.difficulty),
            hazards: parseTrackHazards(msg.hazards),
            players: new Map(),
            bots: [],
            raceStartAt: null,
            createdAt: Date.now(),
          };
          rooms.set(requestedCode, room);
        }

        if (room.phase === 'countdown' || room.phase === 'racing') {
          send(ws, { type: 'error', message: 'Corrida já em andamento nesta sala. Aguarde ou crie outra.' });
          return;
        }

        if (room.players.size >= MAX_ROOM_COMPETITORS) {
          send(ws, { type: 'error', message: 'Sala cheia (máximo 4 jogadores).' });
          return;
        }

        const safeName = (typeof msg.name === 'string' ? msg.name.trim() : 'Piloto').slice(0, 18) || 'Piloto';
        const pilotId: ServerPilotId =
          msg.pilotId === 'pilot_4'
            ? 'pilot_4'
            : msg.pilotId === 'pilot_3'
              ? 'pilot_3'
              : msg.pilotId === 'pilot_2'
                ? 'pilot_2'
                : 'pilot_1';
        const color =
          typeof msg.color === 'string'
            ? msg.color
            : pilotId === 'pilot_4'
              ? '#8B5CF6'
              : pilotId === 'pilot_3'
                ? '#10B981'
                : pilotId === 'pilot_2'
                  ? '#2A7DE1'
                  : '#F4822A';

        const session: PlayerSession = {
          id: playerId,
          name: safeName,
          pilotId,
          color,
          slot: room.players.size,
          ws,
          state: null,
          finished: false,
          finishTime: null,
        };
        room.players.set(playerId, session);
        room.phase = 'lobby';
        room.bots = [];
        reassignSlots(room);
        socketMeta.set(ws, { roomCode: room.code, playerId });

        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'room:leave') {
        cleanupPlayer(ws);
        send(ws, { type: 'room:left' });
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.get(meta.playerId);
      if (!player) return;

      if (type === 'player:update') {
        if (
          msg.pilotId === 'pilot_1' ||
          msg.pilotId === 'pilot_2' ||
          msg.pilotId === 'pilot_3' ||
          msg.pilotId === 'pilot_4'
        ) {
          player.pilotId = msg.pilotId;
        }
        if (typeof msg.name === 'string' && msg.name.trim()) {
          player.name = msg.name.trim().slice(0, 18);
        }
        if (typeof msg.color === 'string') {
          player.color = msg.color;
        }
        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'room:difficulty') {
        if (room.hostId !== player.id) return;
        room.difficulty = parseDifficulty(msg.difficulty);
        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'room:hazards') {
        if (room.hostId !== player.id) return;
        room.hazards = parseTrackHazards(msg.hazards);
        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:track') {
        if (room.hostId !== player.id || room.phase !== 'lobby') return;
        room.trackId = parseTrackId(msg.trackId);
        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'room:lobby') {
        if (room.hostId !== player.id) return;
        room.phase = 'lobby';
        room.bots = [];
        reassignSlots(room);
        broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'race:start') {
        if (room.hostId !== player.id) return;
        reassignSlots(room);
        room.phase = 'countdown';
        room.raceStartAt = Date.now() + 300;
        room.players.forEach((p) => {
          p.finished = false;
          p.finishTime = null;
          p.state = null;
        });
        // Fill remaining slots with unpicked playable characters so every online race has 4 competitors!
        room.bots = buildRaceBots(room);
        broadcastRoom(room, { type: 'race:start', room: serializeRoom(room) });
        broadcastPublicRoomsFn();
        return;
      }

      if (type === 'kart:state' && msg.state && typeof msg.state === 'object') {
        const st = sanitizeKartPayload(msg.state as Record<string, unknown>);
        player.state = st;
        if (st.finished && !player.finished) {
          player.finished = true;
          player.finishTime = st.finishTime;
        }
        if (room.phase === 'countdown') {
          room.phase = 'racing';
          broadcastPublicRoomsFn();
        }
        broadcastRoom(
          room,
          {
            type: 'kart:state',
            playerId: player.id,
            state: st,
          },
          player.id
        );
        return;
      }

      if (type === 'bots:state' && Array.isArray(msg.states)) {
        if (room.hostId !== player.id) return;
        const cleanStates: Array<{ botId: string; state: RemoteKartPayload }> = [];
        for (const item of msg.states) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          if (typeof rec.botId !== 'string' || !rec.state || typeof rec.state !== 'object') continue;
          const bot = room.bots.find((b) => b.id === rec.botId);
          if (!bot) continue;
          const st = sanitizeKartPayload(rec.state as Record<string, unknown>);
          bot.state = st;
          if (st.finished && !bot.finished) {
            bot.finished = true;
            bot.finishTime = st.finishTime;
          }
          cleanStates.push({ botId: bot.id, state: st });
        }
        if (cleanStates.length > 0) {
          broadcastRoom(room, { type: 'bots:state', states: cleanStates }, player.id);
        }
        return;
      }

      if (type === 'pickup:taken' && typeof msg.pickupId === 'string') {
        broadcastRoom(room, { type: 'pickup:taken', pickupId: msg.pickupId.slice(0, 48) }, player.id);
      }
    });

    ws.on('error', () => {
      cleanupPlayer(ws);
    });

    ws.on('close', () => {
      cleanupPlayer(ws);
    });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const srcDir = path.resolve(__dirname, 'src');
  const rootIndexHtml = path.resolve(__dirname, 'index.html');

  const getNewestMtimeMs = (targetPath: string): number => {
    try {
      const stat = fs.statSync(targetPath);
      if (stat.isFile()) return stat.mtimeMs;
      if (!stat.isDirectory()) return 0;
      let newest = stat.mtimeMs;
      for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
        const full = path.join(targetPath, entry.name);
        const mtime = entry.isDirectory() ? getNewestMtimeMs(full) : fs.statSync(full).mtimeMs;
        if (mtime > newest) newest = mtime;
      }
      return newest;
    } catch {
      return 0;
    }
  };

  const isFreshDistAvailable = (): boolean => {
    const distIndex = path.join(distDir, 'index.html');
    if (!fs.existsSync(distIndex)) return false;
    try {
      const distMtime = fs.statSync(distIndex).mtimeMs;
      const newestSrc = Math.max(getNewestMtimeMs(srcDir), getNewestMtimeMs(rootIndexHtml));
      return distMtime >= newestSrc - 1000;
    } catch {
      return false;
    }
  };

  // Whenever a freshly compiled dist/ bundle exists, serve it (gzipped + immutable assets)
  // instead of unbundled Vite ESM middleware (which fires ~50-80 requests/load and triggers
  // Cloud Run / preview proxy HTTP 429 "rate exceeded" errors).
  const serveCompiledDist = isProd || (process.env.FORCE_VITE_DEV !== 'true' && isFreshDistAvailable());

  if (!serveCompiledDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Lightweight gzip delivery for bundled JS/CSS/HTML assets in dist/
    const assetGzCache = new Map<string, { gz: Buffer; mime: string }>();
    app.get('/assets/*', (req, res, next) => {
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (!acceptEnc.includes('gzip')) return next();
      const rel = req.path.replace(/^\/+/, '');
      const abs = path.resolve(distDir, rel);
      if (!abs.startsWith(distDir + path.sep) || !fs.existsSync(abs)) return next();
      const ext = path.extname(abs).toLowerCase();
      if (ext !== '.js' && ext !== '.css' && ext !== '.svg' && ext !== '.json') return next();

      let cached = assetGzCache.get(abs);
      if (!cached) {
        const raw = fs.readFileSync(abs);
        const gz = zlib.gzipSync(raw, { level: 6 });
        const mime =
          ext === '.js'
            ? 'application/javascript; charset=utf-8'
            : ext === '.css'
              ? 'text/css; charset=utf-8'
              : ext === '.svg'
                ? 'image/svg+xml'
                : 'application/json; charset=utf-8';
        cached = { gz, mime };
        assetGzCache.set(abs, cached);
      }
      res.setHeader('Content-Type', cached.mime);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Length', String(cached.gz.length));
      res.status(200).send(cached.gz);
    });

    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Meow Kart server listening on http://localhost:${PORT} (${serveCompiledDist ? 'bundled' : 'vite-dev'})`
    );
  });
}

void startServer();
