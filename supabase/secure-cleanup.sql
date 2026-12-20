-- Run as the database owner in Supabase SQL Editor.
-- No data changes, no cleanup calls and no changes to cron schedules.
begin;
do $secure$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f'
      and p.proname in ('scrub_old_data','delete_inactive_users')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated',fn);
    if has_function_privilege('anon',fn::oid,'EXECUTE') or
       has_function_privilege('authenticated',fn::oid,'EXECUTE') then
      raise exception 'Inherited cleanup privileges remain on %',fn;
    end if;
  end loop;
  if to_regclass('public.protected_accounts') is not null then
    alter table public.protected_accounts enable row level security;
    revoke all privileges on table public.protected_accounts from public, anon, authenticated;
  end if;
end
$secure$;
commit;

-- Both columns must be false for each installed function.
select p.oid::regprocedure as routine,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_access,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as signed_in_access
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prokind='f'
  and p.proname in ('scrub_old_data','delete_inactive_users');
