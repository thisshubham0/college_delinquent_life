import type { BoxObstacle } from './types.js';

export interface BenchDef {
  readonly id: string;
  readonly label: string;
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly seatsPerBench: number;
}

export interface SeatNode {
  readonly seatId: string;
  readonly benchId: string;
  readonly benchLabel: string;
  readonly slotIndex: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly seatYaw: number;
  readonly standX: number;
  readonly standZ: number;
}

/**
 * Shared bench definitions for the S-VYASA campus plaza.
 * Used by both client (3D meshes, box colliders, snap points) and server (authoritative occupancy).
 */
export const CAMPUS_BENCH_DEFS: readonly BenchDef[] = [
  {
    id: 'campus-bench-0',
    label: 'Campus West Bench',
    offsetX: -5.2,
    offsetZ: 0,
    yaw: Math.PI / 2,
    width: 2.1,
    depth: 0.6,
    seatsPerBench: 2,
  },
  {
    id: 'campus-bench-1',
    label: 'Campus East Bench',
    offsetX: 5.2,
    offsetZ: 0,
    yaw: -Math.PI / 2,
    width: 2.1,
    depth: 0.6,
    seatsPerBench: 2,
  },
] as const;

/**
 * Local seat height offset so horizontal seated thighs (hip 0.44 - thigh half-thickness 0.11 = 0.33)
 * rest flush on top of the bench cushion (plank top 0.59 + cushion 0.0325 = 0.6225 -> 0.295 + 0.33 = 0.625).
 */
export const BENCH_SEAT_PLAYER_Y = 0.295;
/** Local +Z offset on the seat plank so the player's back rests ahead of the backrest (-0.24). */
export const BENCH_SEAT_LOCAL_Z = 0.06;
/** Local +Z distance where players pop out cleanly outside the bench box collider when standing up. */
export const BENCH_STAND_LOCAL_Z = 1.0;

/**
 * Converts a local point on a bench (X = left/right along plank, Z = forward facing away from backrest)
 * into world XZ coordinates using Three.js Y-up rotation (`yaw = 0` faces `+Z`).
 */
export function benchLocalToWorld(
  benchX: number,
  benchZ: number,
  yaw: number,
  localX: number,
  localZ: number
): { x: number; z: number } {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: benchX + localX * cos + localZ * sin,
    z: benchZ - localX * sin + localZ * cos,
  };
}

/**
 * Builds a tight axis-aligned box collider covering a rotated bench footprint so players cannot walk through it.
 */
export function createBenchBoxCollider(
  id: string,
  benchX: number,
  benchZ: number,
  width: number,
  depth: number,
  yaw: number,
  label?: string,
  padding = 0.04
): BoxObstacle {
  const absCos = Math.abs(Math.cos(yaw));
  const absSin = Math.abs(Math.sin(yaw));
  const hw = width * 0.5;
  const hd = depth * 0.5;
  return {
    id,
    label,
    x: benchX,
    z: benchZ,
    halfWidth: absCos * hw + absSin * hd + padding,
    halfDepth: absSin * hw + absCos * hd + padding,
  };
}

/**
 * Computes evenly spaced discrete seating nodes along a bench so multiple friends never merge into one spot.
 * For a 2.1m bench with 2 seats, slots sit at localX = -0.52m and +0.52m (1.04m apart).
 */
export function buildBenchSeatNodes(def: BenchDef, plazaCenterX: number, plazaCenterZ: number): SeatNode[] {
  const benchX = plazaCenterX + def.offsetX;
  const benchZ = plazaCenterZ + def.offsetZ;
  const count = Math.max(1, def.seatsPerBench);
  const usableWidth = Math.max(0, def.width - 1.06);

  const nodes: SeatNode[] = [];
  for (let slot = 0; slot < count; slot++) {
    const localX =
      count === 1 ? 0 : -usableWidth * 0.5 + (usableWidth * slot) / (count - 1);
    const seatPos = benchLocalToWorld(benchX, benchZ, def.yaw, localX, BENCH_SEAT_LOCAL_Z);
    const standPos = benchLocalToWorld(benchX, benchZ, def.yaw, localX, BENCH_STAND_LOCAL_Z);

    nodes.push({
      seatId: `${def.id}-seat-${slot}`,
      benchId: def.id,
      benchLabel: def.label,
      slotIndex: slot,
      x: seatPos.x,
      y: BENCH_SEAT_PLAYER_Y,
      z: seatPos.z,
      seatYaw: def.yaw,
      standX: standPos.x,
      standZ: standPos.z,
    });
  }
  return nodes;
}

export function buildAllCampusSeatNodes(plazaCenterX: number, plazaCenterZ: number): SeatNode[] {
  return CAMPUS_BENCH_DEFS.flatMap((def) => buildBenchSeatNodes(def, plazaCenterX, plazaCenterZ));
}
