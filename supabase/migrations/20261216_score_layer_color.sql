-- One colour for a whole score layer (e.g. Violin I blue, Cello green); null = every mark as drawn
alter table public.score_layers
  add column if not exists color text
  check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
