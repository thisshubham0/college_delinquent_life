import { MAX_PLAYERS, generateRoomCode, normalizeRoomCode } from '@campus-life/shared';

export interface ActiveRoomEntry {
  roomCode: string;
  roomId: string;
  clients: number;
  maxClients: number;
  createdAt: number;
}

const byCode = new Map<string, ActiveRoomEntry>();

export function allocateRoomCode(roomId: string, preferred?: string): string {
  if (preferred) {
    const clean = normalizeRoomCode(preferred);
    if (clean.length === 6 && !byCode.has(clean)) {
      byCode.set(clean, { roomCode: clean, roomId, clients: 0, maxClients: MAX_PLAYERS, createdAt: Date.now() });
      return clean;
    }
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    const code = generateRoomCode();
    if (!byCode.has(code)) {
      byCode.set(code, { roomCode: code, roomId, clients: 0, maxClients: MAX_PLAYERS, createdAt: Date.now() });
      return code;
    }
  }
  const fallback = roomId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, 'X');
  byCode.set(fallback, { roomCode: fallback, roomId, clients: 0, maxClients: MAX_PLAYERS, createdAt: Date.now() });
  return fallback;
}

export function updateRoomClientCount(roomCode: string, clients: number): void {
  const entry = byCode.get(roomCode);
  if (entry) entry.clients = clients;
}

export function removeRoomByCode(roomCode: string): void {
  byCode.delete(roomCode);
}

export function lookupRoomByCode(rawCode: string): ActiveRoomEntry | null {
  return byCode.get(normalizeRoomCode(rawCode)) ?? null;
}

export function listActiveRooms(): ActiveRoomEntry[] {
  return [...byCode.values()];
}
