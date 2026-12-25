import { NETWORK_CONFIG } from './config.js';
import type { PlayerAction, PlayerStats } from './types.js';

export const ROOM_NAME = 'campus';
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = NETWORK_CONFIG.roomCodeLength): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, NETWORK_CONFIG.roomCodeLength);
}

export function isValidRoomCode(raw: string): boolean {
  const code = normalizeRoomCode(raw);
  return code.length === NETWORK_CONFIG.roomCodeLength;
}

export interface JoinRoomOptions {
  displayName: string;
  accountId: string;
  roomCode?: string;
  isGuest?: boolean;
  accessToken?: string;
}

export interface MovePayload {
  x: number;
  y?: number;
  z: number;
  yaw: number;
  action: PlayerAction;
  seq: number;
  seatId?: string;
}

export interface FastTravelPayload {
  targetId: 'college' | 'hostel' | 'food-street' | 'showroom-hub';
}

export interface RoomLookupResponse {
  ok: boolean;
  roomCode?: string;
  roomId?: string;
  clients?: number;
  maxClients?: number;
  full?: boolean;
  error?: string;
}

export interface RemotePlayerSnapshot {
  sessionId: string;
  accountId: string;
  displayName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  action: PlayerAction;
  seatId?: string;
  shirtColor: number;
  connected: boolean;
  stats: PlayerStats;
}

export const PLAYER_JACKET_COLORS = [
  0xc85a32, // Terracotta
  0x2d7a64, // Campus sage-teal
  0x35699e, // Bengaluru indigo-blue
  0xcf8c26, // Marigold amber
] as const;

export function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'Student';
}

export function isGenericOrEmailDisplayName(raw: string | undefined, email?: string): boolean {
  if (!raw) return true;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  if (lower === 'student') return true;
  if (email) {
    const prefix = email.split('@')[0]?.trim().toLowerCase();
    if (prefix && lower === prefix) return true;
  }
  return false;
}

/**
 * Deterministic display-name priority shared by client and server:
 * 1. Explicit custom requested name (ignoring empty/'Student'/email-prefix placeholders)
 * 2. Saved profile display name (ignoring placeholders)
 * 3. Auth metadata display name (ignoring placeholders)
 * 4. Non-empty requested/saved/metadata fallback (preserving legacy data if nothing custom exists)
 * 5. 'Student'
 */
export function resolvePreferredDisplayName(sources: {
  requested?: string;
  savedProfile?: string;
  authMetadata?: string;
  email?: string;
}): string {
  const { requested, savedProfile, authMetadata, email } = sources;
  for (const candidate of [requested, savedProfile, authMetadata]) {
    if (candidate && !isGenericOrEmailDisplayName(candidate, email)) {
      return sanitizeDisplayName(candidate);
    }
  }
  for (const fallback of [requested, savedProfile, authMetadata]) {
    if (fallback && fallback.trim().length > 0) {
      return sanitizeDisplayName(fallback);
    }
  }
  return 'Student';
}
