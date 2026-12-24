-- Campus Life Bengaluru — Phase 4 Initial Schema
-- Tables: profiles, avatars, player_state, inventory, quest_progress, transactions
-- Row Level Security (RLS) is enabled on EVERY table.
-- The server uses the service_role key ONLY (never shipped to clients) to perform
-- authoritative writes on money, stats, inventory, quest progress, and transactions.

create extension if not exists "pgcrypto";

-- Helper to keep updated_at current
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Student' check (char_length(display_name) between 1 and 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2. avatars (face texture metadata only; raw photo never leaves the browser)
create table if not exists public.avatars (
  user_id uuid primary key references auth.users (id) on delete cascade,
  storage_path text,
  skin_tone text not null default '#d8a37c',
  hair_style text not null default 'short',
  hair_color text not null default '#231b17',
  outfit_id text not null default 'terracotta',
  alignment_json jsonb not null default '{}'::jsonb,
  consent_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_avatars_updated_at on public.avatars;
create trigger trg_avatars_updated_at
  before update on public.avatars
  for each row execute function public.set_updated_at();

alter table public.avatars enable row level security;

drop policy if exists "avatars_select_own" on public.avatars;
create policy "avatars_select_own"
  on public.avatars for select
  using (auth.uid() = user_id);

drop policy if exists "avatars_insert_own" on public.avatars;
create policy "avatars_insert_own"
  on public.avatars for insert
  with check (auth.uid() = user_id);

drop policy if exists "avatars_update_own" on public.avatars;
create policy "avatars_update_own"
  on public.avatars for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "avatars_delete_own" on public.avatars;
create policy "avatars_delete_own"
  on public.avatars for delete
  using (auth.uid() = user_id);

-- 3. player_state (server-authoritative position & stats)
create table if not exists public.player_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  x double precision not null default 0,
  y double precision not null default 0,
  z double precision not null default 12,
  yaw double precision not null default 3.141592653589793,
  energy double precision not null default 100 check (energy between 0 and 100),
  hunger double precision not null default 82 check (hunger between 0 and 100),
  money integer not null default 500 check (money >= 0),
  attendance double precision not null default 75 check (attendance between 0 and 100),
  xp integer not null default 0 check (xp >= 0),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_player_state_updated_at on public.player_state;
create trigger trg_player_state_updated_at
  before update on public.player_state
  for each row execute function public.set_updated_at();

alter table public.player_state enable row level security;

drop policy if exists "player_state_select_own" on public.player_state;
create policy "player_state_select_own"
  on public.player_state for select
  using (auth.uid() = user_id);

-- No client insert/update/delete policies: authoritative writes happen via server service_role only.

-- 4. inventory (server-authoritative items)
create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id text not null,
  qty integer not null default 0 check (qty >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, item_id)
);

create index if not exists idx_inventory_user on public.inventory (user_id);

drop trigger if exists trg_inventory_updated_at on public.inventory;
create trigger trg_inventory_updated_at
  before update on public.inventory
  for each row execute function public.set_updated_at();

alter table public.inventory enable row level security;

drop policy if exists "inventory_select_own" on public.inventory;
create policy "inventory_select_own"
  on public.inventory for select
  using (auth.uid() = user_id);

-- 5. quest_progress (NPC quests & faculty quiz scores)
create table if not exists public.quest_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  quest_id text not null,
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed')),
  score integer not null default 0 check (score >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, quest_id)
);

create index if not exists idx_quest_progress_user on public.quest_progress (user_id);

drop trigger if exists trg_quest_progress_updated_at on public.quest_progress;
create trigger trg_quest_progress_updated_at
  before update on public.quest_progress
  for each row execute function public.set_updated_at();

alter table public.quest_progress enable row level security;

drop policy if exists "quest_progress_select_own" on public.quest_progress;
create policy "quest_progress_select_own"
  on public.quest_progress for select
  using (auth.uid() = user_id);

-- 6. transactions (append-only ledger of in-game ₹ purchases & rewards)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('purchase', 'reward', 'quiz', 'stipend', 'refund')),
  amount integer not null,
  item_id text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_created on public.transactions (user_id, created_at desc);

alter table public.transactions enable row level security;

drop policy if exists "transactions_select_own" on public.transactions;
create policy "transactions_select_own"
  on public.transactions for select
  using (auth.uid() = user_id);

-- Private Storage bucket for processed face textures (Phase 7)
-- Server issues short-lived signed URLs to players in the same room.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  524288,
  array['image/png', 'image/webp', 'image/jpeg']
)
on conflict (id) do nothing;

-- Auto-create profile and initial player_state row when a user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(left(trim(new.raw_user_meta_data ->> 'display_name'), 24), ''), 'Student')
  )
  on conflict (id) do nothing;

  insert into public.player_state (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
