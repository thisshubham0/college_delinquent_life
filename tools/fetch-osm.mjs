/**
 * Build-time OpenStreetMap Overpass downloader & chunker for Campus Life Bengaluru.
 *
 * Run manually when updating the map:
 *   node tools/fetch-osm.mjs
 *
 * Writes compact chunked JSON into client/public/map/ (committed to repo).
 * The game client NEVER calls Overpass at runtime.
 *
 * Data © OpenStreetMap contributors (ODbL 1.0).
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'client', 'public', 'map');
const CHUNKS_DIR = join(OUT_DIR, 'chunks');
const CACHE_DIR = join(__dirname, '.osm-cache');

// Keep synchronized with shared/config.ts (user-confirmed coordinates)
const ORIGIN_LAT = 12.91907;
const ORIGIN_LON = 77.50366;
const RADIUS_METERS = 5000;
const CHUNK_SIZE = 500;
const DETAIL_RADIUS = 220;
const MEDIUM_RADIUS = 1000;
const MIN_SYNTHETIC_URBAN = 14;

const EARTH_RADIUS_M = 6_378_137;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const OVERPASS_MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const FICTIONAL_FOOD_NAMES = [
  'Filter Kaapi Corner',
  'Mysore Road Darshini',
  'Sattva Spice Hub',
  'Galli Dosa Express',
  'RR Nagar Chai Adda',
  'Banyan Leaf Tiffin',
  'Mylasandra Momos',
  'Campus Biryani Bowl',
  'South Crust Cafe',
  'Namma Roll Station',
  'Ragi & Roasts',
  'Global Bite Canteen',
  'Pattanagere Juicery',
  'Cloudnine Idli Bar',
];

const FICTIONAL_SHOWROOM_NAMES = [
  'Vayu Motors Studio',
  'Deccan Auto Lounge',
  'Mysore Road Wheels',
  'Garuda EV Gallery',
  'Nandi Drive Showroom',
  'Bengaluru Touring Co.',
];

const FICTIONAL_SHOP_NAMES = [
  'Global Mart',
  'Campus Stationery',
  'RR Fresh Corner',
  'City Essentials',
  'Sunrise Bakery',
  'TechBits Hub',
];

function latLonToLocal(lat, lon) {
  const latRad = ORIGIN_LAT * DEG_TO_RAD;
  const x = (lon - ORIGIN_LON) * DEG_TO_RAD * Math.cos(latRad) * EARTH_RADIUS_M;
  const z = -(lat - ORIGIN_LAT) * DEG_TO_RAD * EARTH_RADIUS_M;
  return [round1(x), round1(z)];
}

function localToBbox(minX, minZ, maxX, maxZ) {
  const latRad = ORIGIN_LAT * DEG_TO_RAD;
  // Remember North is -Z
  const south = ORIGIN_LAT + (-maxZ / EARTH_RADIUS_M) * RAD_TO_DEG;
  const north = ORIGIN_LAT + (-minZ / EARTH_RADIUS_M) * RAD_TO_DEG;
  const west = ORIGIN_LON + (minX / (EARTH_RADIUS_M * Math.cos(latRad))) * RAD_TO_DEG;
  const east = ORIGIN_LON + (maxX / (EARTH_RADIUS_M * Math.cos(latRad))) * RAD_TO_DEG;
  return `${south.toFixed(6)},${west.toFixed(6)},${north.toFixed(6)},${east.toFixed(6)}`;
}

function round1(n) {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? 0 : r;
}

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function chunkCoord(v) {
  return Math.floor(v / CHUNK_SIZE);
}

function chunkKey(cx, cz) {
  return `${cx}_${cz}`;
}

function simplifyCoords(coords, minStep = 0.6, maxVerts = 32, closed = false) {
  if (coords.length < 2) return [];
  const out = [];
  let prevX = Infinity;
  let prevZ = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const [x, z] = coords[i];
    if (Math.hypot(x - prevX, z - prevZ) >= minStep) {
      out.push(x, z);
      prevX = x;
      prevZ = z;
    }
  }
  if (closed && out.length >= 6) {
    const dx = out[out.length - 2] - out[0];
    const dz = out[out.length - 1] - out[1];
    if (Math.hypot(dx, dz) < minStep) {
      out.pop();
      out.pop();
    }
  }
  const vertCount = out.length / 2;
  if (vertCount > maxVerts) {
    const step = vertCount / maxVerts;
    const decimated = [];
    for (let i = 0; i < maxVerts; i++) {
      const idx = Math.floor(i * step) * 2;
      decimated.push(out[idx], out[idx + 1]);
    }
    return decimated;
  }
  return out;
}

function centroid(flatPts) {
  const n = flatPts.length / 2;
  if (n === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < flatPts.length; i += 2) {
    sx += flatPts[i];
    sz += flatPts[i + 1];
  }
  return [sx / n, sz / n];
}

function polygonAreaAbs(flatPts) {
  const n = flatPts.length / 2;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    sum += flatPts[j * 2] * flatPts[i * 2 + 1] - flatPts[i * 2] * flatPts[j * 2 + 1];
  }
  return Math.abs(sum) * 0.5;
}

function pointInFlatPolygon(px, pz, pts) {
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

function distToSegment(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function queryOverpass(ql, label) {
  let lastErr = null;
  for (const url of OVERPASS_MIRRORS.slice(0, 2)) {
    try {
      console.log(`  [${label}] -> ${new URL(url).host}…`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'CampusLifeBengaluru/0.2 (static map build script)',
        },
        body: new URLSearchParams({ data: ql }).toString(),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      console.log(`  [${label}] ok (${json.elements?.length ?? 0} elems)`);
      await sleep(500);
      return json.elements ?? [];
    } catch (err) {
      lastErr = err;
      console.warn(`  [${label}] ${new URL(url).host} failed (${err.message})`);
      await sleep(400);
    }
  }
  throw new Error(`Overpass mirrors failed for ${label}: ${lastErr?.message}`);
}

async function fetchOsmApi06(minX, minZ, maxX, maxZ, label) {
  const latRad = ORIGIN_LAT * DEG_TO_RAD;
  const south = ORIGIN_LAT + (-maxZ / EARTH_RADIUS_M) * RAD_TO_DEG;
  const north = ORIGIN_LAT + (-minZ / EARTH_RADIUS_M) * RAD_TO_DEG;
  const west = ORIGIN_LON + (minX / (EARTH_RADIUS_M * Math.cos(latRad))) * RAD_TO_DEG;
  const east = ORIGIN_LON + (maxX / (EARTH_RADIUS_M * Math.cos(latRad))) * RAD_TO_DEG;
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${west.toFixed(6)},${south.toFixed(6)},${east.toFixed(6)},${north.toFixed(6)}`;
  console.log(`  [${label}] -> api.openstreetmap.org/api/0.6/map.json…`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'CampusLifeBengaluru/0.2 (static map build script)',
    },
    signal: controller.signal,
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`OSM 0.6 HTTP ${res.status}`);
  const data = await res.json();
  const nodes = new Map();
  const out = [];
  for (const el of data.elements ?? []) {
    if (el.type === 'node') {
      nodes.set(el.id, { lat: el.lat, lon: el.lon });
      if (el.tags) out.push(el);
    }
  }
  for (const el of data.elements ?? []) {
    if (el.type === 'way' && el.nodes && el.tags) {
      const geometry = [];
      for (const nid of el.nodes) {
        const n = nodes.get(nid);
        if (n) geometry.push(n);
      }
      if (geometry.length >= 2) {
        out.push({ type: 'way', id: el.id, tags: el.tags, geometry });
      }
    }
  }
  console.log(`  [${label}] api.openstreetmap.org ok (${out.length} tagged elems)`);
  await sleep(600);
  return out;
}

async function queryTiledRect(minX, minZ, maxX, maxZ, makeQL, label, depth = 0) {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = join(CACHE_DIR, `${label}.json`);
  if (existsSync(cacheFile)) {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    console.log(`  [${label}] cached (${cached.length} elems)`);
    return cached;
  }

  const span = Math.max(maxX - minX, maxZ - minZ);
  const bbox = localToBbox(minX, minZ, maxX, maxZ);
  try {
    const elems = await queryOverpass(makeQL(bbox), label);
    writeFileSync(cacheFile, JSON.stringify(elems));
    return elems;
  } catch (err) {
    // Small tiles (<= 1.4 km) can fall back directly to official OSM 0.6 JSON API
    if (span <= 1400) {
      try {
        const elems = await fetchOsmApi06(minX, minZ, maxX, maxZ, label);
        writeFileSync(cacheFile, JSON.stringify(elems));
        return elems;
      } catch (apiErr) {
        console.warn(`  [${label}] OSM 0.6 fallback failed (${apiErr.message})`);
      }
    }
    if (depth >= 2) throw err;
    console.warn(`  [${label}] Splitting tile into 4 sub-tiles (depth ${depth + 1})…`);
    const midX = (minX + maxX) / 2;
    const midZ = (minZ + maxZ) / 2;
    const parts = [
      await queryTiledRect(minX, minZ, midX, midZ, makeQL, `${label}_a`, depth + 1),
      await queryTiledRect(midX, minZ, maxX, midZ, makeQL, `${label}_b`, depth + 1),
      await queryTiledRect(minX, midZ, midX, maxZ, makeQL, `${label}_c`, depth + 1),
      await queryTiledRect(midX, midZ, maxX, maxZ, makeQL, `${label}_d`, depth + 1),
    ];
    const flat = parts.flat();
    writeFileSync(cacheFile, JSON.stringify(flat));
    return flat;
  }
}

function roadClassAndWidth(tags) {
  const hw = tags.highway;
  if (hw === 'motorway' || hw === 'motorway_link') return ['motorway', 18];
  if (hw === 'trunk' || hw === 'trunk_link') return ['trunk', 15];
  if (hw === 'primary' || hw === 'primary_link') return ['primary', 12.5];
  if (hw === 'secondary' || hw === 'secondary_link') return ['secondary', 10];
  if (hw === 'tertiary' || hw === 'tertiary_link') return ['tertiary', 8];
  if (hw === 'residential' || hw === 'living_street' || hw === 'unclassified') return ['residential', 6.4];
  if (hw === 'service') return ['service', 4.6];
  if (hw === 'footway' || hw === 'path' || hw === 'pedestrian' || hw === 'cycleway') return ['footway', 2.8];
  return null;
}

function classifyBuilding(tags, dist, area) {
  const b = (tags.building ?? '').toLowerCase();
  const a = (tags.amenity ?? '').toLowerCase();
  const name = (tags.name ?? '').toLowerCase();
  if (b === 'university' || b === 'college' || a === 'college' || a === 'university' || name.includes('vyasa')) {
    return 'campus';
  }
  if (b === 'dormitory' || name.includes('hostel') || name.includes('pg ')) return 'hostel';
  if (b === 'commercial' || b === 'office' || name.includes('global') || name.includes('tech')) return 'commercial';
  if (b === 'retail' || tags.shop) return 'retail';
  if (b === 'industrial' || b === 'warehouse') return 'industrial';
  if (b === 'school' || b === 'hospital' || b === 'civic' || b === 'public' || a === 'hospital') return 'civic';
  if (b === 'apartments' || b === 'residential' || b === 'house' || b === 'detached') return 'residential';
  if (dist < 260 && area > 350) return 'campus';
  return 'generic';
}

function parseHeightMeters(tags, kind, seed) {
  let missingHeight = false;
  const rawH = tags.height;
  if (rawH) {
    const parsed = parseFloat(String(rawH).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 2.5 && parsed <= 180) {
      return { h: round1(parsed), missing: false };
    }
  }
  const rawLevels = tags['building:levels'];
  if (rawLevels) {
    const lv = parseFloat(String(rawLevels));
    if (Number.isFinite(lv) && lv >= 1 && lv <= 50) {
      return { h: round1(lv * 3.4 + 0.8), missing: false };
    }
  }
  missingHeight = true;
  const r = seededRandom(seed)();
  if (kind === 'campus') return { h: round1(11 + r * 10), missing: missingHeight };
  if (kind === 'hostel') return { h: round1(12 + r * 6), missing: missingHeight };
  if (kind === 'commercial') return { h: round1(14 + r * 18), missing: missingHeight };
  if (kind === 'retail') return { h: round1(5.5 + r * 5.5), missing: missingHeight };
  if (kind === 'industrial') return { h: round1(7 + r * 5), missing: missingHeight };
  if (kind === 'civic') return { h: round1(9 + r * 7), missing: missingHeight };
  return { h: round1(6.5 + r * 9.5), missing: missingHeight };
}

function classifyArea(tags) {
  if (tags.natural === 'water' || tags.water || tags.landuse === 'reservoir' || tags.landuse === 'basin') {
    return 'water';
  }
  if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.leisure === 'pitch' || tags.landuse === 'grass') {
    return 'park';
  }
  if (tags.landuse === 'forest' || tags.natural === 'wood') return 'forest';
  if (tags.amenity === 'college' || tags.amenity === 'university') return 'campus';
  if (tags.landuse === 'commercial' || tags.landuse === 'retail') return 'commercial';
  if (tags.landuse === 'residential') return 'residential';
  return null;
}

function makeRectPolygon(cx, cz, w, d, angle) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const corners = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  const out = [];
  for (const [lx, lz] of corners) {
    out.push(round1(cx + lx * c - lz * s), round1(cz + lx * s + lz * c));
  }
  return out;
}

async function main() {
  console.log('=== Campus Life Bengaluru — OSM Overpass Fetcher ===');
  console.log(`Origin: ${ORIGIN_LAT}, ${ORIGIN_LON} | Radius: ${RADIUS_METERS}m | Chunk: ${CHUNK_SIZE}m`);

  // Build compact 2.5 km tiles covering the 5 km circle (skip corners entirely outside radius)
  const tiles = [];
  const step = 2500;
  for (let gx = -2; gx < 2; gx++) {
    for (let gz = -2; gz < 2; gz++) {
      const minX = gx * step;
      const minZ = gz * step;
      const maxX = minX + step;
      const maxZ = minZ + step;
      const nearX = Math.max(minX, Math.min(0, maxX));
      const nearZ = Math.max(minZ, Math.min(0, maxZ));
      if (Math.hypot(nearX, nearZ) > RADIUS_METERS) continue;
      tiles.push({ label: `t_${gx + 2}_${gz + 2}`, minX, minZ, maxX, maxZ });
    }
  }
  console.log(`Downloading ${tiles.length} tiles covering ${RADIUS_METERS}m radius…`);

  // 1. Roads, landuse, water, and POIs
  const makeBaseQL = (qbox) => `
[out:json][timeout:40];
(
  way["highway"](${qbox});
  way["natural"="water"](${qbox});
  way["landuse"](${qbox});
  way["leisure"](${qbox});
  way["amenity"~"^(college|university|restaurant|cafe|fast_food|food_court)$"](${qbox});
  node["amenity"~"^(restaurant|cafe|fast_food|food_court|college|university)$"](${qbox});
  node["shop"~"^(car|motorcycle|supermarket|bakery|convenience|books)$"](${qbox});
  way["shop"~"^(car|motorcycle|supermarket|bakery|convenience|books)$"](${qbox});
  node["railway"="station"](${qbox});
);
out geom;
`;

  const baseElemMap = new Map();
  for (const t of tiles) {
    const elems = await queryTiledRect(t.minX, t.minZ, t.maxX, t.maxZ, makeBaseQL, `base_${t.label}`);
    for (const el of elems) {
      baseElemMap.set(`${el.type}:${el.id}`, el);
    }
  }
  const baseElements = [...baseElemMap.values()];
  console.log(`Unique base elements (roads/areas/POIs): ${baseElements.length}`);

  // 2. Buildings:
  //    - Reuse all building footprints already collected from base elements
  //    - Fetch guaranteed crisp footprints for the core ±2.5 km (campus, hostel, food street, Mysore Rd)
  //      using polite sequential OSM API 0.6 JSON tiles (fast, no Overpass 504s!)
  //    - Best-effort Overpass fetch for outer tiles (2.5–5 km); any gaps are filled & logged in MAP_GAPS.md
  const buildingMap = new Map();
  for (const el of baseElements) {
    if (el.type === 'way' && el.tags?.building && el.geometry?.length >= 3) {
      buildingMap.set(el.id, el);
    }
  }
  console.log(`Buildings harvested from base cache: ${buildingMap.size}`);

  const coreStep = 1250;
  for (let gx = -2; gx < 2; gx++) {
    for (let gz = -2; gz < 2; gz++) {
      const minX = gx * coreStep;
      const minZ = gz * coreStep;
      const maxX = minX + coreStep;
      const maxZ = minZ + coreStep;
      const label = `core_osm_${gx + 2}_${gz + 2}`;
      const cacheFile = join(CACHE_DIR, `${label}.json`);
      let elems = [];
      if (existsSync(cacheFile)) {
        elems = JSON.parse(readFileSync(cacheFile, 'utf8'));
        console.log(`  [${label}] cached (${elems.length} elems)`);
      } else {
        try {
          elems = await fetchOsmApi06(minX, minZ, maxX, maxZ, label);
          writeFileSync(cacheFile, JSON.stringify(elems));
        } catch (err) {
          console.warn(`  [${label}] skipped (${err.message})`);
        }
      }
      for (const el of elems) {
        if (el.type === 'way' && el.tags?.building && el.geometry?.length >= 3) {
          buildingMap.set(el.id, el);
        }
      }
    }
  }

  // Also load any already-cached outer Overpass building tiles
  for (const t of tiles) {
    const cacheFile = join(CACHE_DIR, `bld_${t.label}.json`);
    if (existsSync(cacheFile)) {
      const elems = JSON.parse(readFileSync(cacheFile, 'utf8'));
      for (const el of elems) {
        if (el.type === 'way' && el.geometry?.length >= 3) {
          buildingMap.set(el.id, el);
        }
      }
    }
  }
  console.log(`Unique OSM buildings collected: ${buildingMap.size}`);

  // Prepare chunk buckets
  const chunks = new Map();
  const ensureChunk = (cx, cz) => {
    const key = chunkKey(cx, cz);
    let c = chunks.get(key);
    if (!c) {
      const centerX = (cx + 0.5) * CHUNK_SIZE;
      const centerZ = (cz + 0.5) * CHUNK_SIZE;
      const dist = Math.hypot(centerX, centerZ);
      const tier = dist <= DETAIL_RADIUS + CHUNK_SIZE * 0.6
        ? 'detail'
        : dist <= MEDIUM_RADIUS + CHUNK_SIZE * 0.4
          ? 'medium'
          : 'low';
      c = {
        key,
        cx,
        cz,
        distFromOrigin: Math.round(dist),
        tier,
        buildings: [],
        roads: [],
        areas: [],
        pois: [],
        trees: [],
        syntheticCount: 0,
      };
      chunks.set(key, c);
    }
    return c;
  };

  let roadCount = 0;
  let areaCount = 0;
  let poiCount = 0;
  let foodPois = [];
  let showroomPois = [];
  let missingHeightCount = 0;

  // Process roads, areas, POIs
  for (const el of baseElements) {
    const tags = el.tags ?? {};
    if (el.type === 'way' && el.geometry?.length >= 2) {
      const rawPts = el.geometry.map((p) => latLonToLocal(p.lat, p.lon));
      const rw = roadClassAndWidth(tags);
      if (rw) {
        const [cls, width] = rw;
        // Skip far-out tiny footways to keep bundle lean
        const mid = rawPts[Math.floor(rawPts.length / 2)];
        const midDist = Math.hypot(mid[0], mid[1]);
        if (midDist > RADIUS_METERS + 250) continue;
        if (cls === 'footway' && midDist > 1200) continue;
        if (cls === 'service' && midDist > 1800) continue;

        const simplified = simplifyCoords(rawPts, midDist > 1500 ? 4.0 : 1.5, 42, false);
        if (simplified.length < 4) continue;

        // Assign road to every chunk touched by its vertices (dedup per chunk)
        const touched = new Set();
        for (let i = 0; i < simplified.length; i += 2) {
          const cx = chunkCoord(simplified[i]);
          const cz = chunkCoord(simplified[i + 1]);
          touched.add(chunkKey(cx, cz));
        }
        const roadObj = {
          id: `r${el.id}`,
          pts: simplified,
          cls,
          w: width,
          ...(tags.name ? { name: tags.name } : {}),
        };
        for (const k of touched) {
          const [cx, cz] = k.split('_').map(Number);
          ensureChunk(cx, cz).roads.push(roadObj);
        }
        roadCount++;
        continue;
      }

      // Areas (water, park, campus, commercial, residential)
      const areaKind = classifyArea(tags);
      if (areaKind && rawPts.length >= 3) {
        // Only treat closed ways as filled polygons (prevents open riverbanks creating giant chords)
        const first = rawPts[0];
        const last = rawPts[rawPts.length - 1];
        const isClosed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 15;
        if (!isClosed) continue;

        const maxVerts = areaKind === 'water' ? 160 : 48;
        const closed = simplifyCoords(rawPts, 2.5, maxVerts, true);
        if (closed.length >= 6) {
          const [cxp, czp] = centroid(closed);
          const dist = Math.hypot(cxp, czp);
          if (dist <= RADIUS_METERS + 400) {
            const areaObj = {
              id: `a${el.id}`,
              pts: closed,
              kind: areaKind,
              ...(tags.name ? { name: tags.name } : {}),
            };
            ensureChunk(chunkCoord(cxp), chunkCoord(czp)).areas.push(areaObj);
            areaCount++;
          }
        }
      }
    }

    // POIs (node or way centroid)
    let px = null;
    let pz = null;
    if (el.type === 'node' && el.lat != null && el.lon != null) {
      [px, pz] = latLonToLocal(el.lat, el.lon);
    } else if (el.type === 'way' && el.geometry?.length >= 3) {
      const pts = el.geometry.map((p) => latLonToLocal(p.lat, p.lon));
      let sx = 0;
      let sz = 0;
      for (const [x, z] of pts) {
        sx += x;
        sz += z;
      }
      px = round1(sx / pts.length);
      pz = round1(sz / pts.length);
    }
    if (px == null || pz == null) continue;
    const pDist = Math.hypot(px, pz);
    if (pDist > RADIUS_METERS) continue;

    let poiKind = null;
    let label = tags.name ?? '';
    const h = hashStr(`${el.type}:${el.id}`);

    if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'fast_food' || tags.amenity === 'food_court') {
      poiKind = 'food';
      label = FICTIONAL_FOOD_NAMES[h % FICTIONAL_FOOD_NAMES.length];
    } else if (tags.shop === 'car' || tags.shop === 'motorcycle') {
      poiKind = 'showroom';
      label = FICTIONAL_SHOWROOM_NAMES[h % FICTIONAL_SHOWROOM_NAMES.length];
    } else if (tags.shop === 'supermarket' || tags.shop === 'bakery' || tags.shop === 'convenience' || tags.shop === 'books') {
      poiKind = 'shop';
      label = FICTIONAL_SHOP_NAMES[h % FICTIONAL_SHOP_NAMES.length];
    } else if (tags.railway === 'station') {
      poiKind = 'transit';
      label = tags.name ?? 'Metro Station';
    } else if (tags.amenity === 'college' || tags.amenity === 'university') {
      poiKind = 'college';
      label = tags.name ?? 'Campus';
    }

    if (poiKind) {
      const poi = {
        id: `p${el.id}`,
        kind: poiKind,
        x: px,
        z: pz,
        ...(tags.name ? { osmName: tags.name } : {}),
        label,
      };
      ensureChunk(chunkCoord(px), chunkCoord(pz)).pois.push(poi);
      poiCount++;
      if (poiKind === 'food') foodPois.push(poi);
      if (poiKind === 'showroom') showroomPois.push(poi);
    }
  }

  // Process buildings
  let osmBuildingCount = 0;
  for (const el of buildingMap.values()) {
    const tags = el.tags ?? {};
    const rawPts = el.geometry.map((p) => latLonToLocal(p.lat, p.lon));
    const midCheck = rawPts[0];
    const approxDist = Math.hypot(midCheck[0], midCheck[1]);
    if (approxDist > RADIUS_METERS + 180) continue;

    const maxVerts = approxDist > MEDIUM_RADIUS ? 14 : 24;
    const minStep = approxDist > MEDIUM_RADIUS ? 1.8 : 0.7;
    const simplified = simplifyCoords(rawPts, minStep, maxVerts, true);
    if (simplified.length < 6) continue;

    const area = polygonAreaAbs(simplified);
    if (area < 12) continue;

    const [bx, bz] = centroid(simplified);
    const dist = Math.hypot(bx, bz);
    if (dist > RADIUS_METERS + 150) continue;

    const kind = classifyBuilding(tags, dist, area);
    const { h, missing } = parseHeightMeters(tags, kind, hashStr(String(el.id)));
    if (missing) missingHeightCount++;

    const chunk = ensureChunk(chunkCoord(bx), chunkCoord(bz));
    chunk.buildings.push({
      id: `b${el.id}`,
      pts: simplified,
      h,
      kind,
      ...(tags.name ? { name: tags.name } : {}),
    });
    osmBuildingCount++;
  }

  // Fill sparse/missing chunks within 4.7 km with deterministic generic buildings + trees
  const gaps = [];
  let syntheticTotal = 0;
  const maxChunkIdx = Math.ceil(RADIUS_METERS / CHUNK_SIZE);

  for (let cz = -maxChunkIdx; cz <= maxChunkIdx; cz++) {
    for (let cx = -maxChunkIdx; cx <= maxChunkIdx; cx++) {
      const centerX = (cx + 0.5) * CHUNK_SIZE;
      const centerZ = (cz + 0.5) * CHUNK_SIZE;
      const dist = Math.hypot(centerX, centerZ);
      if (dist > RADIUS_METERS - 120) continue;

      const chunk = ensureChunk(cx, cz);
      const waterAreas = chunk.areas.filter((a) => a.kind === 'water');
      const parkAreas = chunk.areas.filter((a) => a.kind === 'park' || a.kind === 'forest');

      const realCount = chunk.buildings.length;
      const targetMin = chunk.tier === 'detail' ? 8 : MIN_SYNTHETIC_URBAN;
      const shouldFill = realCount < targetMin && waterAreas.length < 2;

      if (shouldFill) {
        const rng = seededRandom(hashStr(`fill:${cx}:${cz}`));
        const wantAdd = Math.max(0, targetMin - realCount);
        let added = 0;
        const baseX = cx * CHUNK_SIZE;
        const baseZ = cz * CHUNK_SIZE;

        for (let attempt = 0; attempt < wantAdd * 4 && added < wantAdd; attempt++) {
          const px = round1(baseX + 35 + rng() * (CHUNK_SIZE - 70));
          const pz = round1(baseZ + 35 + rng() * (CHUNK_SIZE - 70));
          // Keep central S-VYASA courtyard spawn clear!
          if (Math.hypot(px, pz) < 48) continue;

          // Avoid overlapping roads
          let blocked = false;
          for (const road of chunk.roads) {
            const pts = road.pts;
            const clearance = road.w * 0.6 + 10;
            for (let i = 0; i < pts.length - 2; i += 2) {
              if (distToSegment(px, pz, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) < clearance) {
                blocked = true;
                break;
              }
            }
            if (blocked) break;
          }
          if (blocked) continue;

          // Avoid water/parks
          for (const area of waterAreas) {
            if (pointInFlatPolygon(px, pz, area.pts)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
          for (const area of parkAreas) {
            if (pointInFlatPolygon(px, pz, area.pts)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;

          // Avoid existing buildings
          for (const b of chunk.buildings) {
            const [bcx, bcz] = centroid(b.pts);
            if (Math.hypot(px - bcx, pz - bcz) < 28) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;

          const w = round1(12 + rng() * 14);
          const d = round1(10 + rng() * 12);
          const angle = Math.floor(rng() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0.14;
          const h = round1(6.5 + rng() * (chunk.tier === 'detail' ? 8 : 11));
          chunk.buildings.push({
            id: `syn_${cx}_${cz}_${added}`,
            pts: makeRectPolygon(px, pz, w, d, angle),
            h,
            kind: 'generic',
            synthetic: true,
          });
          added++;
        }

        if (added > 0) {
          chunk.syntheticCount = added;
          syntheticTotal += added;
          gaps.push({
            key: chunk.key,
            distMeters: Math.round(dist),
            osmBuildings: realCount,
            syntheticAdded: added,
            reason: realCount === 0 ? 'No OSM building footprints mapped' : 'Sparse OSM building coverage',
          });
        }
      }

      // Deterministic scattered trees (higher density in detail/medium & parks)
      const treeRng = seededRandom(hashStr(`trees:${cx}:${cz}`));
      const treeTarget = chunk.tier === 'detail' ? 28 : chunk.tier === 'medium' ? 18 : 8;
      const baseX = cx * CHUNK_SIZE;
      const baseZ = cz * CHUNK_SIZE;
      for (let t = 0; t < treeTarget; t++) {
        const tx = round1(baseX + 18 + treeRng() * (CHUNK_SIZE - 36));
        const tz = round1(baseZ + 18 + treeRng() * (CHUNK_SIZE - 36));
        if (Math.hypot(tx, tz) < 24) continue; // Keep central courtyard planter clear

        let bad = false;
        for (const r of chunk.roads) {
          for (let i = 0; i < r.pts.length - 2; i += 2) {
            if (distToSegment(tx, tz, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]) < r.w * 0.6 + 3) {
              bad = true;
              break;
            }
          }
          if (bad) break;
        }
        if (bad) continue;
        for (const wa of waterAreas) {
          if (pointInFlatPolygon(tx, tz, wa.pts)) {
            bad = true;
            break;
          }
        }
        if (bad) continue;
        for (const b of chunk.buildings) {
          if (pointInFlatPolygon(tx, tz, b.pts)) {
            bad = true;
            break;
          }
        }
        if (!bad) chunk.trees.push(tx, tz);
      }
    }
  }

  // Helper to pick a safe outdoor point clear of buildings
  function findClearSpot(targetX, targetZ) {
    const offsets = [[0, 0]];
    for (let r = 8; r <= 120; r += 8) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        offsets.push([Math.cos(ang) * r, Math.sin(ang) * r]);
      }
    }
    for (const [ox, oz] of offsets) {
      const px = round1(targetX + ox);
      const pz = round1(targetZ + oz);
      const c = chunks.get(chunkKey(chunkCoord(px), chunkCoord(pz)));
      if (!c) continue;
      let hit = false;
      for (const b of c.buildings) {
        if (pointInFlatPolygon(px, pz, b.pts)) {
          hit = true;
          break;
        }
      }
      if (!hit) return { x: px, z: pz };
    }
    return { x: round1(targetX), z: round1(targetZ) };
  }

  // Choose Fast-Travel landmarks based on real OSM data
  const collegeSpot = findClearSpot(0, 12);
  const hostelSpot = findClearSpot(-145, 70); // Walkable campus-adjacent student hostel zone

  // Best food street cluster within 300–2500m of S-VYASA
  let bestFood = null;
  let bestFoodScore = -1;
  const candidateFood = foodPois.filter((p) => {
    const d = Math.hypot(p.x, p.z);
    return d >= 180 && d <= 2800;
  });
  for (const p of candidateFood) {
    let neighbors = 0;
    for (const other of foodPois) {
      if (Math.hypot(p.x - other.x, p.z - other.z) < 260) neighbors++;
    }
    const distBonus = Math.max(0, 1 - Math.hypot(p.x, p.z) / 3000) * 1.5;
    const score = neighbors + distBonus;
    if (score > bestFoodScore) {
      bestFoodScore = score;
      bestFood = p;
    }
  }
  const foodSpot = bestFood ? findClearSpot(bestFood.x + 8, bestFood.z + 8) : findClearSpot(260, -180);

  // Best showroom cluster on Mysore Road / within 4 km
  let bestShowroom = null;
  let bestShowroomDist = Infinity;
  for (const s of showroomPois) {
    const d = Math.hypot(s.x, s.z);
    if (d < bestShowroomDist && d > 150) {
      bestShowroomDist = d;
      bestShowroom = s;
    }
  }
  const showroomSpot = bestShowroom
    ? findClearSpot(bestShowroom.x + 10, bestShowroom.z + 10)
    : findClearSpot(520, -480);

  const fastTravel = [
    {
      id: 'college',
      label: 'S-VYASA College',
      subtitle: 'Global City Campus courtyard',
      x: collegeSpot.x,
      z: collegeSpot.z,
      yaw: Math.PI,
    },
    {
      id: 'hostel',
      label: 'Student Hostel',
      subtitle: 'Walkable student residence zone',
      x: hostelSpot.x,
      z: hostelSpot.z,
      yaw: Math.PI * 0.5,
    },
    {
      id: 'food-street',
      label: 'Food Street',
      subtitle: bestFood ? `${bestFood.label} area (real OSM food cluster)` : 'Nearby eateries',
      x: foodSpot.x,
      z: foodSpot.z,
      yaw: 0,
    },
    {
      id: 'showroom-hub',
      label: 'Auto Hub',
      subtitle: bestShowroom ? `${bestShowroom.label} (real OSM showroom)` : 'Mysore Road showrooms',
      x: showroomSpot.x,
      z: showroomSpot.z,
      yaw: 0,
    },
  ];

  // Clean and write output
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(CHUNKS_DIR, { recursive: true });

  const chunkMeta = [];
  for (const chunk of chunks.values()) {
    writeFileSync(join(CHUNKS_DIR, `chunk_${chunk.key}.json`), JSON.stringify(chunk));
    chunkMeta.push({
      key: chunk.key,
      cx: chunk.cx,
      cz: chunk.cz,
      dist: chunk.distFromOrigin,
      tier: chunk.tier,
      buildings: chunk.buildings.length,
      synthetic: chunk.syntheticCount,
      roads: chunk.roads.length,
      areas: chunk.areas.length,
      pois: chunk.pois.length,
    });
  }

  gaps.sort((a, b) => a.distMeters - b.distMeters);
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    origin: {
      lat: ORIGIN_LAT,
      lon: ORIGIN_LON,
      name: 'S-VYASA University Global City Campus',
      attribution: '© OpenStreetMap contributors',
    },
    radiusMeters: RADIUS_METERS,
    chunkSizeMeters: CHUNK_SIZE,
    stats: {
      chunksTotal: chunks.size,
      osmBuildings: osmBuildingCount,
      syntheticBuildings: syntheticTotal,
      buildingsMissingHeight: missingHeightCount,
      roads: roadCount,
      areas: areaCount,
      pois: poiCount,
      foodPois: foodPois.length,
      showroomPois: showroomPois.length,
    },
    fastTravel,
    chunks: chunkMeta,
    gaps,
  };

  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

  // Human-readable gap report
  const gapLines = [
    '# OpenStreetMap Data Gaps Report',
    '',
    `Generated: ${manifest.generatedAt}`,
    `Origin: **S-VYASA University Global City Campus** (\`${ORIGIN_LAT}, ${ORIGIN_LON}\`)`,
    `Radius: **${RADIUS_METERS} m** | Chunk size: **${CHUNK_SIZE} m**`,
    'Data source: `© OpenStreetMap contributors` (ODbL 1.0)',
    '',
    '## Summary',
    `- Total map chunks written: **${chunks.size}**`,
    `- Real OSM buildings: **${osmBuildingCount}**`,
    `- Buildings missing \`height\` / \`building:levels\` (estimated deterministically): **${missingHeightCount}**`,
    `- Generic synthetic fallback buildings added: **${syntheticTotal}**`,
    `- Roads & walkways: **${roadCount}**`,
    `- Parks, lakes & landuse areas: **${areaCount}**`,
    `- POIs mapped: **${poiCount}** (${foodPois.length} food, ${showroomPois.length} auto showrooms)`,
    '',
    '## Sparse / Empty Chunks Filled with Generic Buildings',
    '| Chunk (`cx_cz`) | Distance (m) | OSM Buildings | Synthetic Added | Reason |',
    '|---|---:|---:|---:|---|',
    ...gaps.slice(0, 60).map((g) => `| \`${g.key}\` | ${g.distMeters} | ${g.osmBuildings} | ${g.syntheticAdded} | ${g.reason} |`),
    ...(gaps.length > 60 ? ['', `_…and ${gaps.length - 60} additional outer chunks listed in \`client/public/map/manifest.json\`._`] : []),
    '',
  ];
  writeFileSync(join(ROOT, 'MAP_GAPS.md'), gapLines.join('\n'));

  console.log('\n=== Download Complete ===');
  console.log(`Chunks: ${chunks.size} | OSM buildings: ${osmBuildingCount} | Synthetic: ${syntheticTotal}`);
  console.log(`Missing height tags: ${missingHeightCount} | Roads: ${roadCount} | Areas: ${areaCount} | POIs: ${poiCount}`);
  console.log(`Food POIs: ${foodPois.length} | Showroom POIs: ${showroomPois.length}`);
  console.log(`Fast travel targets:`);
  for (const ft of fastTravel) {
    console.log(`  - ${ft.label}: (${ft.x}, ${ft.z}) — ${ft.subtitle}`);
  }
  console.log(`Saved to client/public/map/ and MAP_GAPS.md`);
}

main().catch((err) => {
  console.error('OSM fetch failed:', err);
  process.exit(1);
});
