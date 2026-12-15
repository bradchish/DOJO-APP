-- Build 38: new clubs start with no belts (they choose a belt system in Settings › Grading).
-- Existing clubs keep their belts; this only changes the default for clubs created from now on.
alter table public.schools alter column belts set default '[]'::jsonb;
