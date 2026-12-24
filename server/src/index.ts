import express from 'express';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  NETWORK_CONFIG,
  ROOM_NAME,
  isValidRoomCode,
  type HealthResponse,
  type MapManifest,
  type RoomLookupResponse,
} from '@campus-life/shared';
import { CampusRoom, setServerFastTravel, type FastTravelLookup } from './rooms/CampusRoom.js';
import { lookupRoomByCode } from './rooms/roomRegistry.js';
import { createRepositoryFromEnv } from './storage/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? NETWORK_CONFIG.defaultServerPort);
const host = '0.0.0.0';
const repository = createRepositoryFromEnv();
const isOffline = repository.mode === 'offline';
const startedAt = Date.now();

function getLanAddresses(): string[] {
  const urls: string[] = [];
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(net.address);
      }
    }
  }
  return urls;
}

// Hydrate authoritative fast-travel targets from committed OSM manifest
function loadFastTravelManifest(): void {
  const candidates = [
    join(__dirname, '..', '..', 'client', 'dist', 'map', 'manifest.json'),
    join(__dirname, '..', '..', 'client', 'public', 'map', 'manifest.json'),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const manifest = JSON.parse(readFileSync(path, 'utf8')) as MapManifest;
      const lookup: Partial<FastTravelLookup> = {};
      for (const ft of manifest.fastTravel ?? []) {
        lookup[ft.id] = { x: ft.x, z: ft.z, yaw: ft.yaw };
      }
      setServerFastTravel(lookup);
      console.log(`[Campus Life Bengaluru] Loaded ${manifest.fastTravel.length} fast-travel points from manifest.`);
      return;
    } catch (err) {
      console.warn('[Campus Life Bengaluru] Failed reading manifest.json:', err);
    }
  }
}
loadFastTravelManifest();

const app = express();
app.use(express.json());

// CORS for LAN Vite dev server -> game server API & matchmaking
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/health', (_req, res) => {
  const payload: HealthResponse = {
    ok: true,
    service: 'campus-life-bengaluru',
    phase: 8,
    mode: isOffline ? 'offline' : 'online',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
  };
  res.json(payload);
});

// Resolve a 6-character room code to a Colyseus roomId with capacity feedback
app.get('/api/rooms/:code', (req, res) => {
  const raw = String(req.params.code ?? '');
  if (!isValidRoomCode(raw)) {
    const body: RoomLookupResponse = { ok: false, error: 'Room code must be 6 letters or numbers.' };
    res.status(400).json(body);
    return;
  }
  const entry = lookupRoomByCode(raw);
  if (!entry) {
    const body: RoomLookupResponse = { ok: false, error: `Room "${raw.toUpperCase()}" was not found.` };
    res.status(404).json(body);
    return;
  }
  const full = entry.clients >= entry.maxClients;
  const body: RoomLookupResponse = {
    ok: !full,
    roomCode: entry.roomCode,
    roomId: entry.roomId,
    clients: entry.clients,
    maxClients: entry.maxClients,
    full,
    ...(full ? { error: `Room ${entry.roomCode} is full (${entry.clients}/${entry.maxClients} players).` } : {}),
  };
  res.status(full ? 409 : 200).json(body);
});

const clientDistPath = join(__dirname, '..', '..', 'client', 'dist');
if (existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  // Express 5 wildcard syntax for SPA fallback
  app.get('/{*splat}', (req, res, next) => {
    if (
      req.path.startsWith('/health') ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/matchmake')
    ) {
      next();
      return;
    }
    res.sendFile(join(clientDistPath, 'index.html'));
  });
}

const httpServer = createServer(app);
const gameServer = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(CampusRoom),
  },
  transport: new WebSocketTransport({
    server: httpServer,
    pingInterval: 10_000,
    pingMaxRetries: 3,
  }),
  greet: false,
});

async function start(): Promise<void> {
  await gameServer.listen(port, host);
  const lanIps = getLanAddresses();
  console.log('\n[Campus Life Bengaluru] Server ready (Phase 8 · Production Ready)');
  console.log(`  Local:  http://localhost:${port}`);
  for (const ip of lanIps) {
    console.log(`  LAN:    http://${ip}:${port}`);
  }
  console.log(`  Health: http://localhost:${port}/health`);
  console.log(`  Mode:   ${isOffline ? 'OFFLINE (in-memory guest)' : 'ONLINE (Supabase)'}\n`);
}

start().catch((err) => {
  console.error('[Campus Life Bengaluru] Failed to start server:', err);
  process.exit(1);
});
