import type { BoxObstacle, CircleObstacle, GeoCoords, LocalCoords } from './types.js';

const EARTH_RADIUS_M = 6_378_137;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizeAngle(angle: number): number {
  let result = angle % (Math.PI * 2);
  if (result > Math.PI) result -= Math.PI * 2;
  if (result < -Math.PI) result += Math.PI * 2;
  return result;
}

export function lerpAngle(from: number, to: number, t: number): number {
  const diff = normalizeAngle(to - from);
  return from + diff * clamp(t, 0, 1);
}

/**
 * Equirectangular local projection in metres around the campus origin.
 * +X = East, -Z = North (right-handed Three.js Y-up coordinate system).
 */
export function latLonToLocalMeters(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number
): LocalCoords {
  const latRad = originLat * DEG_TO_RAD;
  const x = (lon - originLon) * DEG_TO_RAD * Math.cos(latRad) * EARTH_RADIUS_M;
  const z = -(lat - originLat) * DEG_TO_RAD * EARTH_RADIUS_M;
  return { x: x === 0 ? 0 : x, z: z === 0 ? 0 : z };
}

export function localMetersToLatLon(
  x: number,
  z: number,
  originLat: number,
  originLon: number
): GeoCoords {
  const latRad = originLat * DEG_TO_RAD;
  const lat = originLat + (-z / EARTH_RADIUS_M) * RAD_TO_DEG;
  const lon = originLon + (x / (EARTH_RADIUS_M * Math.cos(latRad))) * RAD_TO_DEG;
  return { lat, lon };
}

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.hypot(dx, dz);
}

/**
 * Resolves a player circle against axis-aligned box obstacles, circular obstacles,
 * and square world bounds. Pure function shared by client prediction and server authority.
 */
export function resolvePlayerPosition(
  x: number,
  z: number,
  playerRadius: number,
  worldHalfSize: number,
  boxes: readonly BoxObstacle[],
  circles: readonly CircleObstacle[]
): LocalCoords {
  let px = clamp(x, -worldHalfSize + playerRadius, worldHalfSize - playerRadius);
  let pz = clamp(z, -worldHalfSize + playerRadius, worldHalfSize - playerRadius);

  for (let pass = 0; pass < 2; pass++) {
    for (const box of boxes) {
      const closestX = clamp(px, box.x - box.halfWidth, box.x + box.halfWidth);
      const closestZ = clamp(pz, box.z - box.halfDepth, box.z + box.halfDepth);
      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < playerRadius * playerRadius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = playerRadius - dist;
          px += (dx / dist) * push;
          pz += (dz / dist) * push;
        } else {
          const overlapX = box.halfWidth + playerRadius - Math.abs(px - box.x);
          const overlapZ = box.halfDepth + playerRadius - Math.abs(pz - box.z);
          if (overlapX < overlapZ) {
            px += px >= box.x ? overlapX : -overlapX;
          } else {
            pz += pz >= box.z ? overlapZ : -overlapZ;
          }
        }
      }
    }

    for (const circle of circles) {
      const minDist = circle.radius + playerRadius;
      const dx = px - circle.x;
      const dz = pz - circle.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-6) {
          const push = minDist - dist;
          px += (dx / dist) * push;
          pz += (dz / dist) * push;
        } else {
          px += minDist;
        }
      }
    }

    px = clamp(px, -worldHalfSize + playerRadius, worldHalfSize - playerRadius);
    pz = clamp(pz, -worldHalfSize + playerRadius, worldHalfSize - playerRadius);
  }

  return { x: px, z: pz };
}

export function getChunkCoord(value: number, chunkSize: number): number {
  return Math.floor(value / chunkSize);
}

export function getChunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function distToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

export function pointInFlatPolygon(px: number, pz: number, pts: readonly number[]): boolean {
  const count = pts.length >> 1;
  if (count < 3) return false;
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = pts[i * 2];
    const zi = pts[i * 2 + 1];
    const xj = pts[j * 2];
    const zj = pts[j * 2 + 1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface CharacterStepParams {
  x: number;
  z: number;
  yaw: number;
  /** +1 forward (W/Up), -1 backward (S/Down), 0 idle */
  forwardInput: number;
  /** +1 turn left (A/Left), -1 turn right (D/Right), 0 straight */
  turnInput: number;
  running: boolean;
  dt: number;
  walkSpeed: number;
  runSpeed: number;
  backwardSpeedFactor: number;
  turnSpeed: number;
}

export interface CharacterStepResult {
  nextX: number;
  nextZ: number;
  nextYaw: number;
  moving: boolean;
  turning: boolean;
}

/**
 * Computes character-relative movement where W/S move along the character's facing direction
 * (`+Z` forward in local rig space, rotated by `yaw`) and A/D rotate yaw left/right.
 */
export function computeCharacterRelativeStep(params: CharacterStepParams): CharacterStepResult {
  const {
    x,
    z,
    yaw,
    forwardInput,
    turnInput,
    running,
    dt,
    walkSpeed,
    runSpeed,
    backwardSpeedFactor,
    turnSpeed,
  } = params;

  const turning = turnInput !== 0;
  const moving = forwardInput !== 0;
  const nextYaw = normalizeAngle(yaw + turnInput * turnSpeed * dt);

  if (!moving) {
    return { nextX: x, nextZ: z, nextYaw, moving: false, turning };
  }

  const speed =
    forwardInput > 0
      ? running
        ? runSpeed
        : walkSpeed
      : -(running ? runSpeed * 0.85 : walkSpeed * backwardSpeedFactor);

  return {
    nextX: x + Math.sin(nextYaw) * speed * dt,
    nextZ: z + Math.cos(nextYaw) * speed * dt,
    nextYaw,
    moving: true,
    turning,
  };
}

