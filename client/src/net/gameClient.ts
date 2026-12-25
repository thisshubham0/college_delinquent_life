import { Client, CloseCode, type Room } from '@colyseus/sdk';
import {
  ROOM_NAME,
  normalizeRoomCode,
  type AvatarConfig,
  type FastTravelPayload,
  type JoinRoomOptions,
  type MovePayload,
  type PlayerAction,
  type QuestProgressRecord,
  type QuizSubmissionResult,
  type RemotePlayerSnapshot,
  type RoomLookupResponse,
  type SeatNode,
} from '@campus-life/shared';

const SESSION_KEY_TOKEN = 'campus_reconnect_token';
const SESSION_KEY_CODE = 'campus_reconnect_code';
const SESSION_KEY_ACCOUNT = 'campus_guest_account_id';

export function getOrCreateGuestAccountId(): string {
  // Tab-scoped sessionStorage lets two tabs on the same machine join as two distinct friends!
  let id = sessionStorage.getItem(SESSION_KEY_ACCOUNT);
  if (!id) {
    id = `guest_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    sessionStorage.setItem(SESSION_KEY_ACCOUNT, id);
  }
  return id;
}

export function resolveServerBaseUrl(): { http: string; ws: string } {
  const override = (import.meta.env.VITE_GAME_SERVER_URL as string | undefined)?.trim();
  if (override) {
    const clean = override.replace(/\/+$/, '');
    const ws = clean.replace(/^http/i, 'ws');
    return { http: clean, ws };
  }

  const { protocol, hostname, port, host } = window.location;
  const isHttps = protocol === 'https:';
  // During Vite LAN dev (:5173), point directly to the host's game server (:2567)
  if (port === '5173' || port === '4173') {
    return {
      http: `${protocol}//${hostname}:2567`,
      ws: `${isHttps ? 'wss:' : 'ws:'}//${hostname}:2567`,
    };
  }
  // Single-port production / Render deployment (uses wss:// automatically on HTTPS)
  return {
    http: `${protocol}//${host}`,
    ws: `${isHttps ? 'wss:' : 'ws:'}//${host}`,
  };
}

export interface NetworkCallbacks {
  onPlayersSnapshot: (players: RemotePlayerSnapshot[], selfSessionId: string) => void;
  onGameHour?: (hour: number) => void;
  onInventory?: (items: Record<string, number>) => void;
  onQuestSync?: (quests: Record<string, QuestProgressRecord>) => void;
  onQuizResult?: (result: QuizSubmissionResult) => void;
  onAvatarSync?: (payload: { sessionId: string; avatar: AvatarConfig }) => void;
  onSeatAssigned?: (seat: SeatNode) => void;
  onSeatDenied?: (reason: string) => void;
  onToast?: (payload: { text: string; tone: 'info' | 'success' | 'warn' }) => void;
  onTeleported: (payload: { x: number; z: number; yaw: number; targetId: FastTravelPayload['targetId'] }) => void;
  onDuplicateLogin: (message: string) => void;
  onDisconnected: (reason: string, canRetry: boolean) => void;
  onChat?: (msg: { sessionId: string; displayName: string; text: string; distanceMeters?: number; timestamp: number }) => void;
}

interface RawPlayer {
  sessionId: string;
  accountId: string;
  displayName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  action: string;
  seatId?: string;
  shirtColor: number;
  connected: boolean;
  energy: number;
  hunger: number;
  money: number;
  attendance: number;
  xp: number;
}

interface RawState {
  roomCode?: string;
  gameHour?: number;
  players?: Map<string, RawPlayer> & { forEach: (cb: (val: RawPlayer, key: string) => void) => void };
}

export class GameNetworkClient {
  private readonly client: Client;
  private readonly httpBase: string;
  private readonly callbacks: NetworkCallbacks;
  private room: Room | null = null;
  private seq = 0;
  private lastSendAt = 0;
  private intentionalLeave = false;
  roomCode = '';

  constructor(callbacks: NetworkCallbacks) {
    const urls = resolveServerBaseUrl();
    this.httpBase = urls.http;
    this.client = new Client(urls.ws);
    this.callbacks = callbacks;
  }

  get isConnected(): boolean {
    return this.room !== null;
  }

  get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  hasSavedReconnect(): string | null {
    const token = sessionStorage.getItem(SESSION_KEY_TOKEN);
    const code = sessionStorage.getItem(SESSION_KEY_CODE);
    return token && code ? code : null;
  }

  clearSavedReconnect(): void {
    sessionStorage.removeItem(SESSION_KEY_TOKEN);
    sessionStorage.removeItem(SESSION_KEY_CODE);
  }

  async createRoom(
    displayName: string,
    accountId = getOrCreateGuestAccountId(),
    accessToken?: string
  ): Promise<string> {
    const options: JoinRoomOptions = {
      displayName,
      accountId,
      isGuest: !accessToken,
      ...(accessToken ? { accessToken } : {}),
    };
    const room = await this.client.create(ROOM_NAME, options);
    this.attachRoom(room);
    return this.roomCode;
  }

  async joinByCode(
    rawCode: string,
    displayName: string,
    accountId = getOrCreateGuestAccountId(),
    accessToken?: string
  ): Promise<string> {
    const code = normalizeRoomCode(rawCode);
    const lookupRes = await fetch(`${this.httpBase}/api/rooms/${encodeURIComponent(code)}`, {
      cache: 'no-store',
    });
    const lookup = (await lookupRes.json()) as RoomLookupResponse;
    if (!lookup.ok || !lookup.roomId) {
      throw new Error(lookup.error ?? `Unable to join room ${code}.`);
    }

    const options: JoinRoomOptions = {
      displayName,
      accountId,
      roomCode: code,
      isGuest: !accessToken,
      ...(accessToken ? { accessToken } : {}),
    };
    const room = await this.client.joinById(lookup.roomId, options);
    this.attachRoom(room, lookup.roomCode ?? code);
    return this.roomCode;
  }

  async tryReconnect(): Promise<string | null> {
    const token = sessionStorage.getItem(SESSION_KEY_TOKEN);
    if (!token) return null;
    try {
      const room = await this.client.reconnect(token);
      const savedCode = sessionStorage.getItem(SESSION_KEY_CODE) ?? '';
      this.attachRoom(room, savedCode);
      return this.roomCode;
    } catch {
      this.clearSavedReconnect();
      return null;
    }
  }

  private attachRoom(room: Room, fallbackCode = ''): void {
    this.intentionalLeave = false;
    this.room = room;
    this.roomCode = fallbackCode;

    if (room.reconnectionToken) {
      sessionStorage.setItem(SESSION_KEY_TOKEN, room.reconnectionToken);
    }

    const emitSnapshot = (state: RawState): void => {
      if (state.roomCode) {
        this.roomCode = state.roomCode;
        sessionStorage.setItem(SESSION_KEY_CODE, state.roomCode);
      }
      if (typeof state.gameHour === 'number') {
        this.callbacks.onGameHour?.(state.gameHour);
      }
      const list: RemotePlayerSnapshot[] = [];
      state.players?.forEach((p, sessionId) => {
        list.push({
          sessionId: p.sessionId || sessionId,
          accountId: p.accountId,
          displayName: p.displayName,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          action: (['idle', 'walk', 'run', 'sit'].includes(p.action) ? p.action : 'idle') as PlayerAction,
          seatId: p.seatId || '',
          shirtColor: p.shirtColor,
          connected: p.connected,
          stats: {
            energy: p.energy,
            hunger: p.hunger,
            money: p.money,
            attendance: p.attendance,
            xp: p.xp,
          },
        });
      });
      this.callbacks.onPlayersSnapshot(list, room.sessionId);
    };

    room.onStateChange((state) => {
      emitSnapshot(state as RawState);
    });

    room.onMessage('inventory_sync', (payload: { items?: Record<string, number> }) => {
      this.callbacks.onInventory?.(payload?.items ?? {});
    });

    room.onMessage('quest_sync', (payload: { quests?: Record<string, QuestProgressRecord> }) => {
      this.callbacks.onQuestSync?.(payload?.quests ?? {});
    });

    room.onMessage('quiz_result', (result: QuizSubmissionResult) => {
      this.callbacks.onQuizResult?.(result);
    });

    room.onMessage('avatar_sync', (payload: { sessionId: string; avatar: AvatarConfig }) => {
      if (payload?.sessionId && payload?.avatar) {
        this.callbacks.onAvatarSync?.(payload);
      }
    });

    room.onMessage('seat_assigned', (seat: SeatNode) => {
      if (seat?.seatId) {
        this.callbacks.onSeatAssigned?.(seat);
      }
    });

    room.onMessage('seat_denied', (payload: { reason?: string }) => {
      this.callbacks.onSeatDenied?.(payload?.reason ?? 'All spots on this bench are occupied.');
    });

    room.onMessage('toast', (payload: { text: string; tone?: 'info' | 'success' | 'warn' }) => {
      if (payload?.text) {
        this.callbacks.onToast?.({ text: payload.text, tone: payload.tone ?? 'info' });
      }
    });

    room.onMessage('teleported', (payload: { x: number; z: number; yaw: number; targetId: FastTravelPayload['targetId'] }) => {
      this.callbacks.onTeleported(payload);
    });

    room.onMessage('duplicate_login', (payload: { message?: string }) => {
      this.intentionalLeave = true;
      this.clearSavedReconnect();
      this.callbacks.onDuplicateLogin(payload?.message ?? 'Signed in from another tab or device.');
    });

    room.onMessage('chat', (msg: { sessionId: string; displayName: string; text: string; distanceMeters?: number; timestamp: number }) => {
      this.callbacks.onChat?.(msg);
    });

    room.onLeave((code) => {
      const wasIntentional = this.intentionalLeave || code === CloseCode.CONSENTED;
      this.room = null;
      if (wasIntentional) {
        this.clearSavedReconnect();
        return;
      }
      this.callbacks.onDisconnected(`Connection lost (code ${code}).`, Boolean(this.hasSavedReconnect()));
    });
  }

  sendMove(
    x: number,
    z: number,
    yaw: number,
    action: PlayerAction,
    force = false,
    y = 0,
    seatId = ''
  ): void {
    if (!this.room) return;
    const now = performance.now();
    if (!force && now - this.lastSendAt < 50) return;
    this.lastSendAt = now;
    const payload: MovePayload = { x, y, z, yaw, action, seq: ++this.seq, seatId };
    this.room.send('move', payload);
  }

  sendSitRequest(seatId: string, benchId?: string): void {
    this.room?.send('sit_request', { seatId, benchId });
  }

  sendStandUp(): void {
    this.room?.send('stand_up', {});
  }

  sendSetDisplayName(displayName: string): void {
    this.room?.send('set_display_name', { displayName });
  }

  sendFastTravel(targetId: FastTravelPayload['targetId']): void {
    if (!this.room) return;
    this.room.send('fast_travel', { targetId });
  }

  sendBuyItem(shopId: string, itemId: string): void {
    this.room?.send('buy_item', { shopId, itemId });
  }

  sendUseItem(itemId: string): void {
    this.room?.send('use_item', { itemId });
  }

  sendRestBed(): void {
    this.room?.send('rest_bed', {});
  }

  sendAttendClass(): void {
    this.room?.send('attend_class', {});
  }

  sendSubmitQuiz(questId: string, answers: number[]): void {
    this.room?.send('submit_quiz', { questId, answers });
  }

  sendSubmitTask(questId: string, selectedIndex: number): void {
    this.room?.send('submit_task', { questId, selectedIndex });
  }

  sendDialogueStep(npcId: string, nodeId: string): void {
    this.room?.send('dialogue_step', { npcId, nodeId });
  }

  sendSaveAvatar(config: AvatarConfig): void {
    this.room?.send('save_avatar', config);
  }

  sendDeleteAvatar(): void {
    this.room?.send('delete_avatar', {});
  }

  sendChat(text: string): void {
    if (!this.room) return;
    const clean = text.trim();
    if (!clean) return;
    this.room.send('chat', { text: clean });
  }

  async leave(): Promise<void> {
    this.intentionalLeave = true;
    this.clearSavedReconnect();
    const r = this.room;
    this.room = null;
    this.roomCode = '';
    if (r) {
      await r.leave(true);
    }
  }
}
