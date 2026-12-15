-- Let warmup and core batches load.
-- Warmup rows are paid only and stay sample = false, the same as core.
-- The questions_read policy returns those rows only to a signed-in user with access.
-- The only public questions are the 25 static rows in app/sample-questions.json.
-- This file does not change RLS.

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'questions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%difficulty%'
  loop
    execute format('alter table public.questions drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.questions
  add constraint questions_difficulty_check
  check (difficulty between 1 and 5);

alter table public.questions
  add column tier text not null default 'core';

alter table public.questions
  add constraint questions_tier_check
  check (tier in ('warmup', 'core'));
