# Asset & Data Credits

Every external asset, font, model, and dataset used by **Campus Life Bengaluru** is recorded here with its licence.

## Map & Geospatial Data (Phase 2+)
- **OpenStreetMap Contributors** — roads, buildings, landuse, and points of interest fetched at build time via Overpass API and geocoded via Nominatim.
  - Licence: Open Data Commons Open Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright
  - Attribution shown in-game: `© OpenStreetMap contributors`

## 3D Models & Materials (Phase 1)
- **Stylized Campus Test Ground, Trees, Benches, Lamp Posts, and Low-Poly Student Character** — procedurally generated in TypeScript/Three.js within this repository (`client/src/scene/`, `client/src/entities/`).
  - Licence: Original project code (MIT / project licence). No third-party textures or models used in Phase 1.

## Planned Free & Open-Source Assets (Later Phases)
- **Kenney / Quaternius CC0 packs** (if added in Phase 5+): CC0 1.0 Universal — individual pack names and URLs will be added here before committing.
- **MediaPipe Face Landmarker (`@mediapipe/tasks-vision@1.5.0`)** (Phase 7): Apache 2.0 — Google AI Edge (runs strictly in-browser; raw photos never uploaded).

## Fonts (Optional UI Enhancement)
- System UI stack (`Inter`, `Plus Jakarta Sans` fallback or local system fonts) so LAN/offline play works with zero external CDN dependencies.
