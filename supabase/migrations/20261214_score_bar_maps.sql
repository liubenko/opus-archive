-- Bar maps: where each bar of a movement sits on a PDF score file, and when
-- each bar sounds in a recording. Bars are keyed by their MusicXML measure
-- number, so one recording sync works for every PDF edition mapped to it.

create table if not exists public.score_file_bar_maps (
  id bigint generated always as identity primary key,
  score_file_id bigint not null references public.score_files(id) on delete cascade,
  movement_number integer not null default 1,
  -- Ordered measures of the movement, from MusicXML or a typed bar count:
  -- [{ "n": "0", "beats": 0.5 }, { "n": "1", "beats": 1.5 }, ...] (beats in quarter notes)
  measures jsonb not null default '[]'::jsonb,
  -- One box per measure, same order, in registry (canonical) page numbers and
  -- normalized 0..1 page coordinates: [{ "p": 1, "x0": .., "x1": .., "y0": .., "y1": .. }]
  bars jsonb not null default '[]'::jsonb,
  musicxml_source text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (score_file_id, movement_number)
);

create table if not exists public.recording_bar_syncs (
  id bigint generated always as identity primary key,
  recording_id bigint not null references public.work_recordings(id) on delete cascade,
  movement_number integer not null default 1,
  -- Tapped bar starts in time order: [{ "m": "12", "sec": 451.2 }]
  points jsonb not null default '[]'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (recording_id, movement_number)
);

alter table public.score_file_bar_maps enable row level security;
alter table public.recording_bar_syncs enable row level security;

create policy "Bar maps are publicly readable"
  on public.score_file_bar_maps for select to anon, authenticated using (true);
create policy "Admins insert bar maps"
  on public.score_file_bar_maps for insert to authenticated
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));
create policy "Admins update bar maps"
  on public.score_file_bar_maps for update to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));
create policy "Admins delete bar maps"
  on public.score_file_bar_maps for delete to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

create policy "Bar syncs are publicly readable"
  on public.recording_bar_syncs for select to anon, authenticated using (true);
create policy "Admins insert bar syncs"
  on public.recording_bar_syncs for insert to authenticated
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));
create policy "Admins update bar syncs"
  on public.recording_bar_syncs for update to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));
create policy "Admins delete bar syncs"
  on public.recording_bar_syncs for delete to authenticated
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

grant select on public.score_file_bar_maps to anon, authenticated;
grant insert, update, delete on public.score_file_bar_maps to authenticated;
grant all on public.score_file_bar_maps to service_role;
grant select on public.recording_bar_syncs to anon, authenticated;
grant insert, update, delete on public.recording_bar_syncs to authenticated;
grant all on public.recording_bar_syncs to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
