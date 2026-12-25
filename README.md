# Campus Life Bengaluru

A browser-based 3D open-world multiplayer campus life game around **S-VYASA University Global City Campus, Mysore Road, Bengaluru** (`12.91907° N, 77.50366° E`), built with **TypeScript, Three.js, Vite, Node.js, Colyseus 0.18, and Supabase**.

> **Status:** **v1.0 Complete (Phase 8 · Production Ready)** — real 5 km OpenStreetMap world, LAN & online multiplayer (up to 4 friends per room), Supabase Auth + Postgres persistence with RLS, Hostel Room 204, campus canteen & food street, Vayu Motors Studio (viewing only), day/night clock & timetable, data-driven NPCs & faculty quizzes (`Deepak Gowda Sir`, `Ankur Raj Sir`), browser-only Face-to-3D character customization (`@mediapipe/tasks-vision`), Render cold-start wake-up retry screen, and single-service Render deployment blueprint.
>
> **Map & attribution:** `© OpenStreetMap contributors` (ODbL 1.0). All OSM data is pre-downloaded offline into `client/public/map/` via `tools/fetch-osm.mjs` and is never fetched from Overpass at runtime. See [CREDITS.md](CREDITS.md) and [MAP_GAPS.md](MAP_GAPS.md).

## Monorepo Structure
- `/shared` — single source of truth config (`shared/config.ts`), types, coordinate math, collision solver, NPC definitions (`shared/data/npcs.json`), avatar config, and unit tests
- `/client` — Vite + TypeScript + Three.js browser client (chunked OSM renderer, MediaPipe face cropper, HUD, minimap, wake-up retry screen)
- `/server` — Node.js + Express 5 + Colyseus 0.18 authoritative game server (binds `0.0.0.0`, serves `/health`, `/api/rooms/:code`, WebSockets, and `client/dist`)
- `/tools` — dev runner (`dev.mjs`) and offline OSM download & chunking script (`fetch-osm.mjs`)
- `/supabase` — SQL migrations with Row Level Security (RLS) on all 6 tables + private `avatars` Storage bucket policies

## Quick Start (Local / Offline Guest Mode)

```bash
npm install
cp .env.example .env   # optional — defaults to OFFLINE=true
npm run dev
```

- Client (Vite): `http://localhost:5173`
- Server & Health check: `http://localhost:2567/health`

## Controls
- `W` / `S` (or `Up` / `Down`) — Move forward / backward in the direction your character faces
- `A` / `D` (or `Left` / `Right`) — Turn left / right (camera smoothly follows behind automatically)
- `Shift` — Run
- `Mouse drag` — Free orbit camera (`double-click` canvas for optional pointer lock)
- `Scroll wheel` — Zoom camera
- `E` — Interact (sit on discrete bench spots, bed, study desk, canteen, food stalls, cars, NPCs, faculty quizzes)
- `I` — Open Bag / Inventory
- `Space` or move while seated — Stand up cleanly in front of the bench
- `R` — Reset back to Hostel Room 204

## Local (LAN) Play on Same Wi-Fi or Phone Hotspot
1. Run `npm run dev` on the host machine. Both Vite (`:5173`) and Colyseus (`:2567`) bind to `0.0.0.0` and print your LAN URL (`http://<host-LAN-IP>:5173`).
2. **Windows Firewall (Host):** If friends cannot reach the game, allow inbound TCP ports `5173` and `2567` on **Private** networks via an elevated PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Campus Life Vite 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
   New-NetFirewallRule -DisplayName "Campus Life Colyseus 2567" -Direction Inbound -Protocol TCP -LocalPort 2567 -Action Allow -Profile Private
   ```
   *(If running `npm start` in single-port mode, allow TCP port `2567` only.)*
3. **macOS Friend:** Connect to the same Wi-Fi or phone hotspot, open Chrome or Safari, and visit `http://<host-LAN-IP>:5173` (do **not** use `localhost`). Click **Allow** if macOS asks for Local Network permission.
4. **Photo uploads over HTTP LAN:** Because browsers block webcam APIs on plain `http://` LAN addresses, avatar customization uses **file upload** (`Choose File`) and processes photos strictly inside the browser.

## Deploy for Free (Supabase + Render)

### Step 1: Set up Supabase (Free Plan)
1. Create a new project at [supabase.com/dashboard](https://supabase.com/dashboard) (pick **Mumbai / ap-south-1** or **Singapore / ap-southeast-1** for lowest latency from Bengaluru).
2. Open **SQL Editor** and run the migration files in order:
   1. `supabase/migrations/20261224000001_initial_schema.sql`
   2. `supabase/migrations/20261224000002_storage_policies.sql`
   This creates `profiles`, `avatars`, `player_state`, `inventory`, `quest_progress`, and `transactions` with Row Level Security (RLS) enabled on every table, plus the private `avatars` Storage bucket.
3. Go to **Authentication → Providers → Email** and verify **Email + Password** is enabled. *(For faster testing with friends, you may temporarily turn off "Confirm email".)*
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL` & `VITE_SUPABASE_URL`)
   - **anon / public key** (`SUPABASE_ANON_KEY` & `VITE_SUPABASE_ANON_KEY`)
   - **service_role / secret key** (`SUPABASE_SERVICE_ROLE_KEY` — **server only, NEVER put this in `VITE_*` variables or commit it to Git!**)

### Step 2: Deploy to Render (One Free Web Service)
1. Push this repository to GitHub. Verify `.env` is **not** committed (`.gitignore` excludes it).
2. Sign in to [render.com](https://render.com) → **New → Blueprint** and select your repository. Render automatically detects [`render.yaml`](render.yaml).
3. In the Render service **Environment** tab, configure:
   - To play immediately with **guest mode** (no database needed): leave `OFFLINE=true`.
   - To enable **real accounts & persistent saves**: set `OFFLINE=false` and paste `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
   - Leave `VITE_GAME_SERVER_URL` empty so the client connects to the same domain over `wss://` automatically.
   - Leave `PORT` alone (Render injects it automatically).
4. Click **Apply** / **Manual Deploy → Deploy latest commit** *(required once after changing `VITE_*` variables because Vite bakes them during `npm run build`)*.
5. Open your Render URL `https://<your-app>.onrender.com` and verify `https://<your-app>.onrender.com/health` returns `{ "ok": true, "phase": 8 }`.

### Free-Tier Sleep & Persistence Notes
- **Render free web service sleep:** Sleeps after **15 minutes of inactivity** and wipes any local files written to disk on restart. This app writes **nothing to disk** at runtime (all saves go to Supabase or in-memory guest state). When a player visits a sleeping server, the client automatically shows a **"Server is waking up…"** screen with exponential backoff (`2s → 4s → 8s → 15s → 20s`) and a **Retry Now** button.
- **Supabase free project pause:** Supabase pauses free projects after **7 days of low database activity**. To resume:
  1. Open [supabase.com/dashboard](https://supabase.com/dashboard) and click your project.
  2. Click **Restore project** (~1–2 minutes).
  3. All tables, accounts, avatars, and progress remain intact. Refresh the game once restored.

## Scripts
- `npm run dev` — run Vite client (`:5173`) + Colyseus server (`:2567`) concurrently with LAN IP printout
- `npm run typecheck` — typecheck `shared`, `client`, and `server`
- `npm run build` — build all workspaces into `shared/dist`, `client/dist`, and `server/dist`
- `npm test` — run Vitest unit tests across shared, client, and server
- `npm start` — run production server (serves `client/dist`, `/health`, `/api/rooms/:code`, and WebSockets on `PORT`)
