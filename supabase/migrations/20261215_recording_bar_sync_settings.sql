-- Per-recording sync options for bar timings, e.g. which repeats the performers leave out:
-- { "skipRepeats": ["124"] }  (keys are the measure numbers of the :‖ bars)
alter table public.recording_bar_syncs
  add column if not exists settings jsonb not null default '{}'::jsonb;
