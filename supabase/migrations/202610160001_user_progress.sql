begin;

create table public.user_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{"workout":null,"history":[],"settings":{"rest":90,"tiles":"light"}}'::jsonb,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint progress_state_object check (
    jsonb_typeof(state) = 'object'
    and state ?& array['workout', 'history', 'settings']
    and jsonb_typeof(state->'history') = 'array'
    and jsonb_typeof(state->'settings') = 'object'
    and jsonb_typeof(state->'workout') in ('object', 'null')
  )
);

alter table public.user_progress enable row level security;
revoke all on public.user_progress from public, anon, authenticated;
grant select on public.user_progress to authenticated;
grant insert (user_id, state), update (state) on public.user_progress to authenticated;

create policy "Read own progress" on public.user_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own progress" on public.user_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own progress" on public.user_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.bump_progress_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.bump_progress_revision() from public, anon, authenticated;
create trigger bump_progress_revision before update on public.user_progress
  for each row execute function public.bump_progress_revision();

commit;
