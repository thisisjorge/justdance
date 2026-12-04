-- ============================================================================
-- JUST PARTY — Supabase PostgreSQL Schema & Realtime Setup (MVP)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- Lembre-se de ativar "Anonymous Sign-Ins" em Authentication > Providers.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Tabela de Salas (`rooms`)
-- ----------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_player_id text not null,
  current_song_id text not null default 'neon-pulse',
  status text not null default 'lobby' check (status in ('lobby', 'countdown', 'playing', 'finished')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_code on public.rooms (code);

-- ----------------------------------------------------------------------------
-- 2. Tabela de Jogadores na Sala (`players`)
-- ----------------------------------------------------------------------------
create table if not exists public.players (
  id text primary key,
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid,
  nickname text not null,
  role text not null check (role in ('webcam', 'mobile', 'spectator')),
  color text not null default '#FF2E88',
  score integer not null default 0,
  stars numeric(3, 1) not null default 0,
  is_megastar boolean not null default false,
  is_connected boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_players_room_id on public.players (room_id);

-- ----------------------------------------------------------------------------
-- 3. Tabela de Mensagens e Reações (`messages`)
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  player_id text not null,
  nickname text not null,
  content text not null,
  type text not null default 'chat' check (type in ('chat', 'reaction', 'system')),
  reaction_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_room_created on public.messages (room_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. Tabela de Recordes por Música (`leaderboard`)
-- ----------------------------------------------------------------------------
create table if not exists public.leaderboard (
  id uuid primary key default gen_random_uuid(),
  song_id text not null,
  song_title text not null,
  player_nickname text not null,
  user_id uuid,
  score integer not null check (score >= 0),
  stars numeric(3, 1) not null default 0,
  is_megastar boolean not null default false,
  perfect_count integer not null default 0,
  gold_moves_hit integer not null default 0,
  input_mode text not null check (input_mode in ('webcam', 'mobile', 'spectator')),
  room_code text,
  achieved_at timestamptz not null default now()
);

create index if not exists idx_leaderboard_song_score on public.leaderboard (song_id, score desc);

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) — Políticas Liberadas para MVP
-- Nota de Produção: em produção, restrinja updates/deletes usando auth.uid() = user_id.
-- ----------------------------------------------------------------------------
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.messages enable row level security;
alter table public.leaderboard enable row level security;

drop policy if exists "MVP open access on rooms" on public.rooms;
create policy "MVP open access on rooms"
  on public.rooms
  for all
  using (true)
  with check (true);

drop policy if exists "MVP open access on players" on public.players;
create policy "MVP open access on players"
  on public.players
  for all
  using (true)
  with check (true);

drop policy if exists "MVP open access on messages" on public.messages;
create policy "MVP open access on messages"
  on public.messages
  for all
  using (true)
  with check (true);

drop policy if exists "MVP open access on leaderboard" on public.leaderboard;
create policy "MVP open access on leaderboard"
  on public.leaderboard
  for all
  using (true)
  with check (true);

-- ----------------------------------------------------------------------------
-- 6. Publicação Supabase Realtime (Postgres Changes)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.rooms;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.players;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.messages;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
