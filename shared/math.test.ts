import { describe, expect, it } from 'vitest';
import {
  COLLEGE_LOCATION_CANDIDATE,
  COLLEGE_ORIGIN,
  COLLEGE_QUERY,
  MAX_PLAYERS,
  RADIUS_METERS,
  distToSegment2D,
  getChunkCoord,
  getChunkKey,
  latLonToLocalMeters,
  lerpAngle,
  localMetersToLatLon,
  pointInFlatPolygon,
  resolvePlayerPosition,
} from './index.js';

describe('shared config', () => {
  it('keeps core config constants accurate and confirmed', () => {
    expect(COLLEGE_QUERY).toContain('S-VYASA University Global City Campus');
    expect(RADIUS_METERS).toBe(5000);
    expect(MAX_PLAYERS).toBe(4);
    expect(COLLEGE_LOCATION_CANDIDATE.confirmed).toBe(true);
    expect(COLLEGE_ORIGIN.lat).toBeCloseTo(12.91907, 5);
    expect(COLLEGE_ORIGIN.lon).toBeCloseTo(77.50366, 5);
  });
});

describe('coordinate projection', () => {
  it('maps origin to (0, 0) and round-trips within centimetres', () => {
    const originLat = 12.91907;
    const originLon = 77.50366;
    expect(latLonToLocalMeters(originLat, originLon, originLat, originLon)).toEqual({ x: 0, z: 0 });

    const local = latLonToLocalMeters(originLat + 0.01, originLon + 0.01, originLat, originLon);
    expect(local.x).toBeGreaterThan(1000);
    expect(local.z).toBeLessThan(-1000); // North is -Z

    const geo = localMetersToLatLon(local.x, local.z, originLat, originLon);
    expect(geo.lat).toBeCloseTo(originLat + 0.01, 6);
    expect(geo.lon).toBeCloseTo(originLon + 0.01, 6);
  });
});

describe('lerpAngle', () => {
  it('takes the shortest path across -PI / PI seam', () => {
    const result = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(result)).toBeCloseTo(Math.PI, 4);
  });
});

describe('resolvePlayerPosition', () => {
  it('clamps to world bounds and pushes out of boxes and circles', () => {
    const boxes = [{ id: 'b', x: 0, z: 0, halfWidth: 2, halfDepth: 2 }];
    const circles = [{ id: 'c', x: 10, z: 0, radius: 1 }];

    const bounded = resolvePlayerPosition(999, -999, 0.5, 20, [], []);
    expect(bounded.x).toBe(19.5);
    expect(bounded.z).toBe(-19.5);

    const outsideBox = resolvePlayerPosition(2.1, 0, 0.5, 20, boxes, circles);
    expect(outsideBox.x).toBeCloseTo(2.5, 5);

    const outsideCircle = resolvePlayerPosition(10.8, 0, 0.5, 20, boxes, circles);
    expect(outsideCircle.x).toBeCloseTo(11.5, 5);
  });
});

describe('chunk and geometry helpers', () => {
  it('computes chunk keys and tests point-in-polygon and segment distance', () => {
    expect(getChunkCoord(0, 500)).toBe(0);
    expect(getChunkCoord(-1, 500)).toBe(-1);
    expect(getChunkCoord(500, 500)).toBe(1);
    expect(getChunkKey(-2, 3)).toBe('-2_3');

    const square = [-5, -5, 5, -5, 5, 5, -5, 5];
    expect(pointInFlatPolygon(0, 0, square)).toBe(true);
    expect(pointInFlatPolygon(6, 0, square)).toBe(false);
    expect(distToSegment2D(0, 3, -5, 0, 5, 0)).toBeCloseTo(3, 5);
  });
});
