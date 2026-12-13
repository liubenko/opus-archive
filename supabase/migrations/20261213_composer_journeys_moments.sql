-- Living composers on /explore: where a composer was (journeys) and what they
-- said or did (moments: first-person posts, real letter excerpts, milestones).

create table public.composer_journeys (
  id bigint generated always as identity primary key,
  composer_id bigint not null references public.composers(id) on delete cascade,
  start_date date not null,
  end_date date,
  place text not null,
  latitude double precision not null,
  longitude double precision not null,
  kind text not null default 'stay' check (kind in ('home', 'stay', 'visit')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index composer_journeys_composer_idx on public.composer_journeys (composer_id, start_date);

create table public.composer_moments (
  id bigint generated always as identity primary key,
  composer_id bigint not null references public.composers(id) on delete cascade,
  moment_date date not null,
  date_precision text not null default 'day' check (date_precision in ('day', 'month', 'year')),
  kind text not null check (kind in ('post', 'letter', 'milestone')),
  body text not null,
  -- true = first-person paraphrase written by us; false = verbatim quote or plain fact
  is_paraphrase boolean not null default false,
  recipient text,
  source text,
  source_url text,
  place text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- letters must be real quotes with a source
  check (kind <> 'letter' or (is_paraphrase = false and source is not null))
);
create index composer_moments_composer_idx on public.composer_moments (composer_id, moment_date);

alter table public.composer_journeys enable row level security;
alter table public.composer_moments enable row level security;

create policy "Journeys are public" on public.composer_journeys for select using (true);
create policy "Admins manage journeys" on public.composer_journeys for all
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

create policy "Moments are public" on public.composer_moments for select using (true);
create policy "Admins manage moments" on public.composer_moments for all
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

grant select on public.composer_journeys to anon, authenticated;
grant insert, update, delete on public.composer_journeys to authenticated;
grant all on public.composer_journeys to service_role;
grant select on public.composer_moments to anon, authenticated;
grant insert, update, delete on public.composer_moments to authenticated;
grant all on public.composer_moments to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
