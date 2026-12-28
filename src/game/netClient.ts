import { parseTrackHazards } from './trackHazards';
import type { BotDifficulty, PilotId, TrackHazardSettings, TrackId } from './types';

export interface RoomPlayerInfo {
  id: string;
  name: string;
  pilotId: PilotId;
  color: string;
  slot: number;
  finished: boolean;
  finishTime: number | null;
}

export interface RoomBotInfo {
  id: string;
  name: string;
  pilotId: PilotId;
  color: string;
  slot: number;
  finished: boolean;
  finishTime: number | null;
  replacedPlayerId?: string;
}

export interface RoomState {
  code: string;
  hostId: string;
  phase: 'lobby' | 'countdown' | 'racing' | 'finished';
  difficulty: BotDifficulty;
  hazards: TrackHazardSettings;
  trackId: TrackId;
  raceStartAt: number | null;
  players: RoomPlayerInfo[];
  bots: RoomBotInfo[];
}

export interface RemoteKartState {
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

export interface PublicRoomSummary {
  code: string;
  trackId: TrackId;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  phase: 'lobby' | 'countdown' | 'racing' | 'finished';
  difficulty: BotDifficulty;
  createdAt: number;
}

export interface NetClientCallbacks {
  onStatusChange: (connected: boolean, selfId: string | null) => void;
  onRoomState: (room: RoomState | null) => void;
  onPublicRoomsUpdate: (rooms: PublicRoomSummary[]) => void;
  onRaceStart: (room: RoomState) => void;
  onRemoteKartState: (playerId: string, state: RemoteKartState) => void;
  onRemoteBotsState: (states: Array<{ botId: string; state: RemoteKartState }>) => void;
  onPickupTaken: (pickupId: string) => void;
  onError: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private connected = false;
  private lastSend = 0;
  private lastBotsSend = 0;
  private callbacks: NetClientCallbacks;
  private currentRoomCode: string | null = null;
  private closedByUser = false;
  private reconnectTimer: number | null = null;
  private pendingMessage: object | null = null;

  constructor(callbacks: NetClientCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedByUser = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.callbacks.onStatusChange(true, this.selfId);
        if (this.pendingMessage) {
          ws.send(JSON.stringify(this.pendingMessage));
          this.pendingMessage = null;
        }
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const type = String(msg.type || '');

        if (type === 'welcome' && typeof msg.playerId === 'string') {
          this.selfId = msg.playerId;
          this.callbacks.onStatusChange(true, this.selfId);
        } else if (type === 'rooms:list' && Array.isArray(msg.rooms)) {
          this.callbacks.onPublicRoomsUpdate(msg.rooms as PublicRoomSummary[]);
        } else if (type === 'room:state' && msg.room) {
          const room = msg.room as RoomState;
          if (!Array.isArray(room.bots)) room.bots = [];
          room.hazards = parseTrackHazards(room.hazards);
          this.currentRoomCode = room.code;
          this.callbacks.onRoomState(room);
        } else if (type === 'room:left') {
          this.currentRoomCode = null;
          this.callbacks.onRoomState(null);
        } else if (type === 'race:start' && msg.room) {
          const room = msg.room as RoomState;
          if (!Array.isArray(room.bots)) room.bots = [];
          room.hazards = parseTrackHazards(room.hazards);
          this.callbacks.onRaceStart(room);
        } else if (type === 'kart:state' && typeof msg.playerId === 'string' && msg.state) {
          this.callbacks.onRemoteKartState(msg.playerId, msg.state as RemoteKartState);
        } else if (type === 'bots:state' && Array.isArray(msg.states)) {
          this.callbacks.onRemoteBotsState(
            msg.states as Array<{ botId: string; state: RemoteKartState }>
          );
        } else if (type === 'pickup:taken' && typeof msg.pickupId === 'string') {
          this.callbacks.onPickupTaken(msg.pickupId);
        } else if (type === 'error' && typeof msg.message === 'string') {
          this.callbacks.onError(msg.message);
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.ws = null;
        this.callbacks.onStatusChange(false, this.selfId);
        if (!this.closedByUser) {
          if (this.reconnectTimer !== null) {
            window.clearTimeout(this.reconnectTimer);
          }
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, this.currentRoomCode ? 1800 : 3500);
        }
      };

      ws.onerror = () => {
        // handled via onclose
      };
    } catch {
      this.connected = false;
      this.callbacks.onStatusChange(false, null);
    }
  }

  public isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  private send(msg: object): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public createRoom(
    name: string,
    pilotId: PilotId,
    color: string,
    code?: string,
    difficulty: BotDifficulty = 'medium',
    hazards?: TrackHazardSettings,
    trackId?: TrackId
  ): void {
    const payload = { type: 'room:create', name, pilotId, color, code, difficulty, hazards, trackId };
    if (!this.isConnected()) {
      this.pendingMessage = payload;
      this.connect();
      return;
    }
    this.send(payload);
  }

  public setRoomDifficulty(difficulty: BotDifficulty): void {
    this.send({ type: 'room:difficulty', difficulty });
  }

  public setRoomHazards(hazards: TrackHazardSettings): void {
    this.send({ type: 'room:hazards', hazards });
  }

  public returnToLobby(): void {
    this.send({ type: 'room:lobby' });
  }

  public setRoomTrack(trackId: TrackId): void {
    this.send({ type: 'room:track', trackId });
  }

  /** `hazards` e `trackId` só valem se o código ainda não existir e o servidor abrir a sala com este jogador como dono. */
  public joinRoom(
    code: string,
    name: string,
    pilotId: PilotId,
    color: string,
    hazards?: TrackHazardSettings,
    trackId?: TrackId
  ): void {
    const payload = { type: 'room:join', code, name, pilotId, color, hazards, trackId };
    if (!this.isConnected()) {
      this.pendingMessage = payload;
      this.connect();
      return;
    }
    this.send(payload);
  }

  public leaveRoom(): void {
    this.currentRoomCode = null;
    this.send({ type: 'room:leave' });
    this.callbacks.onRoomState(null);
  }

  public updatePlayer(name: string, pilotId: PilotId, color: string): void {
    this.send({ type: 'player:update', name, pilotId, color });
  }

  public startRace(): void {
    this.send({ type: 'race:start' });
  }

  public sendKartState(state: RemoteKartState): void {
    const now = performance.now();
    if (now - this.lastSend < 50) return; // 20 Hz throttled relay
    this.lastSend = now;
    this.send({ type: 'kart:state', state });
  }

  public sendBotsState(states: Array<{ botId: string; state: RemoteKartState }>): void {
    if (states.length === 0) return;
    const now = performance.now();
    if (now - this.lastBotsSend < 50) return; // 20 Hz batched relay
    this.lastBotsSend = now;
    this.send({ type: 'bots:state', states });
  }

  public sendPickupTaken(pickupId: string): void {
    this.send({ type: 'pickup:taken', pickupId });
  }

  public dispose(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
