# Supabase Setup & Free-Tier Maintenance

## Tables & Security
Apply the SQL files in `supabase/migrations/` in order via the **Supabase SQL Editor** (or Supabase CLI `supabase db push`):
1. `20261224000001_initial_schema.sql` — creates `profiles`, `avatars`, `player_state`, `inventory`, `quest_progress`, `transactions`, strict Row Level Security (RLS) on every table, the private `avatars` Storage bucket, and the signup trigger.
2. `20261224000002_storage_policies.sql` — scopes private `avatars` bucket folders (`<user_id>/*`) to the owning user.

## Environment Variables
Copy `.env.example` to `.env` (never commit `.env`):
- `OFFLINE=false` (server) — enables real Supabase Auth verification & Postgres persistence.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only! **never** put `service_role` in client variables).
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (client public keys).

In Supabase Dashboard → **Authentication → Providers → Email**, keep **Email + Password** enabled. (For quick friend testing, you may optionally disable "Confirm email" during development.)

## Guest / Offline LAN Mode
When `OFFLINE=true` (default when no Supabase keys are set), the server runs entirely with `InMemoryPlayerRepository` so friends on the same Wi-Fi/hotspot can play immediately without internet or a Supabase project.

## Free-Tier Pause & Resume
Supabase free projects automatically **pause after 7 days of low database activity**:
1. Open [https://supabase.com/dashboard](https://supabase.com/dashboard) and select your project.
2. Click **Restore project** (takes ~1–2 minutes).
3. Your tables, RLS policies, accounts, and saved progress remain intact.
4. Refresh the game — the server reconnects automatically.
