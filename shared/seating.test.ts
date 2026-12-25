import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from './config.js';
import { computeCharacterRelativeStep, distance2D, resolvePlayerPosition } from './math.js';
import {
  CAMPUS_BENCH_DEFS,
  buildBenchSeatNodes,
  createBenchBoxCollider,
} from './seating.js';

describe('character-relative movement', () => {
  const base = {
    x: 0,
    z: 0,
    yaw: 0, // facing +Z
    running: false,
    dt: 0.1,
    walkSpeed: MOVEMENT_CONFIG.walkSpeed,
    runSpeed: MOVEMENT_CONFIG.runSpeed,
    backwardSpeedFactor: MOVEMENT_CONFIG.backwardSpeedFactor,
    turnSpeed: MOVEMENT_CONFIG.characterTurnSpeed,
  };

  it('moves forward along +Z when facing yaw=0 and pressing W', () => {
    const res = computeCharacterRelativeStep({ ...base, forwardInput: 1, turnInput: 0 });
    expect(res.nextX).toBeCloseTo(0, 5);
    expect(res.nextZ).toBeGreaterThan(0.5);
    expect(res.nextYaw).toBeCloseTo(0, 5);
    expect(res.moving).toBe(true);
  });

  it('moves backward along -Z while keeping facing direction on S', () => {
    const res = computeCharacterRelativeStep({ ...base, forwardInput: -1, turnInput: 0 });
    expect(res.nextX).toBeCloseTo(0, 5);
    expect(res.nextZ).toBeLessThan(-0.3);
    expect(res.nextYaw).toBeCloseTo(0, 5);
  });

  it('moves along +X when facing yaw=+PI/2 and pressing W', () => {
    const res = computeCharacterRelativeStep({
      ...base,
      yaw: Math.PI / 2,
      forwardInput: 1,
      turnInput: 0,
    });
    expect(res.nextX).toBeGreaterThan(0.5);
    expect(res.nextZ).toBeCloseTo(0, 5);
  });

  it('turns left (positive yaw) on A and right (negative yaw) on D', () => {
    const left = computeCharacterRelativeStep({ ...base, forwardInput: 0, turnInput: 1 });
    const right = computeCharacterRelativeStep({ ...base, forwardInput: 0, turnInput: -1 });
    expect(left.nextYaw).toBeGreaterThan(0);
    expect(right.nextYaw).toBeLessThan(0);
    expect(left.nextX).toBe(0);
    expect(left.nextZ).toBe(0);
    expect(left.moving).toBe(false);
    expect(left.turning).toBe(true);
  });
});

describe('bench seating nodes and box colliders', () => {
  it('spaces two seat spots far enough apart to prevent merging', () => {
    const west = CAMPUS_BENCH_DEFS[0];
    const seats = buildBenchSeatNodes(west, 0, 12);
    expect(seats).toHaveLength(2);
    const gap = distance2D(seats[0].x, seats[0].z, seats[1].x, seats[1].z);
    // Center-to-center distance must clear two player radii with breathing room
    expect(gap).toBeGreaterThan(MOVEMENT_CONFIG.playerRadius * 2 + 0.15);
    expect(seats[0].seatId).not.toBe(seats[1].seatId);
    expect(seats[0].seatYaw).toBe(west.yaw);
    // Horizontal thigh bottom (hip 0.44 - half-thickness 0.11 = 0.33) must sit flush on cushion top (0.6225)
    expect(seats[0].y + 0.33).toBeGreaterThanOrEqual(0.6225);
    expect(seats[0].y + 0.33).toBeLessThan(0.65);
  });

  it('rotates bench box collider tightly and keeps stand-up spots clear', () => {
    const west = CAMPUS_BENCH_DEFS[0];
    const bx = west.offsetX;
    const bz = 12 + west.offsetZ;
    const collider = createBenchBoxCollider(west.id, bx, bz, west.width, west.depth, west.yaw);

    // West bench is rotated 90 deg, so Z span is wide (~1.09) and X span is narrow (~0.34)
    expect(collider.halfDepth).toBeGreaterThan(1.0);
    expect(collider.halfWidth).toBeLessThan(0.4);

    // Walking straight into the bench center must be pushed outside the collider
    const pushed = resolvePlayerPosition(bx, bz, MOVEMENT_CONFIG.playerRadius, 500, [collider], []);
    expect(Math.abs(pushed.x - bx)).toBeGreaterThanOrEqual(collider.halfWidth + MOVEMENT_CONFIG.playerRadius - 0.01);

    // Stand-up position for every seat must be completely outside the collider
    const seats = buildBenchSeatNodes(west, 0, 12);
    for (const s of seats) {
      const resolved = resolvePlayerPosition(s.standX, s.standZ, MOVEMENT_CONFIG.playerRadius, 500, [collider], []);
      expect(distance2D(resolved.x, resolved.z, s.standX, s.standZ)).toBeLessThan(0.01);
    }
  });
});
