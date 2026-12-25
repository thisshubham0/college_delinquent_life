export type PlayerAction = 'idle' | 'walk' | 'run' | 'sit';

export interface PlayerStats {
  energy: number;
  hunger: number;
  money: number;
  attendance: number;
  xp: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoxObstacle {
  id: string;
  label?: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
}

export interface CircleObstacle {
  id: string;
  label?: string;
  x: number;
  z: number;
  radius: number;
}

export interface InteractableDef {
  id: string;
  kind: 'seat' | 'info' | 'stall' | 'door' | 'shop' | 'bed' | 'car' | 'class' | 'npc';
  label: string;
  prompt: string;
  x: number;
  y: number;
  z: number;
  seatYaw?: number;
  benchId?: string;
  standX?: number;
  standZ?: number;
  description?: string;
  refId?: string;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  phase: number;
  mode: 'offline' | 'online';
  uptimeSeconds: number;
  timestamp: string;
}

export interface LocalCoords {
  x: number;
  z: number;
}

export interface GeoCoords {
  lat: number;
  lon: number;
}
