-- Ejecutar en una BD Supabase de desarrollo con pgTAP disponible.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'rls-a@example.test'),
  ('00000000-0000-4000-a000-000000000002', 'rls-b@example.test');

select ok(not has_table_privilege('anon', 'public.user_progress', 'select'), 'anon cannot read');
select ok(not has_column_privilege('authenticated', 'public.user_progress', 'revision', 'update'), 'revision is server managed');

set local role anon;
select throws_ok($$select * from public.user_progress$$, '42501', null, 'anon read denied');
select throws_ok(
  $$insert into public.user_progress(user_id) values ('00000000-0000-4000-a000-000000000001')$$,
  '42501', null, 'anon insert denied'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$insert into public.user_progress(user_id, state) values (
    '00000000-0000-4000-a000-000000000001', '{"workout":null,"history":[],"settings":{}}'
  )$$, 'A inserts own row'
);
select is((select count(*) from public.user_progress), 1::bigint, 'A reads own row');
select throws_ok(
  $$insert into public.user_progress(user_id, state) values (
    '00000000-0000-4000-a000-000000000002', '{"workout":null,"history":[],"settings":{}}'
  )$$, '42501', null, 'A cannot insert for B'
);
select lives_ok(
  $$update public.user_progress set state = state where revision = 1$$, 'A updates own row'
);
select is((select revision from public.user_progress), 2::bigint, 'trigger increments revision');
with changed as (update public.user_progress set state = state where revision = 1 returning user_id)
select is((select count(*) from changed), 0::bigint, 'stale revision updates nothing');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
select is((select count(*) from public.user_progress), 0::bigint, 'B cannot read A');
with changed as (
  update public.user_progress set state = state
  where user_id = '00000000-0000-4000-a000-000000000001' returning user_id
)
select is((select count(*) from changed), 0::bigint, 'B cannot update A');
select lives_ok(
  $$insert into public.user_progress(user_id, state) values (
    '00000000-0000-4000-a000-000000000002', '{"workout":null,"history":[],"settings":{}}'
  )$$, 'B inserts own row'
);
select is((select count(*) from public.user_progress), 1::bigint, 'B sees only own row');
select throws_ok($$update public.user_progress set revision = 99$$, '42501', null, 'cannot forge revision');
select throws_ok($$delete from public.user_progress$$, '42501', null, 'delete denied');
reset role;
select is((select count(*) from public.user_progress), 2::bigint, 'both accounts preserved');

select * from finish();
rollback;
