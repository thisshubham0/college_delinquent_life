import {
  DEFAULT_AVATAR_CONFIG,
  STARTING_STATS,
  sanitizeAvatarConfig,
  sanitizeDisplayName,
  type AvatarConfig,
  type PlayerStats,
} from '@campus-life/shared';

export interface SavedPlayerRecord {
  userId: string;
  displayName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  stats: PlayerStats;
  inventory: Record<string, number>;
  quests: Record<string, { status: 'not_started' | 'in_progress' | 'completed'; score: number }>;
  updatedAt: string;
}

export interface TransactionRecord {
  userId: string;
  kind: 'purchase' | 'reward' | 'quiz' | 'stipend' | 'refund';
  amount: number;
  itemId?: string;
  note?: string;
}

export interface VerifiedAuthUser {
  userId: string;
  displayName?: string;
  email?: string;
}

export interface PlayerRepository {
  readonly mode: 'offline' | 'online';
  verifyAccessToken(token: string): Promise<VerifiedAuthUser | null>;
  loadOrCreatePlayer(userId: string, fallbackName: string, defaultSpawn: { x: number; z: number; yaw: number }): Promise<SavedPlayerRecord>;
  savePlayerState(userId: string, state: { x: number; y: number; z: number; yaw: number; stats: PlayerStats }): Promise<void>;
  updateDisplayName(userId: string, displayName: string): Promise<string>;
  setInventoryItem(userId: string, itemId: string, qty: number): Promise<void>;
  saveQuestProgress(userId: string, questId: string, status: 'not_started' | 'in_progress' | 'completed', score: number): Promise<void>;
  recordTransaction(tx: TransactionRecord): Promise<void>;
  loadAvatar(userId: string): Promise<AvatarConfig>;
  saveAvatar(userId: string, config: Partial<AvatarConfig>): Promise<AvatarConfig>;
  deleteAvatar(userId: string): Promise<{ deletedStoragePath: string | null }>;
  createAvatarSignedUrl(storagePath: string, expiresInSeconds?: number): Promise<string | null>;
}

/**
 * In-memory repository used when OFFLINE=true (LAN guest mode without Supabase).
 */
export class InMemoryPlayerRepository implements PlayerRepository {
  readonly mode = 'offline' as const;
  private readonly records = new Map<string, SavedPlayerRecord>();
  private readonly avatars = new Map<string, AvatarConfig>();
  private readonly transactions: Array<TransactionRecord & { createdAt: string }> = [];

  async verifyAccessToken(_token: string): Promise<VerifiedAuthUser | null> {
    return null;
  }

  async loadOrCreatePlayer(
    userId: string,
    fallbackName: string,
    defaultSpawn: { x: number; z: number; yaw: number }
  ): Promise<SavedPlayerRecord> {
    const existing = this.records.get(userId);
    if (existing) {
      return structuredClone(existing);
    }
    const created: SavedPlayerRecord = {
      userId,
      displayName: sanitizeDisplayName(fallbackName),
      x: defaultSpawn.x,
      y: 0,
      z: defaultSpawn.z,
      yaw: defaultSpawn.yaw,
      stats: { ...STARTING_STATS },
      inventory: {},
      quests: {},
      updatedAt: new Date().toISOString(),
    };
    this.records.set(userId, created);
    return structuredClone(created);
  }

  async savePlayerState(
    userId: string,
    state: { x: number; y: number; z: number; yaw: number; stats: PlayerStats }
  ): Promise<void> {
    const rec = this.records.get(userId);
    if (!rec) return;
    rec.x = state.x;
    rec.y = state.y;
    rec.z = state.z;
    rec.yaw = state.yaw;
    rec.stats = { ...state.stats };
    rec.updatedAt = new Date().toISOString();
  }

  async updateDisplayName(userId: string, displayName: string): Promise<string> {
    const clean = sanitizeDisplayName(displayName);
    const rec = this.records.get(userId);
    if (rec) {
      rec.displayName = clean;
      rec.updatedAt = new Date().toISOString();
    }
    return clean;
  }

  async setInventoryItem(userId: string, itemId: string, qty: number): Promise<void> {
    const rec = this.records.get(userId);
    if (!rec) return;
    if (qty <= 0) {
      delete rec.inventory[itemId];
    } else {
      rec.inventory[itemId] = qty;
    }
    rec.updatedAt = new Date().toISOString();
  }

  async saveQuestProgress(
    userId: string,
    questId: string,
    status: 'not_started' | 'in_progress' | 'completed',
    score: number
  ): Promise<void> {
    const rec = this.records.get(userId);
    if (!rec) return;
    rec.quests[questId] = { status, score };
    rec.updatedAt = new Date().toISOString();
  }

  async recordTransaction(tx: TransactionRecord): Promise<void> {
    this.transactions.push({ ...tx, createdAt: new Date().toISOString() });
  }

  async loadAvatar(userId: string): Promise<AvatarConfig> {
    const found = this.avatars.get(userId);
    return found
      ? structuredClone(found)
      : { ...DEFAULT_AVATAR_CONFIG, alignment: { ...DEFAULT_AVATAR_CONFIG.alignment } };
  }

  async saveAvatar(userId: string, config: Partial<AvatarConfig>): Promise<AvatarConfig> {
    const clean = sanitizeAvatarConfig(config);
    // Ensure storagePath (if provided) belongs to this user's namespace
    if (clean.storagePath && !clean.storagePath.startsWith(`${userId}/`)) {
      clean.storagePath = null;
      clean.isPreset = true;
    }
    this.avatars.set(userId, clean);
    return structuredClone(clean);
  }

  async deleteAvatar(userId: string): Promise<{ deletedStoragePath: string | null }> {
    const existing = this.avatars.get(userId);
    const deletedStoragePath = existing?.storagePath ?? null;
    this.avatars.delete(userId);
    return { deletedStoragePath };
  }

  async createAvatarSignedUrl(_storagePath: string, _expiresInSeconds = 300): Promise<string | null> {
    return null;
  }

  getTransactionCount(): number {
    return this.transactions.length;
  }
}
