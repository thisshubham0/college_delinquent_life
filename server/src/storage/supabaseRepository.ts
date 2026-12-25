import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_AVATAR_CONFIG,
  STARTING_STATS,
  sanitizeAvatarConfig,
  sanitizeDisplayName,
  type AvatarConfig,
  type PlayerStats,
} from '@campus-life/shared';
import type {
  PlayerRepository,
  SavedPlayerRecord,
  TransactionRecord,
  VerifiedAuthUser,
} from './repository.js';

/**
 * Server-only Supabase repository using the service_role key.
 * NEVER expose SUPABASE_SERVICE_ROLE_KEY to the browser client.
 */
export class SupabasePlayerRepository implements PlayerRepository {
  readonly mode = 'online' as const;
  private readonly admin: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  async verifyAccessToken(token: string): Promise<VerifiedAuthUser | null> {
    if (!token) return null;
    const { data, error } = await this.admin.auth.getUser(token);
    if (error || !data.user) return null;
    const metaName =
      typeof data.user.user_metadata?.display_name === 'string'
        ? data.user.user_metadata.display_name
        : undefined;
    return {
      userId: data.user.id,
      displayName: metaName,
      email: data.user.email,
    };
  }

  async loadOrCreatePlayer(
    userId: string,
    fallbackName: string,
    defaultSpawn: { x: number; z: number; yaw: number }
  ): Promise<SavedPlayerRecord> {
    const cleanName = sanitizeDisplayName(fallbackName);

    const [{ data: profile }, { data: stateRow }, { data: invRows }, { data: questRows }] = await Promise.all([
      this.admin.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
      this.admin.from('player_state').select('*').eq('user_id', userId).maybeSingle(),
      this.admin.from('inventory').select('item_id, qty').eq('user_id', userId),
      this.admin.from('quest_progress').select('quest_id, status, score').eq('user_id', userId),
    ]);

    if (!profile) {
      await this.admin.from('profiles').upsert({ id: userId, display_name: cleanName });
    }

    if (!stateRow) {
      await this.admin.from('player_state').upsert({
        user_id: userId,
        x: defaultSpawn.x,
        y: 0,
        z: defaultSpawn.z,
        yaw: defaultSpawn.yaw,
        ...STARTING_STATS,
      });
    }

    const inventory: Record<string, number> = {};
    for (const row of invRows ?? []) {
      inventory[String(row.item_id)] = Number(row.qty);
    }

    const quests: SavedPlayerRecord['quests'] = {};
    for (const row of questRows ?? []) {
      const status = row.status as 'not_started' | 'in_progress' | 'completed';
      quests[String(row.quest_id)] = { status, score: Number(row.score) };
    }

    return {
      userId,
      displayName: sanitizeDisplayName(profile?.display_name ?? cleanName),
      x: stateRow ? Number(stateRow.x) : defaultSpawn.x,
      y: stateRow ? Number(stateRow.y) : 0,
      z: stateRow ? Number(stateRow.z) : defaultSpawn.z,
      yaw: stateRow ? Number(stateRow.yaw) : defaultSpawn.yaw,
      stats: {
        energy: stateRow ? Number(stateRow.energy) : STARTING_STATS.energy,
        hunger: stateRow ? Number(stateRow.hunger) : STARTING_STATS.hunger,
        money: stateRow ? Number(stateRow.money) : STARTING_STATS.money,
        attendance: stateRow ? Number(stateRow.attendance) : STARTING_STATS.attendance,
        xp: stateRow ? Number(stateRow.xp) : STARTING_STATS.xp,
      },
      inventory,
      quests,
      updatedAt: stateRow?.updated_at ?? new Date().toISOString(),
    };
  }

  async savePlayerState(
    userId: string,
    state: { x: number; y: number; z: number; yaw: number; stats: PlayerStats }
  ): Promise<void> {
    const { error } = await this.admin.from('player_state').upsert({
      user_id: userId,
      x: state.x,
      y: state.y,
      z: state.z,
      yaw: state.yaw,
      energy: state.stats.energy,
      hunger: state.stats.hunger,
      money: Math.round(state.stats.money),
      attendance: state.stats.attendance,
      xp: Math.round(state.stats.xp),
    });
    if (error) {
      console.error(`[Supabase] Failed saving player_state for ${userId}:`, error.message);
    }
  }

  async updateDisplayName(userId: string, displayName: string): Promise<string> {
    const clean = sanitizeDisplayName(displayName);
    const { error } = await this.admin
      .from('profiles')
      .upsert({ id: userId, display_name: clean });
    if (error) {
      console.error(`[Supabase] Failed updating display_name for ${userId}:`, error.message);
    }
    return clean;
  }

  async setInventoryItem(userId: string, itemId: string, qty: number): Promise<void> {
    if (qty <= 0) {
      const { error } = await this.admin
        .from('inventory')
        .delete()
        .eq('user_id', userId)
        .eq('item_id', itemId);
      if (error) console.error(`[Supabase] Failed deleting inventory ${itemId}:`, error.message);
      return;
    }
    const { error } = await this.admin
      .from('inventory')
      .upsert({ user_id: userId, item_id: itemId, qty }, { onConflict: 'user_id,item_id' });
    if (error) console.error(`[Supabase] Failed upserting inventory ${itemId}:`, error.message);
  }

  async saveQuestProgress(
    userId: string,
    questId: string,
    status: 'not_started' | 'in_progress' | 'completed',
    score: number
  ): Promise<void> {
    const { error } = await this.admin
      .from('quest_progress')
      .upsert({ user_id: userId, quest_id: questId, status, score }, { onConflict: 'user_id,quest_id' });
    if (error) console.error(`[Supabase] Failed saving quest_progress ${questId}:`, error.message);
  }

  async recordTransaction(tx: TransactionRecord): Promise<void> {
    const { error } = await this.admin.from('transactions').insert({
      user_id: tx.userId,
      kind: tx.kind,
      amount: Math.round(tx.amount),
      item_id: tx.itemId ?? null,
      note: tx.note ?? null,
    });
    if (error) console.error(`[Supabase] Failed recording transaction:`, error.message);
  }

  async loadAvatar(userId: string): Promise<AvatarConfig> {
    const { data, error } = await this.admin
      .from('avatars')
      .select('storage_path, skin_tone, hair_style, hair_color, outfit_id, alignment_json, consent_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) {
      return { ...DEFAULT_AVATAR_CONFIG, alignment: { ...DEFAULT_AVATAR_CONFIG.alignment } };
    }

    const clean = sanitizeAvatarConfig({
      storagePath: data.storage_path ?? null,
      skinTone: data.skin_tone,
      hairStyle: data.hair_style,
      hairColor: data.hair_color,
      outfitId: data.outfit_id,
      alignment: (data.alignment_json ?? {}) as AvatarConfig['alignment'],
      consentAt: data.consent_at ?? null,
      isPreset: !data.storage_path,
    });

    if (clean.storagePath) {
      clean.signedFaceUrl = await this.createAvatarSignedUrl(clean.storagePath, 300);
    }
    return clean;
  }

  async saveAvatar(userId: string, config: Partial<AvatarConfig>): Promise<AvatarConfig> {
    const clean = sanitizeAvatarConfig(config);
    // Strict ownership enforcement: a user can only point to their own folder <userId>/*
    if (clean.storagePath && !clean.storagePath.startsWith(`${userId}/`)) {
      clean.storagePath = null;
      clean.isPreset = true;
    }

    const { error } = await this.admin.from('avatars').upsert({
      user_id: userId,
      storage_path: clean.storagePath,
      skin_tone: clean.skinTone,
      hair_style: clean.hairStyle,
      hair_color: clean.hairColor,
      outfit_id: clean.outfitId,
      alignment_json: clean.alignment,
      consent_at: clean.consentAt,
    });

    if (error) {
      console.error(`[Supabase] Failed saving avatar for ${userId}:`, error.message);
    }

    if (clean.storagePath) {
      clean.signedFaceUrl = await this.createAvatarSignedUrl(clean.storagePath, 300);
    }
    return clean;
  }

  async deleteAvatar(userId: string): Promise<{ deletedStoragePath: string | null }> {
    const { data: existing } = await this.admin
      .from('avatars')
      .select('storage_path')
      .eq('user_id', userId)
      .maybeSingle();

    const deletedStoragePath = existing?.storage_path ?? null;

    // 1. Delete the private Supabase Storage object(s) if present
    if (deletedStoragePath) {
      const { error: storageErr } = await this.admin.storage
        .from('avatars')
        .remove([deletedStoragePath]);
      if (storageErr) {
        console.error(`[Supabase] Failed deleting storage object ${deletedStoragePath}:`, storageErr.message);
      }
    }

    // 2. Delete the saved avatars DB row
    const { error: rowErr } = await this.admin
      .from('avatars')
      .delete()
      .eq('user_id', userId);
    if (rowErr) {
      console.error(`[Supabase] Failed deleting avatars row for ${userId}:`, rowErr.message);
    }

    return { deletedStoragePath };
  }

  async createAvatarSignedUrl(storagePath: string, expiresInSeconds = 300): Promise<string | null> {
    if (!storagePath) return null;
    const { data, error } = await this.admin.storage
      .from('avatars')
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }
}
