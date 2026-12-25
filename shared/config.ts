/**
 * Single source of truth for Campus Life Bengaluru configuration.
 * Keep college query, radius, player cap, and shared physics constants here.
 */

export const COLLEGE_QUERY =
  'S-VYASA University Global City Campus, Sattva Global City, Mysore Road, Bengaluru 560059';

export const RADIUS_METERS = 5000;
export const MAX_PLAYERS = 4;

/**
 * Nominatim geocoding candidate retrieved from OpenStreetMap (way/1569181356).
 * Keep `confirmed: false` until the user explicitly confirms these coordinates
 * before running the Phase 2 Overpass map download script.
 */
export interface GeocodeCandidate {
  readonly query: string;
  readonly name: string;
  readonly displayName: string;
  readonly osmType: 'node' | 'way' | 'relation';
  readonly osmId: number;
  readonly lat: number;
  readonly lon: number;
  readonly mapUrl: string;
  readonly confirmed: boolean;
}

/**
 * User-confirmed S-VYASA University Global City Campus origin coordinates:
 * 12.91907° N, 77.50366° E (12° 55′ 9″ N, 77° 30′ 13″ E)
 */
export const COLLEGE_ORIGIN = {
  lat: 12.91907,
  lon: 77.50366,
} as const;

export const COLLEGE_LOCATION_CANDIDATE: GeocodeCandidate = {
  query: COLLEGE_QUERY,
  name: 'S-VYASA',
  displayName:
    'S-VYASA, Global Village Road, Sattva Global City, Pattanagere, Mylasandra, Bengaluru West City Corporation, Bengaluru, Bangalore South, Bengaluru Urban, Karnataka, 560098, India',
  osmType: 'way',
  osmId: 1569181356,
  lat: COLLEGE_ORIGIN.lat,
  lon: COLLEGE_ORIGIN.lon,
  mapUrl:
    'https://www.openstreetmap.org/?mlat=12.91907&mlon=77.50366#map=18/12.91907/77.50366',
  confirmed: true,
};

export const MAP_CONFIG = {
  chunkSizeMeters: 500,
  radiusMeters: RADIUS_METERS,
  detailRadiusMeters: 220, // Campus & hostel detailed tier
  mediumRadiusMeters: 1000, // Within 1 km medium tier
  activeLoadRadiusMeters: 1600, // Load chunks within this distance of player
  maxRenderedChunkRadius: 2100, // Unload/hide beyond this distance
  minSyntheticBuildingsPerUrbanChunk: 14,
} as const;

export const MOVEMENT_CONFIG = {
  walkSpeed: 5.4,
  runSpeed: 10.5,
  backwardSpeedFactor: 0.72,
  turnSpeed: 11.0,
  characterTurnSpeed: 2.55,
  playerRadius: 0.42,
  interactRadius: 2.6,
  worldHalfSize: RADIUS_METERS - 150,
  cameraDefaultDistance: 10.5,
  cameraMinDistance: 4.0,
  cameraMaxDistance: 28.0,
  cameraMinPitch: 0.14,
  cameraMaxPitch: 1.22,
  cameraHeightOffset: 1.5,
  cameraFollowYawRate: 5.5,
  cameraFollowPosRate: 8.2,
  cameraFollowTargetRate: 11.0,
} as const;

export const STARTING_STATS = {
  energy: 100,
  hunger: 82,
  money: 500, // In-game INR (₹) only
  attendance: 75,
  xp: 0,
} as const;

export const NETWORK_CONFIG = {
  defaultServerPort: 2567,
  defaultClientPort: 5173,
  roomCodeLength: 6,
  autosaveIntervalMs: 60_000,
} as const;

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
