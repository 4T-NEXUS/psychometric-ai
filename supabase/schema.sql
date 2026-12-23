-- Psychometric AI. Not applied to a live project yet.
-- The public site ships only app/sample-questions.json.
-- Paid questions live in public.questions. RLS returns them only to a user
-- with a valid, unrevoked entitlements row. sample rows are not that bank.
-- Service role bypasses RLS and is the only writer for entitlements.
-- The anon key in app/config.js must never be the service role key.

create extension if not exists pgcrypto;

create table public.passages (
  id text primary key,
  body text not null,
  topic text not null,
  created_at timestamptz not null default now()
);

create table public.questions (
  id text primary key,
  kind text not null check (kind in ('mcq', 'writing')),
  domain text not null check (domain in ('quant', 'verbal', 'writing')),
  topic text not null,
  difficulty int not null check (difficulty between 1 and 3),
  stem text not null,
  choices jsonb,
  answer int check (answer between 0 and 3),
  explanation text,
  example_draft text,
  passage_id text references public.passages (id),
  status text not null default 'active' check (status in ('active', 'closed', 'sample')),
  sample boolean not null default false,
  created_at timestamptz not null default now(),
  check (
    (kind = 'mcq' and choices is not null and answer is not null and explanation is not null)
    or (kind = 'writing' and example_draft is not null)
  )
);

create table public.entitlements (
  email text primary key,
  expires_at timestamptz not null,
  source text not null default 'manual' check (source in ('manual', 'grow', 'paypal')),
  payment_ref text unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (email = lower(email))
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  email text not null,
  kind text not null check (kind in ('practice', 'mini', 'mistakes')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  check (email = lower(email))
);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  email text not null,
  prompt_id text,
  body text not null,
  updated_at timestamptz not null default now(),
  check (email = lower(email))
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  email text not null,
  question_id text not null references public.questions (id),
  note text,
  created_at timestamptz not null default now(),
  check (email = lower(email)),
  unique (user_id, question_id)
);

create index reports_question_idx on public.reports (question_id);
create index attempts_user_idx on public.attempts (user_id, created_at desc);

alter table public.passages enable row level security;
alter table public.questions enable row level security;
alter table public.entitlements enable row level security;
alter table public.attempts enable row level security;
alter table public.drafts enable row level security;
alter table public.reports enable row level security;

revoke all on public.passages, public.questions, public.entitlements, public.attempts, public.drafts, public.reports from anon, public;

create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.entitlements e
    where lower(e.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and e.revoked_at is null
      and e.expires_at > now()
  );
$$;

revoke all on function public.has_access() from public, anon;
grant execute on function public.has_access() to authenticated;

create or replace function public.close_reported_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    select count(*) from public.reports r where r.question_id = new.question_id
  ) >= 2 then
    update public.questions
      set status = 'closed'
      where id = new.question_id
        and status = 'active';
  end if;
  return new;
end;
$$;

revoke all on function public.close_reported_question() from public, anon;

create trigger reports_close_question
  after insert on public.reports
  for each row execute function public.close_reported_question();

create policy passages_read on public.passages
  for select to authenticated
  using (public.has_access());

create policy questions_read on public.questions
  for select to authenticated
  using (public.has_access() and status = 'active' and sample = false);

create policy entitlements_read_own on public.entitlements
  for select to authenticated
  using (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and revoked_at is null
    and expires_at > now()
  );

create policy attempts_read_own on public.attempts
  for select to authenticated
  using (user_id = auth.uid() and public.has_access());

create policy attempts_insert_own on public.attempts
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and public.has_access()
  );

create policy drafts_own on public.drafts
  for all to authenticated
  using (user_id = auth.uid() and public.has_access())
  with check (
    user_id = auth.uid()
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and public.has_access()
  );

create policy reports_read_own on public.reports
  for select to authenticated
  using (user_id = auth.uid() and public.has_access());

create policy reports_insert_own on public.reports
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and public.has_access()
  );

grant select on public.passages, public.questions, public.entitlements to authenticated;
grant select, insert on public.attempts to authenticated;
grant select, insert, update, delete on public.drafts to authenticated;
grant select, insert on public.reports to authenticated;
