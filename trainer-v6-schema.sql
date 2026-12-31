create table public.trainer_phrase_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 phrase_id text not null check (length(phrase_id) between 1 and 80),
 action text not null check (action in ('add','edit','archive','restore')),
 added_at timestamptz not null,
 event_at timestamptz not null default now(),
 received_at timestamptz not null default now(),
 phrase jsonb not null check (
   jsonb_typeof(phrase)='object' and octet_length(phrase::text)<20000
   and phrase ?& array['id','q','a','c']
   and jsonb_typeof(phrase->'q')='string' and length(phrase->>'q') between 1 and 500
   and jsonb_typeof(phrase->'a')='string' and length(phrase->>'a') between 1 and 500
   and phrase->>'id'=phrase_id and phrase->>'c' in ('0','1','2','3','4')
 ),
 check(event_at>=added_at)
);
create index trainer_phrase_events_owner_date on public.trainer_phrase_events(user_id,event_at,id);
create index trainer_phrase_events_owner_phrase on public.trainer_phrase_events(user_id,phrase_id,event_at desc,id desc);
alter table public.trainer_phrase_events enable row level security;
revoke all on public.trainer_phrase_events from public, anon, authenticated;
grant select,insert on public.trainer_phrase_events to authenticated;
create policy trainer_phrase_events_own_select on public.trainer_phrase_events for select to authenticated using ((select auth.uid())=user_id);
create policy trainer_phrase_events_own_insert on public.trainer_phrase_events for insert to authenticated with check ((select auth.uid())=user_id);

create view public.trainer_phrase_bank with (security_invoker=true) as
select distinct on (user_id,phrase_id) user_id,phrase_id,added_at,event_at as updated_at,action='archive' as archived,
 (phrase->>'c')::int as category,phrase->>'q' as prompt,phrase->>'a' as answer,phrase->>'revision' as revision,action,phrase
from public.trainer_phrase_events order by user_id,phrase_id,event_at desc,id desc;
revoke all on public.trainer_phrase_bank from public,anon,authenticated;
grant select on public.trainer_phrase_bank to authenticated;

create table public.trainer_checks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 cycle_id uuid not null,
 phrase_id text not null check (length(phrase_id) between 1 and 80),
 revision text not null check (length(revision) between 1 and 80),
 checked_at timestamptz not null default now(),
 ok boolean not null,
 seconds double precision not null check(seconds>=0 and seconds<86400),
 first_for_cycle boolean not null,
 first_for_revision boolean not null,
 error_types text[] not null default '{}' check(cardinality(error_types)<=10),
 distractors integer not null default 0 check(distractors in (0,2,3,5))
);
create index trainer_checks_owner_date on public.trainer_checks(user_id,checked_at,id);
create index trainer_checks_owner_phrase on public.trainer_checks(user_id,phrase_id,revision);
alter table public.trainer_checks enable row level security;
revoke all on public.trainer_checks from public,anon,authenticated;
grant select,insert on public.trainer_checks to authenticated;
create policy trainer_checks_own_select on public.trainer_checks for select to authenticated using ((select auth.uid())=user_id);
create policy trainer_checks_own_insert on public.trainer_checks for insert to authenticated with check ((select auth.uid())=user_id);
