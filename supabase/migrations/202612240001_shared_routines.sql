begin;

-- Rutinas compartidas por correo. Cada fila es una copia independiente de la rutina;
-- su UUID aleatorio actúa como token del enlace de importación.
create table public.shared_routines (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recipient_email text not null,
  routine jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  constraint shared_recipient_email check (
    recipient_email = lower(btrim(recipient_email))
    and char_length(recipient_email) between 3 and 254
    and recipient_email like '%_@_%'
  ),
  constraint shared_routine_shape check (
    jsonb_typeof(routine) = 'object'
    and jsonb_typeof(routine->'name') = 'string'
    and char_length(routine->>'name') between 1 and 80
    and jsonb_typeof(routine->'exercises') = 'array'
    and jsonb_array_length(routine->'exercises') between 1 and 50
    and pg_column_size(routine) <= 32768
  )
);

create index shared_routines_owner_created on public.shared_routines (owner_id, created_at desc);

alter table public.shared_routines enable row level security;
revoke all on public.shared_routines from public, anon, authenticated;
grant select, delete on public.shared_routines to authenticated;
grant insert (recipient_email, routine) on public.shared_routines to authenticated;

create policy "Read own shares" on public.shared_routines
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Insert own shares" on public.shared_routines
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Delete own shares" on public.shared_routines
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Límite de envíos: 10 por usuario y hora.
create function public.limit_routine_shares()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shared_routines
      where owner_id = new.owner_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'share_rate_limited' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_routine_shares() from public, anon, authenticated;
create trigger limit_routine_shares before insert on public.shared_routines
  for each row execute function public.limit_routine_shares();

-- Devuelve la rutina al destinatario autenticado y marca el enlace como usado.
-- Es idempotente para el mismo usuario (por si falló el guardado en su estado).
create function public.claim_shared_routine(share_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mail text := lower(coalesce(auth.jwt()->>'email', ''));
  share public.shared_routines;
begin
  if uid is null then
    raise exception 'share_not_authenticated' using errcode = '28000';
  end if;
  select * into share from public.shared_routines where id = share_id for update;
  if not found or share.expires_at < now() then
    raise exception 'share_not_found' using errcode = 'P0002';
  end if;
  if share.recipient_email <> mail then
    raise exception 'share_wrong_recipient' using errcode = '42501';
  end if;
  if share.accepted_by is not null and share.accepted_by <> uid then
    raise exception 'share_already_used' using errcode = 'P0001';
  end if;
  update public.shared_routines
    set accepted_by = uid, accepted_at = coalesce(accepted_at, now())
    where id = share_id;
  return share.routine;
end;
$$;

revoke all on function public.claim_shared_routine(uuid) from public, anon, authenticated;
grant execute on function public.claim_shared_routine(uuid) to authenticated;

commit;
