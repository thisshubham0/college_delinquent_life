import { CloseCode, Room, ServerError, type Client } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import {
  DAY_LENGTH_SECONDS,
  DEFAULT_AVATAR_CONFIG,
  MAP_CONFIG,
  MAX_PLAYERS,
  MOVEMENT_CONFIG,
  NETWORK_CONFIG,
  PLAYER_JACKET_COLORS,
  PROXIMITY_CHAT_RADIUS_METERS,
  SHOP_ITEMS,
  SHOPS,
  STARTING_GAME_HOUR,
  STARTING_STATS,
  buildAllCampusSeatNodes,
  clamp,
  getOutfitColors,
  isGenericOrEmailDisplayName,
  resolvePreferredDisplayName,
  sanitizeDisplayName,
  type AvatarConfig,
  type FastTravelPayload,
  type JoinRoomOptions,
  type MovePayload,
  type PlayerAction,
  type PlayerStats,
  type QuestProgressRecord,
  type SeatNode,
  type ShopDef,
} from '@campus-life/shared';
import { getRepository } from '../storage/index.js';
import { gradeMiniTaskSubmission, gradeQuizSubmission } from './quizService.js';
import { allocateRoomCode, removeRoomByCode, updateRoomClientCount } from './roomRegistry.js';

export const PlayerState = schema(
  {
    sessionId: t.string(),
    accountId: t.string(),
    displayName: t.string(),
    x: t.number().default(-145),
    y: t.number().default(0),
    z: t.number().default(70),
    yaw: t.number().default(Math.PI * 0.5),
    action: t.string().default('idle'),
    seatId: t.string().default(''),
    shirtColor: t.number().default(PLAYER_JACKET_COLORS[0]),
    connected: t.boolean().default(true),
    energy: t.number().default(STARTING_STATS.energy),
    hunger: t.number().default(STARTING_STATS.hunger),
    money: t.number().default(STARTING_STATS.money),
    attendance: t.number().default(STARTING_STATS.attendance),
    xp: t.number().default(STARTING_STATS.xp),
  },
  'PlayerState'
);

export const CampusState = schema(
  {
    roomCode: t.string().default(''),
    gameHour: t.number().default(STARTING_GAME_HOUR),
    players: t.map(PlayerState),
  },
  'CampusState'
);

const VALID_ACTIONS = new Set<PlayerAction>(['idle', 'walk', 'run', 'sit']);

export type FastTravelLookup = Record<FastTravelPayload['targetId'], { x: number; z: number; yaw: number }>;

let sharedFastTravel: FastTravelLookup = {
  college: { x: 0, z: 12, yaw: Math.PI },
  hostel: { x: -145, z: 70, yaw: Math.PI * 0.5 },
  'food-street': { x: -411, z: -479.7, yaw: 0 },
  'showroom-hub': { x: -646.6, z: -545.5, yaw: 0 },
};

let sharedSeats = new Map<string, SeatNode>(
  buildAllCampusSeatNodes(sharedFastTravel.college.x, sharedFastTravel.college.z).map((s) => [s.seatId, s])
);

export function setServerFastTravel(lookup: Partial<FastTravelLookup>): void {
  sharedFastTravel = { ...sharedFastTravel, ...lookup };
  sharedSeats = new Map<string, SeatNode>(
    buildAllCampusSeatNodes(sharedFastTravel.college.x, sharedFastTravel.college.z).map((s) => [s.seatId, s])
  );
}

interface AuthSessionInfo {
  userId: string;
  metadataDisplayName?: string;
  email?: string;
  isGuest: boolean;
}

export class CampusRoom extends Room<{ state: InstanceType<typeof CampusState> }> {
  override maxClients = MAX_PLAYERS;
  private roomCode = '';
  private slotCounter = 0;
  private readonly accountToSession = new Map<string, string>();
  private readonly lastMoveAt = new Map<string, number>();
  private readonly lastClassAt = new Map<string, number>();
  private readonly seatOwners = new Map<string, string>();
  private readonly inventories = new Map<string, Record<string, number>>();
  private readonly questProgress = new Map<string, Record<string, QuestProgressRecord>>();
  private readonly avatars = new Map<string, AvatarConfig>();
  private readonly dirtyPlayers = new Set<string>();
  private autosaveTimer: ReturnType<typeof setInterval> | null = null;
  private worldTickTimer: ReturnType<typeof setInterval> | null = null;

  override async onAuth(_client: Client, options?: JoinRoomOptions): Promise<AuthSessionInfo> {
    const repo = getRepository();
    if (repo.mode === 'online') {
      const token = options?.accessToken ?? '';
      const verified = await repo.verifyAccessToken(token);
      if (!verified) {
        throw new ServerError(401, 'Please sign in with your Supabase account first.');
      }
      return {
        userId: verified.userId,
        metadataDisplayName: verified.displayName,
        email: verified.email,
        isGuest: false,
      };
    }

    const rawAccount =
      typeof options?.accountId === 'string' && options.accountId.trim().length > 0
        ? options.accountId.trim().slice(0, 64)
        : `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      userId: rawAccount,
      metadataDisplayName: options?.displayName,
      isGuest: true,
    };
  }

  private getStats(p: InstanceType<typeof PlayerState>): PlayerStats {
    return {
      energy: p.energy,
      hunger: p.hunger,
      money: p.money,
      attendance: p.attendance,
      xp: p.xp,
    };
  }

  private async persistPlayer(sessionId: string): Promise<void> {
    const p = this.state.players.get(sessionId);
    if (!p) return;
    await getRepository().savePlayerState(p.accountId, {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      stats: this.getStats(p),
    });
    this.dirtyPlayers.delete(sessionId);
  }

  private async flushDirtyPlayers(): Promise<void> {
    if (this.dirtyPlayers.size === 0) return;
    const ids = [...this.dirtyPlayers];
    await Promise.all(ids.map((id) => this.persistPlayer(id)));
  }

  private sendInventory(client: Client): void {
    client.send('inventory_sync', { items: this.inventories.get(client.sessionId) ?? {} });
  }

  private sendQuestSync(client: Client): void {
    client.send('quest_sync', { quests: this.questProgress.get(client.sessionId) ?? {} });
  }

  private sendToast(client: Client, text: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    client.send('toast', { text, tone });
  }

  private releaseSeat(sessionId: string, moveToStand = false): void {
    const player = this.state.players.get(sessionId);
    let ownedSeatId = player?.seatId || '';
    if (!ownedSeatId) {
      for (const [sid, owner] of this.seatOwners) {
        if (owner === sessionId) {
          ownedSeatId = sid;
          break;
        }
      }
    }
    if (!ownedSeatId) return;

    if (this.seatOwners.get(ownedSeatId) === sessionId) {
      this.seatOwners.delete(ownedSeatId);
    }
    const seat = sharedSeats.get(ownedSeatId);
    if (player) {
      player.seatId = '';
      if (moveToStand && seat) {
        player.x = seat.standX;
        player.y = 0;
        player.z = seat.standZ;
        player.action = 'idle';
      } else if (player.action !== 'sit') {
        player.y = 0;
      }
    }
  }

  override onCreate(options?: { roomCode?: string }): void {
    this.setState(new CampusState());
    this.roomCode = allocateRoomCode(this.roomId, options?.roomCode);
    this.state.roomCode = this.roomCode;
    this.state.gameHour = STARTING_GAME_HOUR;
    void this.setMetadata({ roomCode: this.roomCode });

    // Autosave every 60 seconds (never every frame)
    this.autosaveTimer = setInterval(() => {
      void this.flushDirtyPlayers();
    }, NETWORK_CONFIG.autosaveIntervalMs);

    // Day/night clock + gentle authoritative hunger/energy tick (every 2 seconds)
    let statAccum = 0;
    this.worldTickTimer = setInterval(() => {
      const hoursPerTick = (24 / DAY_LENGTH_SECONDS) * 2;
      this.state.gameHour = (this.state.gameHour + hoursPerTick) % 24;

      statAccum += 2;
      if (statAccum >= 10) {
        statAccum = 0;
        this.state.players.forEach((p, sid) => {
          if (!p.connected) return;
          p.hunger = clamp(p.hunger - 0.35, 0, 100);
          p.energy = clamp(p.energy - (p.action === 'run' ? 0.55 : 0.16), 0, 100);
          this.dirtyPlayers.add(sid);
        });
      }
    }, 2000);

    // Authoritative movement updates
    this.onMessage('move', (client, payload: MovePayload) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload || typeof payload.x !== 'number' || typeof payload.z !== 'number') {
        return;
      }

      const now = Date.now();
      const prevTime = this.lastMoveAt.get(client.sessionId) ?? now - 50;
      const dtSec = clamp((now - prevTime) / 1000, 0.02, 1.0);
      this.lastMoveAt.set(client.sessionId, now);

      const maxStep = MOVEMENT_CONFIG.runSpeed * dtSec * 2.4 + 2.2;
      let nextX = Number.isFinite(payload.x) ? payload.x : player.x;
      let nextZ = Number.isFinite(payload.z) ? payload.z : player.z;
      const dx = nextX - player.x;
      const dz = nextZ - player.z;
      const dist = Math.hypot(dx, dz);

      if (dist > maxStep) {
        const scale = maxStep / dist;
        nextX = player.x + dx * scale;
        nextZ = player.z + dz * scale;
      }

      const maxR = MAP_CONFIG.radiusMeters - 120;
      const rOrigin = Math.hypot(nextX, nextZ);
      if (rOrigin > maxR) {
        nextX = (nextX / rOrigin) * maxR;
        nextZ = (nextZ / rOrigin) * maxR;
      }

      if (Math.abs(nextX - player.x) > 0.05 || Math.abs(nextZ - player.z) > 0.05) {
        this.dirtyPlayers.add(client.sessionId);
      }

      // Leaving a bench via walking frees the reserved seat node immediately
      if (player.seatId && (payload.action !== 'sit' || dist > 0.35)) {
        this.releaseSeat(client.sessionId, false);
      }

      player.x = nextX;
      player.z = nextZ;
      player.y =
        player.seatId && Number.isFinite(payload.y)
          ? clamp(payload.y as number, 0, 0.5)
          : 0;
      if (Number.isFinite(payload.yaw)) player.yaw = payload.yaw;
      if (VALID_ACTIONS.has(payload.action)) player.action = payload.action;
    });

    // Authoritative bench seating (one player per discrete seat node — never merge!)
    this.onMessage('sit_request', (client, payload: { seatId?: string; benchId?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;

      let chosen: SeatNode | null = null;
      if (payload?.seatId) {
        const direct = sharedSeats.get(payload.seatId);
        const owner = direct ? this.seatOwners.get(direct.seatId) : undefined;
        if (direct && (!owner || owner === client.sessionId)) {
          chosen = direct;
        }
      }
      if (!chosen) {
        const targetBenchId =
          payload?.benchId || (payload?.seatId ? sharedSeats.get(payload.seatId)?.benchId : undefined);
        for (const candidate of sharedSeats.values()) {
          if (targetBenchId && candidate.benchId !== targetBenchId) continue;
          const owner = this.seatOwners.get(candidate.seatId);
          if (!owner || owner === client.sessionId) {
            chosen = candidate;
            break;
          }
        }
      }

      if (!chosen) {
        const msg = 'All spots on this bench are currently occupied.';
        this.sendToast(client, msg, 'warn');
        client.send('seat_denied', { reason: msg });
        return;
      }

      this.releaseSeat(client.sessionId, false);
      this.seatOwners.set(chosen.seatId, client.sessionId);
      player.seatId = chosen.seatId;
      player.x = chosen.x;
      player.y = chosen.y;
      player.z = chosen.z;
      player.yaw = chosen.seatYaw;
      player.action = 'sit';
      this.lastMoveAt.set(client.sessionId, Date.now());
      client.send('seat_assigned', chosen);
    });

    this.onMessage('stand_up', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.releaseSeat(client.sessionId, true);
      this.lastMoveAt.set(client.sessionId, Date.now());
    });

    // Server-validated fast travel
    this.onMessage('fast_travel', (client, payload: FastTravelPayload) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload?.targetId) return;
      const dest = sharedFastTravel[payload.targetId];
      if (!dest) return;
      this.releaseSeat(client.sessionId, false);
      const offset = ((this.slotCounter - 1) % 4) * 0.8;
      const arriveDx = payload.targetId === 'showroom-hub' ? -8.0 : 0;
      const arriveDz = payload.targetId === 'showroom-hub' ? -4.5 : 0;
      const arriveYaw =
        payload.targetId === 'showroom-hub' || payload.targetId === 'food-street' ? Math.PI : dest.yaw;
      player.x = dest.x + arriveDx + offset;
      player.y = 0;
      player.z = dest.z + arriveDz;
      player.yaw = arriveYaw;
      player.action = 'idle';
      this.lastMoveAt.set(client.sessionId, Date.now());
      client.send('teleported', { x: player.x, z: player.z, yaw: player.yaw, targetId: payload.targetId });
      void this.persistPlayer(client.sessionId);
    });

    // Authoritative shop purchase
    this.onMessage('buy_item', async (client, payload: { shopId?: ShopDef['id']; itemId?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload?.shopId || !payload?.itemId) return;
      const shop = SHOPS[payload.shopId];
      const item = SHOP_ITEMS[payload.itemId];
      if (!shop || !item || !shop.itemIds.includes(item.id)) {
        this.sendToast(client, 'Item not available at this stall.', 'warn');
        return;
      }
      if (player.money < item.price) {
        this.sendToast(client, `Not enough ₹! Need ₹${item.price}, you have ₹${player.money}.`, 'warn');
        return;
      }

      player.money -= item.price;
      player.xp += item.xpGain;
      const inv = this.inventories.get(client.sessionId) ?? {};
      inv[item.id] = (inv[item.id] ?? 0) + 1;
      this.inventories.set(client.sessionId, inv);

      await Promise.all([
        getRepository().setInventoryItem(player.accountId, item.id, inv[item.id]),
        getRepository().recordTransaction({
          userId: player.accountId,
          kind: 'purchase',
          amount: -item.price,
          itemId: item.id,
          note: `Bought at ${shop.name}`,
        }),
        this.persistPlayer(client.sessionId),
      ]);

      this.sendInventory(client);
      this.sendToast(client, `Bought ${item.name} (-₹${item.price})! Open Bag (I) to enjoy.`, 'success');
    });

    // Authoritative item use / eat
    this.onMessage('use_item', async (client, payload: { itemId?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload?.itemId) return;
      const inv = this.inventories.get(client.sessionId) ?? {};
      const qty = inv[payload.itemId] ?? 0;
      const item = SHOP_ITEMS[payload.itemId];
      if (!item || qty <= 0) {
        this.sendToast(client, 'You do not have that item.', 'warn');
        return;
      }

      if (item.category === 'stationery') {
        player.xp += 10;
        this.sendToast(client, `Reviewed notes in ${item.name} (+10 XP)!`, 'success');
      } else {
        player.hunger = clamp(player.hunger + item.hungerGain, 0, 100);
        player.energy = clamp(player.energy + item.energyGain, 0, 100);
        this.sendToast(
          client,
          `Enjoyed ${item.name}! (+${item.hungerGain} hunger, +${item.energyGain} energy)`,
          'success'
        );
      }

      inv[item.id] = qty - 1;
      if (inv[item.id] <= 0) delete inv[item.id];
      this.inventories.set(client.sessionId, inv);

      await Promise.all([
        getRepository().setInventoryItem(player.accountId, item.id, inv[item.id] ?? 0),
        this.persistPlayer(client.sessionId),
      ]);
      this.sendInventory(client);
    });

    // Hostel bed rest
    this.onMessage('rest_bed', async (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.energy = 100;
      player.hunger = clamp(player.hunger - 4, 0, 100);
      await this.persistPlayer(client.sessionId);
      this.sendToast(client, 'Power nap complete! Energy restored to 100.', 'success');
    });

    // Attend class at S-VYASA Academic Block
    this.onMessage('attend_class', async (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const last = this.lastClassAt.get(client.sessionId) ?? 0;
      if (Date.now() - last < 15_000) {
        this.sendToast(client, 'Already checked in! Take a short break before next session.', 'warn');
        return;
      }
      this.lastClassAt.set(client.sessionId, Date.now());
      player.attendance = clamp(player.attendance + 5, 0, 100);
      player.xp += 25;
      player.energy = clamp(player.energy - 8, 0, 100);
      await Promise.all([
        getRepository().recordTransaction({
          userId: player.accountId,
          kind: 'reward',
          amount: 0,
          note: 'Attended S-VYASA class',
        }),
        this.persistPlayer(client.sessionId),
      ]);
      this.sendToast(client, 'Attendance marked! +5% attendance, +25 XP.', 'success');
    });

    // Authoritative faculty quiz submission (answers never leave the server)
    this.onMessage('submit_quiz', async (client, payload: { questId?: string; answers?: number[] }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof payload?.questId !== 'string' || !Array.isArray(payload.answers)) return;

      const quests = this.questProgress.get(client.sessionId) ?? {};
      const existing = quests[payload.questId];
      const result = gradeQuizSubmission(payload.questId, payload.answers, existing);
      if (!result) {
        this.sendToast(client, 'Unknown quiz.', 'warn');
        return;
      }

      const bestScore = Math.max(existing?.score ?? 0, result.score);
      const nextStatus: QuestProgressRecord['status'] =
        existing?.status === 'completed' || result.passed ? 'completed' : 'in_progress';
      quests[payload.questId] = { status: nextStatus, score: bestScore };
      this.questProgress.set(client.sessionId, quests);

      if (result.rewardXp > 0 || result.rewardMoney > 0 || result.rewardAttendance > 0) {
        player.xp += result.rewardXp;
        player.money += result.rewardMoney;
        player.attendance = clamp(player.attendance + result.rewardAttendance, 0, 100);
        await getRepository().recordTransaction({
          userId: player.accountId,
          kind: 'quiz',
          amount: result.rewardMoney,
          itemId: payload.questId,
          note: `Passed ${result.title} (${result.score}%)`,
        });
      }

      await Promise.all([
        getRepository().saveQuestProgress(player.accountId, payload.questId, nextStatus, bestScore),
        this.persistPlayer(client.sessionId),
      ]);

      client.send('quiz_result', result);
      this.sendQuestSync(client);
      this.sendToast(client, result.feedback, result.passed ? 'success' : 'warn');
    });

    // Authoritative mini-task submission (Web Dev, Java OOP, Hostel Check-In, Showroom Trivia)
    this.onMessage('submit_task', async (client, payload: { questId?: string; selectedIndex?: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof payload?.questId !== 'string' || typeof payload.selectedIndex !== 'number') return;

      const quests = this.questProgress.get(client.sessionId) ?? {};
      const existing = quests[payload.questId];
      const result = gradeMiniTaskSubmission(payload.questId, payload.selectedIndex, existing);
      if (!result) {
        this.sendToast(client, 'Unknown mini-task.', 'warn');
        return;
      }

      const bestScore = Math.max(existing?.score ?? 0, result.score);
      const nextStatus: QuestProgressRecord['status'] =
        existing?.status === 'completed' || result.passed ? 'completed' : 'in_progress';
      quests[payload.questId] = { status: nextStatus, score: bestScore };
      this.questProgress.set(client.sessionId, quests);

      if (result.rewardXp > 0 || result.rewardMoney > 0) {
        player.xp += result.rewardXp;
        player.money += result.rewardMoney;
        await getRepository().recordTransaction({
          userId: player.accountId,
          kind: 'reward',
          amount: result.rewardMoney,
          itemId: payload.questId,
          note: `Completed ${result.title}`,
        });
      }

      await Promise.all([
        getRepository().saveQuestProgress(player.accountId, payload.questId, nextStatus, bestScore),
        this.persistPlayer(client.sessionId),
      ]);

      client.send('quiz_result', result);
      this.sendQuestSync(client);
      this.sendToast(client, result.feedback, result.passed ? 'success' : 'warn');
    });

    // Persist dialogue progress (authoritative flag in quest_progress)
    this.onMessage('dialogue_step', async (client, payload: { npcId?: string; nodeId?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof payload?.npcId !== 'string' || typeof payload?.nodeId !== 'string') return;
      const questKey = `dialogue:${payload.npcId.slice(0, 32)}`;
      const quests = this.questProgress.get(client.sessionId) ?? {};
      if (quests[questKey]?.status !== 'completed') {
        quests[questKey] = { status: 'completed', score: 100 };
        this.questProgress.set(client.sessionId, quests);
        await getRepository().saveQuestProgress(player.accountId, questKey, 'completed', 100);
        this.sendQuestSync(client);
      }
    });

    // Authoritative display name update (persists to profiles.display_name and syncs via PlayerState)
    this.onMessage('set_display_name', async (client, payload: { displayName?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof payload?.displayName !== 'string') return;
      const cleanName = sanitizeDisplayName(payload.displayName);
      if (cleanName === player.displayName) return;
      await getRepository().updateDisplayName(player.accountId, cleanName);
      player.displayName = cleanName;
      this.sendToast(client, `Display name updated to ${cleanName}.`, 'success');
    });

    // Save custom avatar appearance & storage path (never raw camera frames!)
    this.onMessage('save_avatar', async (client, payload: Partial<AvatarConfig>) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload || typeof payload !== 'object') return;
      const savedAvatar = await getRepository().saveAvatar(player.accountId, payload);
      this.avatars.set(client.sessionId, savedAvatar);
      player.shirtColor = getOutfitColors(savedAvatar.outfitId).shirtHex;
      this.broadcast('avatar_sync', { sessionId: client.sessionId, avatar: savedAvatar });
      this.sendToast(
        client,
        savedAvatar.isPreset ? 'Preset character saved!' : 'Custom avatar saved!',
        'success'
      );
    });

    // Delete avatar: clears BOTH private Supabase storage object and DB row, resets to default preset
    this.onMessage('delete_avatar', async (client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      await getRepository().deleteAvatar(player.accountId);
      const reset: AvatarConfig = {
        ...DEFAULT_AVATAR_CONFIG,
        alignment: { ...DEFAULT_AVATAR_CONFIG.alignment },
      };
      this.avatars.set(client.sessionId, reset);
      player.shirtColor = getOutfitColors(reset.outfitId).shirtHex;
      this.broadcast('avatar_sync', { sessionId: client.sessionId, avatar: reset });
      this.sendToast(client, 'Your avatar and face texture were deleted. Reset to default preset.', 'info');
    });

    // Proximity text chat (only players within PROXIMITY_CHAT_RADIUS_METERS receive)
    this.onMessage('chat', (client, payload: { text?: string }) => {
      const sender = this.state.players.get(client.sessionId);
      const text = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 180) : '';
      if (!sender || !text) return;

      let nearbyCount = 0;
      for (const targetClient of this.clients) {
        const target = this.state.players.get(targetClient.sessionId);
        if (!target) continue;
        const dist = Math.hypot(target.x - sender.x, target.z - sender.z);
        if (targetClient.sessionId === client.sessionId || dist <= PROXIMITY_CHAT_RADIUS_METERS) {
          if (targetClient.sessionId !== client.sessionId) nearbyCount++;
          targetClient.send('chat', {
            sessionId: client.sessionId,
            displayName: sender.displayName,
            text,
            distanceMeters: Math.round(dist),
            timestamp: Date.now(),
          });
        }
      }

      if (nearbyCount === 0 && this.clients.length > 1) {
        this.sendToast(client, `No friends within ${PROXIMITY_CHAT_RADIUS_METERS} m heard that.`, 'info');
      }
    });

    console.log(
      `[CampusRoom] Created room ${this.roomCode} (${this.roomId}), max=${this.maxClients}, storage=${getRepository().mode}`
    );
  }

  override async onJoin(client: Client, options?: JoinRoomOptions, auth?: AuthSessionInfo): Promise<void> {
    const accountId = auth?.userId ?? options?.accountId ?? client.sessionId;
    const initialFallback = resolvePreferredDisplayName({
      requested: options?.displayName,
      authMetadata: auth?.metadataDisplayName,
      email: auth?.email,
    });

    // Duplicate login handling
    const existingSessionId = this.accountToSession.get(accountId);
    if (existingSessionId && existingSessionId !== client.sessionId) {
      const oldClient = this.clients.find((c) => c.sessionId === existingSessionId);
      await this.persistPlayer(existingSessionId);
      if (oldClient) {
        oldClient.send('duplicate_login', {
          message: 'Your account joined this room from another tab or device.',
        });
        oldClient.leave(CloseCode.CONSENTED, 'Duplicate login');
      }
      this.releaseSeat(existingSessionId, false);
      this.state.players.delete(existingSessionId);
      this.inventories.delete(existingSessionId);
      this.questProgress.delete(existingSessionId);
      this.avatars.delete(existingSessionId);
      this.lastMoveAt.delete(existingSessionId);
      this.dirtyPlayers.delete(existingSessionId);
    }

    // Spawn brand-new players inside their Hostel Room!
    const slot = this.slotCounter++;
    const baseSpawn = sharedFastTravel.hostel;
    const spreadAngle = (slot % 4) * (Math.PI * 0.5);
    const spreadDist = this.state.players.size === 0 ? 0 : 1.8;
    const defaultSpawn = {
      x: baseSpawn.x + Math.cos(spreadAngle) * spreadDist,
      z: baseSpawn.z + Math.sin(spreadAngle) * spreadDist,
      yaw: baseSpawn.yaw,
    };

    const [saved, savedAvatar] = await Promise.all([
      getRepository().loadOrCreatePlayer(accountId, initialFallback, defaultSpawn),
      getRepository().loadAvatar(accountId),
    ]);

    const displayName = resolvePreferredDisplayName({
      requested: options?.displayName,
      savedProfile: saved.displayName,
      authMetadata: auth?.metadataDisplayName,
      email: auth?.email,
    });
    if (
      displayName !== saved.displayName &&
      !isGenericOrEmailDisplayName(displayName, auth?.email)
    ) {
      await getRepository().updateDisplayName(accountId, displayName);
    }

    const p = new PlayerState();
    p.sessionId = client.sessionId;
    p.accountId = accountId;
    p.displayName = displayName;
    p.x = saved.x;
    p.y = saved.y;
    p.z = saved.z;
    p.yaw = saved.yaw;
    p.action = 'idle';
    p.shirtColor = savedAvatar.isPreset
      ? PLAYER_JACKET_COLORS[slot % PLAYER_JACKET_COLORS.length]
      : getOutfitColors(savedAvatar.outfitId).shirtHex;
    p.connected = true;
    p.energy = saved.stats.energy;
    p.hunger = saved.stats.hunger;
    p.money = saved.stats.money;
    p.attendance = saved.stats.attendance;
    p.xp = saved.stats.xp;

    this.inventories.set(client.sessionId, { ...saved.inventory });
    this.questProgress.set(client.sessionId, { ...saved.quests });
    this.avatars.set(client.sessionId, savedAvatar);
    this.state.players.set(client.sessionId, p);
    this.accountToSession.set(accountId, client.sessionId);
    this.lastMoveAt.set(client.sessionId, Date.now());
    updateRoomClientCount(this.roomCode, this.state.players.size);

    const initialTarget = Math.hypot(p.x - sharedFastTravel.hostel.x, p.z - sharedFastTravel.hostel.z) < 40
      ? ('hostel' as const)
      : ('college' as const);
    client.send('teleported', { x: p.x, z: p.z, yaw: p.yaw, targetId: initialTarget });
    this.sendInventory(client);
    this.sendQuestSync(client);

    // Send all existing players' avatars (including short-lived signed URLs) to the new joiner
    for (const [sid, av] of this.avatars) {
      client.send('avatar_sync', { sessionId: sid, avatar: av });
    }
    this.broadcast('avatar_sync', { sessionId: client.sessionId, avatar: savedAvatar }, { except: client });

    console.log(
      `[CampusRoom ${this.roomCode}] ${displayName} joined (${client.sessionId}) — ${this.state.players.size}/${this.maxClients}`
    );
  }

  override async onLeave(client: Client, code?: number): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    const consented = code === CloseCode.CONSENTED;
    if (!player) return;

    await this.persistPlayer(client.sessionId);

    if (!consented) {
      player.connected = false;
      console.log(`[CampusRoom ${this.roomCode}] ${player.displayName} dropped (code=${code}); awaiting reconnect (30s)…`);
      try {
        await this.allowReconnection(client, 30);
        player.connected = true;
        this.lastMoveAt.set(client.sessionId, Date.now());
        console.log(`[CampusRoom ${this.roomCode}] ${player.displayName} reconnected!`);
        return;
      } catch {
        console.log(`[CampusRoom ${this.roomCode}] ${player.displayName} reconnect window expired.`);
      }
    }

    this.releaseSeat(client.sessionId, false);
    if (this.accountToSession.get(player.accountId) === client.sessionId) {
      this.accountToSession.delete(player.accountId);
    }
    this.state.players.delete(client.sessionId);
    this.inventories.delete(client.sessionId);
    this.questProgress.delete(client.sessionId);
    this.avatars.delete(client.sessionId);
    this.lastMoveAt.delete(client.sessionId);
    this.lastClassAt.delete(client.sessionId);
    this.dirtyPlayers.delete(client.sessionId);
    updateRoomClientCount(this.roomCode, this.state.players.size);
    console.log(
      `[CampusRoom ${this.roomCode}] ${player.displayName} left — ${this.state.players.size}/${this.maxClients}`
    );
  }

  override async onDispose(): Promise<void> {
    if (this.autosaveTimer) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (this.worldTickTimer) {
      clearInterval(this.worldTickTimer);
      this.worldTickTimer = null;
    }
    await this.flushDirtyPlayers();
    removeRoomByCode(this.roomCode);
    console.log(`[CampusRoom] Disposed room ${this.roomCode} (${this.roomId})`);
  }
}
