import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CAMPUS_BENCH_DEFS,
  MAP_CONFIG,
  buildBenchSeatNodes,
  clamp,
  createBenchBoxCollider,
  getChunkCoord,
  getChunkKey,
  pointInFlatPolygon,
  resolvePlayerPosition,
  type BoxObstacle,
  type BuildingKind,
  type FastTravelPoint,
  type FlatCoords,
  type InteractableDef,
  type LanduseKind,
  type MapBuilding,
  type MapChunkData,
  type MapManifest,
  type MapRoad,
  type RoadClass,
  type SeatNode,
} from '@campus-life/shared';

import {
  SHOWROOM_DECK_OFFSET_Z,
  SHOWROOM_OFFSET_X,
  SHOWROOM_OFFSET_Z,
  buildCampusLandmarks,
} from './landmarks.js';
import { buildNpcs, type NpcWorldInstance } from '../entities/npcs.js';

interface LoadedChunk {
  key: string;
  data: MapChunkData;
  group: THREE.Group;
  disposables: Array<THREE.BufferGeometry | THREE.Material>;
}

const BUILDING_COLORS: Record<BuildingKind, number[]> = {
  campus: [0xe8dac4, 0xf2e8d8, 0xd8c3a5],
  hostel: [0xdde6de, 0xe8e0d0],
  commercial: [0xb9c8d2, 0xcbd5db, 0xa8bac7],
  retail: [0xeccaa0, 0xe6b88e],
  residential: [0xe6d5c1, 0xdcc7b1, 0xece0d2, 0xd9bfa8],
  industrial: [0xc8c3bc, 0xbab4ad],
  civic: [0xe2d4c2, 0xd5c4ae],
  generic: [0xddd2c2, 0xd3c7b8, 0xe4dacb],
};

const ROOF_COLORS: Record<BuildingKind, number> = {
  campus: 0xb85635,
  hostel: 0x3b6e5c,
  commercial: 0x5c7382,
  retail: 0xc27a38,
  residential: 0xb89678,
  industrial: 0x7d7872,
  civic: 0x9c6548,
  generic: 0xa69888,
};

const ROAD_COLORS: Record<RoadClass, number> = {
  motorway: 0x3b4046,
  trunk: 0x41464d,
  primary: 0x474d54,
  secondary: 0x50565e,
  tertiary: 0x5d6269,
  residential: 0x6f7378,
  service: 0x8a8780,
  footway: 0xc9beab,
};

const ROAD_ELEVATION: Record<RoadClass, number> = {
  motorway: 0.14,
  trunk: 0.13,
  primary: 0.12,
  secondary: 0.11,
  tertiary: 0.1,
  residential: 0.09,
  service: 0.08,
  footway: 0.07,
};

const AREA_COLORS: Record<LanduseKind, number> = {
  water: 0x5c9ec2,
  park: 0x6fa159,
  forest: 0x558447,
  campus: 0xaab882,
  commercial: 0xcfc9bc,
  residential: 0xb7b99a,
};

const AREA_ELEVATION: Record<LanduseKind, number> = {
  water: 0.03,
  park: 0.04,
  forest: 0.04,
  campus: 0.025,
  commercial: 0.015,
  residential: 0.01,
};

function createSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(2600, 24, 16);
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 16;
  skyCanvas.height = 256;
  const ctx = skyCanvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#4482bf');
    grad.addColorStop(0.36, '#8fc0e6');
    grad.addColorStop(0.54, '#e4e7e2');
    grad.addColorStop(0.68, '#d8d6cb');
    grad.addColorStop(1.0, '#b9c6b0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);
  }
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
}

function hashNum(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Ensures non-indexed geometry with position + normal + color so mergeGeometries never fails. */
function normalizeForMerge(geo: THREE.BufferGeometry, hexColor: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  // Remove UVs if inconsistent across mixed shapes
  if (g.getAttribute('uv')) {
    g.deleteAttribute('uv');
  }
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function flatToShape(pts: FlatCoords): THREE.Shape | null {
  const count = pts.length >> 1;
  if (count < 3) return null;
  // Build in (x, -z) plane because rotateX(-PI/2) maps local +Y -> world -Z!
  const shape = new THREE.Shape();
  shape.moveTo(pts[0], -pts[1]);
  for (let i = 1; i < count; i++) {
    shape.lineTo(pts[i * 2], -pts[i * 2 + 1]);
  }
  shape.closePath();
  return shape;
}

function buildRoadRibbonGeometry(road: MapRoad): THREE.BufferGeometry | null {
  const pts = road.pts;
  const count = pts.length >> 1;
  if (count < 2) return null;

  const halfW = road.w * 0.5;
  const y = ROAD_ELEVATION[road.cls];
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const x = pts[i * 2];
    const z = pts[i * 2 + 1];

    let dx = 0;
    let dz = 0;
    if (i < count - 1) {
      dx += pts[(i + 1) * 2] - x;
      dz += pts[(i + 1) * 2 + 1] - z;
    }
    if (i > 0) {
      dx += x - pts[(i - 1) * 2];
      dz += z - pts[(i - 1) * 2 + 1];
    }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    positions.push(x + nx * halfW, y, z + nz * halfW);
    positions.push(x - nx * halfW, y, z - nz * halfW);

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildingBbox(b: MapBuilding): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < b.pts.length; i += 2) {
    const x = b.pts[i];
    const z = b.pts[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

function buildLandmarkMarker(
  color: number,
  x: number,
  z: number,
  height = 16,
  innerRadius = 2.6,
  outerRadius = 3.25
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(innerRadius, outerRadius, 32),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.2;
  g.add(ring);

  // Subtle translucent light beam rising well above the player (no solid pole clipping)
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.5, height - 4, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 4.2 + (height - 4) * 0.5;
  g.add(beam);

  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.5, 0),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4, roughness: 0.25 })
  );
  diamond.position.y = height + 1.8;
  g.add(diamond);

  return g;
}

export class OsmWorld {
  readonly group = new THREE.Group();
  readonly skyDome: THREE.Mesh;
  readonly interactables: InteractableDef[] = [];
  readonly boxObstacles: BoxObstacle[] = [];
  readonly seatNodes: SeatNode[] = [];
  readonly glowMaterials: THREE.MeshStandardMaterial[] = [];
  private npcInstances: NpcWorldInstance[] = [];
  manifest: MapManifest | null = null;

  private readonly chunkMetaMap = new Map<string, { dist: number; tier: 'detail' | 'medium' | 'low' }>();
  private readonly chunkCache = new Map<string, MapChunkData>();
  private readonly loadedChunks = new Map<string, LoadedChunk>();
  private readonly inflightKeys = new Set<string>();
  private readonly sharedBuildingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
  });
  private readonly sharedRoadMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  private readonly sharedAreaMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  private readonly landmarkGroup = new THREE.Group();

  constructor() {
    this.skyDome = createSkyDome();

    // Base Bengaluru plateau ground disc
    const baseGround = new THREE.Mesh(
      new THREE.CircleGeometry(MAP_CONFIG.radiusMeters + 600, 48),
      new THREE.MeshStandardMaterial({ color: 0x8ea36f, roughness: 1, metalness: 0 })
    );
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.y = -0.05;
    baseGround.receiveShadow = true;
    this.group.add(baseGround);

    this.group.add(this.landmarkGroup);
  }

  async loadManifest(): Promise<MapManifest> {
    const res = await fetch('/map/manifest.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Failed to load /map/manifest.json (${res.status})`);
    }
    const manifest = (await res.json()) as MapManifest;
    this.manifest = manifest;
    for (const meta of manifest.chunks) {
      this.chunkMetaMap.set(meta.key, { dist: meta.dist, tier: meta.tier });
    }

    // Add landmark beacons & interactables for fast-travel destinations
    const markerColors: Record<FastTravelPoint['id'], number> = {
      college: 0xc85a32,
      hostel: 0x3b6e5c,
      'food-street': 0xd98a2b,
      'showroom-hub': 0x3c76a8,
    };

    for (const ft of manifest.fastTravel) {
      const isShowroom = ft.id === 'showroom-hub';
      const markerX = isShowroom ? ft.x + SHOWROOM_OFFSET_X : ft.x;
      const markerZ = isShowroom ? ft.z + SHOWROOM_OFFSET_Z + SHOWROOM_DECK_OFFSET_Z : ft.z;
      const innerR = isShowroom ? 2.9 : 2.6;
      const outerR = isShowroom ? 3.5 : 3.25;
      this.landmarkGroup.add(
        buildLandmarkMarker(markerColors[ft.id], markerX, markerZ, ft.id === 'college' ? 16 : 22, innerR, outerR)
      );
      this.interactables.push({
        id: `ft-board-${ft.id}`,
        kind: 'info',
        label: ft.label,
        prompt: `Info: ${ft.label}`,
        x: markerX,
        y: 0,
        z: markerZ,
        description: `${ft.subtitle}. Coordinates mapped from OpenStreetMap around S-VYASA (${manifest.origin.lat}, ${manifest.origin.lon}).`,
      });
    }

    // Add a couple of welcoming campus benches at the college plaza
    const college = manifest.fastTravel.find((f) => f.id === 'college');
    if (college) {
      this.buildCampusPlaza(college.x, college.z);
    }

    // Add Phase 5 walk-in setpieces (Hostel Room 204, Canteen, Food Street stalls, Car Showroom)
    const landmarks = buildCampusLandmarks(manifest.fastTravel);
    this.landmarkGroup.add(landmarks.group);
    this.interactables.push(...landmarks.interactables);
    this.glowMaterials.push(...landmarks.glowMaterials);

    // Add Phase 6 data-driven NPCs (generic stylized avatars)
    const npcs = buildNpcs(manifest.fastTravel);
    this.landmarkGroup.add(npcs.group);
    this.interactables.push(...npcs.interactables);
    this.npcInstances = npcs.instances;

    return manifest;
  }

  updateNpcs(dt: number): void {
    for (const inst of this.npcInstances) {
      inst.rig.updateAnimation('idle', dt);
    }
  }

  private buildCampusPlaza(cx: number, cz: number): void {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.8 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xd9c2a3, roughness: 0.92 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x383d3f, roughness: 0.5, metalness: 0.45 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe2d6c3, roughness: 0.9 });

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 0.16, 12), stoneMat);
    pad.position.set(cx, 0.04, cz);
    pad.receiveShadow = true;
    this.landmarkGroup.add(pad);

    for (const def of CAMPUS_BENCH_DEFS) {
      const benchX = cx + def.offsetX;
      const benchZ = cz + def.offsetZ;

      const bench = new THREE.Group();
      bench.position.set(benchX, 0.08, benchZ);
      bench.rotation.y = def.yaw;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.1, def.depth), woodMat);
      seat.position.y = 0.46;
      seat.castShadow = true;
      seat.receiveShadow = true;
      const back = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.42, 0.08), woodMat);
      back.position.set(0, 0.74, -0.24);
      back.castShadow = true;
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.5), ironMat);
      legL.position.set(-0.82, 0.23, 0);
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.5), ironMat);
      legR.position.set(0.82, 0.23, 0);
      bench.add(seat, back, legL, legR);

      // Visual seat cushion markers indicating the exact discrete snap spots on each bench
      const usableWidth = Math.max(0, def.width - 1.06);
      for (let slot = 0; slot < def.seatsPerBench; slot++) {
        const localX =
          def.seatsPerBench === 1
            ? 0
            : -usableWidth * 0.5 + (usableWidth * slot) / (def.seatsPerBench - 1);
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.035, 0.42), cushionMat);
        cushion.position.set(localX, 0.525, 0.05);
        cushion.receiveShadow = true;
        bench.add(cushion);
      }

      this.landmarkGroup.add(bench);

      // Solid rotated box collider so characters cannot walk through the bench
      this.boxObstacles.push(
        createBenchBoxCollider(def.id, benchX, benchZ, def.width, def.depth, def.yaw, def.label)
      );

      // Register discrete non-overlapping seating nodes
      const nodes = buildBenchSeatNodes(def, cx, cz);
      for (const node of nodes) {
        this.seatNodes.push(node);
        this.interactables.push({
          id: node.seatId,
          benchId: node.benchId,
          kind: 'seat',
          label: node.benchLabel,
          prompt: `Sit on ${node.benchLabel} (Spot ${node.slotIndex + 1})`,
          x: node.x,
          y: node.y,
          z: node.z,
          seatYaw: node.seatYaw,
          standX: node.standX,
          standZ: node.standZ,
        });
      }
    }
  }

  getLoadedChunks(): IterableIterator<LoadedChunk> {
    return this.loadedChunks.values();
  }

  getLoadedChunkCount(): number {
    return this.loadedChunks.size;
  }

  async preloadAround(x: number, z: number): Promise<void> {
    this.updateAround(x, z);
    // Wait briefly for the immediate 3x3 chunks so teleports feel instant
    const cx = getChunkCoord(x, MAP_CONFIG.chunkSizeMeters);
    const cz = getChunkCoord(z, MAP_CONFIG.chunkSizeMeters);
    const tasks: Promise<void>[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = getChunkKey(cx + dx, cz + dz);
        if (this.chunkMetaMap.has(key) && !this.loadedChunks.has(key)) {
          tasks.push(this.fetchAndBuildChunk(key));
        }
      }
    }
    await Promise.all(tasks);
  }

  updateAround(playerX: number, playerZ: number): void {
    if (!this.manifest) return;
    const cs = this.manifest.chunkSizeMeters;
    const pcx = getChunkCoord(playerX, cs);
    const pcz = getChunkCoord(playerZ, cs);
    const loadChunks = Math.ceil(MAP_CONFIG.activeLoadRadiusMeters / cs);
    const unloadDist = MAP_CONFIG.maxRenderedChunkRadius;

    // Schedule missing chunks near player (capped at 6 concurrent requests)
    for (let dz = -loadChunks; dz <= loadChunks; dz++) {
      for (let dx = -loadChunks; dx <= loadChunks; dx++) {
        if (this.inflightKeys.size >= 6) break;
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = getChunkKey(cx, cz);
        if (!this.chunkMetaMap.has(key) || this.loadedChunks.has(key) || this.inflightKeys.has(key)) continue;
        const dist = Math.hypot((cx + 0.5) * cs - playerX, (cz + 0.5) * cs - playerZ);
        if (dist <= MAP_CONFIG.activeLoadRadiusMeters) {
          void this.fetchAndBuildChunk(key);
        }
      }
      if (this.inflightKeys.size >= 6) break;
    }

    // Unload distant chunks to keep FPS steady on laptops/MacBooks
    for (const [key, loaded] of this.loadedChunks) {
      const centerX = (loaded.data.cx + 0.5) * cs;
      const centerZ = (loaded.data.cz + 0.5) * cs;
      if (Math.hypot(centerX - playerX, centerZ - playerZ) > unloadDist) {
        this.group.remove(loaded.group);
        for (const d of loaded.disposables) d.dispose();
        this.loadedChunks.delete(key);
      }
    }
  }

  private async fetchAndBuildChunk(key: string): Promise<void> {
    if (this.inflightKeys.has(key) || this.loadedChunks.has(key)) return;
    this.inflightKeys.add(key);
    try {
      let data = this.chunkCache.get(key);
      if (!data) {
        const res = await fetch(`/map/chunks/chunk_${key}.json`);
        if (!res.ok) return;
        data = (await res.json()) as MapChunkData;
        this.chunkCache.set(key, data);
      }
      if (this.loadedChunks.has(key)) return;
      const built = this.buildChunkGroup(data);
      this.loadedChunks.set(key, built);
      this.group.add(built.group);
    } catch (err) {
      console.warn(`Chunk ${key} failed to load:`, err);
    } finally {
      this.inflightKeys.delete(key);
    }
  }

  private buildChunkGroup(data: MapChunkData): LoadedChunk {
    const group = new THREE.Group();
    group.name = `chunk_${data.key}`;
    const disposables: Array<THREE.BufferGeometry | THREE.Material> = [];

    // 1. Merged landuse/park/water polygons
    const areaGeos: THREE.BufferGeometry[] = [];
    for (const area of data.areas) {
      const shape = flatToShape(area.pts);
      if (!shape) continue;
      const raw = new THREE.ShapeGeometry(shape);
      raw.rotateX(-Math.PI / 2);
      raw.translate(0, AREA_ELEVATION[area.kind], 0);
      areaGeos.push(normalizeForMerge(raw, AREA_COLORS[area.kind]));
    }
    if (areaGeos.length > 0) {
      const merged = mergeGeometries(areaGeos, false);
      for (const g of areaGeos) g.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.sharedAreaMat);
        mesh.receiveShadow = true;
        group.add(mesh);
        disposables.push(merged);
      }
    }

    // 2. Merged road ribbons
    const roadGeos: THREE.BufferGeometry[] = [];
    for (const road of data.roads) {
      const raw = buildRoadRibbonGeometry(road);
      if (!raw) continue;
      roadGeos.push(normalizeForMerge(raw, ROAD_COLORS[road.cls]));
    }
    if (roadGeos.length > 0) {
      const merged = mergeGeometries(roadGeos, false);
      for (const g of roadGeos) g.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.sharedRoadMat);
        mesh.receiveShadow = true;
        group.add(mesh);
        disposables.push(merged);
      }
    }

    // 3. Merged extruded buildings with tier-based detail
    const bGeos: THREE.BufferGeometry[] = [];
    for (const b of data.buildings) {
      const shape = flatToShape(b.pts);
      if (!shape) continue;
      const palette = BUILDING_COLORS[b.kind] ?? BUILDING_COLORS.generic;
      const wallHex = b.synthetic ? 0xd8cfc2 : palette[hashNum(b.id) % palette.length];

      try {
        const ext = new THREE.ExtrudeGeometry(shape, {
          depth: b.h,
          bevelEnabled: false,
          curveSegments: 1,
        });
        ext.rotateX(-Math.PI / 2);
        bGeos.push(normalizeForMerge(ext, wallHex));

        // Roof slab cap for detail & medium tiers (adds crisp architectural contrast!)
        if (data.tier !== 'low') {
          const cap = new THREE.ExtrudeGeometry(shape, {
            depth: 0.45,
            bevelEnabled: false,
            curveSegments: 1,
          });
          cap.rotateX(-Math.PI / 2);
          cap.translate(0, b.h, 0);
          bGeos.push(normalizeForMerge(cap, ROOF_COLORS[b.kind]));
        }
      } catch {
        // Ignore degenerate OSM self-intersecting polygons safely
      }
    }
    if (bGeos.length > 0) {
      const merged = mergeGeometries(bGeos, false);
      for (const g of bGeos) g.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.sharedBuildingMat);
        if (data.tier !== 'low') {
          mesh.castShadow = true;
        }
        mesh.receiveShadow = true;
        group.add(mesh);
        disposables.push(merged);
      }
    }

    // 4. Instanced trees
    const treeCount = data.trees.length >> 1;
    if (treeCount > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 3.1, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6c4d35, roughness: 0.94 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

      const crownGeo = new THREE.DodecahedronGeometry(data.tier === 'low' ? 2.4 : 2.1, 0);
      const crownMat = new THREE.MeshStandardMaterial({ color: 0x4f8d49, roughness: 0.88 });
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
      if (data.tier === 'detail') {
        crowns.castShadow = true;
      }

      const dummy = new THREE.Object3D();
      for (let i = 0; i < treeCount; i++) {
        const tx = data.trees[i * 2];
        const tz = data.trees[i * 2 + 1];
        const s = 0.85 + ((i * 37) % 10) * 0.055;
        dummy.position.set(tx, 1.5 * s, tz);
        dummy.scale.set(s, s, s);
        dummy.rotation.y = (i * 1.3) % (Math.PI * 2);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tx, 3.8 * s, tz);
        dummy.scale.set(s * 1.08, s * 0.9, s * 1.08);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);
      }
      group.add(trunks, crowns);
      disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);
    }

    // 5. Instanced streetlights along roads in detail & medium chunks
    if (data.tier !== 'low' && data.roads.length > 0) {
      const lampPositions: Array<[number, number]> = [];
      for (const road of data.roads) {
        if (road.cls === 'footway' || road.cls === 'service') continue;
        const pts = road.pts;
        const halfW = road.w * 0.5 + 1.0;
        for (let i = 0; i < pts.length - 2; i += 4) {
          const ax = pts[i];
          const az = pts[i + 1];
          const bx = pts[i + 2];
          const bz = pts[i + 3];
          const len = Math.hypot(bx - ax, bz - az) || 1;
          const nx = -(bz - az) / len;
          const nz = (bx - ax) / len;
          const mx = (ax + bx) * 0.5 + nx * halfW;
          const mz = (az + bz) * 0.5 + nz * halfW;
          lampPositions.push([mx, mz]);
          if (lampPositions.length >= 28) break;
        }
        if (lampPositions.length >= 28) break;
      }

      if (lampPositions.length > 0) {
        const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.8, 6);
        const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4144, roughness: 0.6, metalness: 0.4 });
        const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);

        const bulbGeo = new THREE.SphereGeometry(0.24, 6, 5);
        const bulbMat = new THREE.MeshStandardMaterial({
          color: 0xfff0c4,
          emissive: 0xffd27d,
          emissiveIntensity: 0.35,
          roughness: 0.3,
        });
        const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);

        const dummy = new THREE.Object3D();
        lampPositions.forEach(([lx, lz], i) => {
          dummy.position.set(lx, 2.4, lz);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          poles.setMatrixAt(i, dummy.matrix);

          dummy.position.set(lx, 4.9, lz);
          dummy.updateMatrix();
          bulbs.setMatrixAt(i, dummy.matrix);
        });
        group.add(poles, bulbs);
        disposables.push(poleGeo, poleMat, bulbGeo, bulbMat);
      }
    }

    return { key: data.key, data, group, disposables };
  }

  /**
   * Resolves player position against nearby OSM building footprints and world radius.
   * Slides cleanly along walls by reverting to the previous coordinate when stepping inside a building.
   */
  resolveCollision(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    radius: number
  ): { x: number; z: number } {
    const maxR = MAP_CONFIG.radiusMeters - 120;
    let rx = nextX;
    let rz = nextZ;

    // Circular 5 km boundary clamp
    const dOrigin = Math.hypot(rx, rz);
    if (dOrigin > maxR) {
      rx = (rx / dOrigin) * maxR;
      rz = (rz / dOrigin) * maxR;
    }

    const cs = MAP_CONFIG.chunkSizeMeters;
    const pcx = getChunkCoord(rx, cs);
    const pcz = getChunkCoord(rz, cs);

    const hitsAny = (px: number, pz: number): boolean => {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const loaded = this.loadedChunks.get(getChunkKey(pcx + dx, pcz + dz));
          if (!loaded) continue;
          for (const b of loaded.data.buildings) {
            const box = buildingBbox(b);
            if (
              px + radius < box.minX ||
              px - radius > box.maxX ||
              pz + radius < box.minZ ||
              pz - radius > box.maxZ
            ) {
              continue;
            }
            if (pointInFlatPolygon(px, pz, b.pts)) return true;
          }
        }
      }
      return false;
    };

    if (hitsAny(rx, rz)) {
      if (!hitsAny(rx, prevZ)) {
        rz = prevZ;
      } else if (!hitsAny(prevX, rz)) {
        rx = prevX;
      } else {
        rx = prevX;
        rz = prevZ;
      }
    }

    // Push cleanly out of solid prop box colliders (campus benches)
    if (this.boxObstacles.length > 0) {
      const pushed = resolvePlayerPosition(rx, rz, radius, maxR, this.boxObstacles, []);
      if (!hitsAny(pushed.x, pushed.z)) {
        rx = pushed.x;
        rz = pushed.z;
      }
    }

    return { x: clamp(rx, -maxR, maxR), z: clamp(rz, -maxR, maxR) };
  }

  getAreaLabel(x: number, z: number): string {
    const dist = Math.hypot(x, z);
    if (dist < 120) return 'S-VYASA Campus';
    if (this.manifest) {
      for (const ft of this.manifest.fastTravel) {
        if (Math.hypot(x - ft.x, z - ft.z) < 85) return ft.label;
      }
    }
    if (dist < 650) return 'Sattva Global City';
    if (dist < 1600) return 'Pattanagere / Mylasandra';
    return 'Bengaluru (Mysore Road Corridor)';
  }
}
