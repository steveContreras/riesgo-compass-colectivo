-- Legacy role system: retired and locked (kept in place for the deployed app).
drop policy if exists "admin delete roles" on public.user_roles;
drop policy if exists "admin insert roles" on public.user_roles;
drop policy if exists "admin update roles" on public.user_roles;
drop policy if exists "read own or admin roles" on public.user_roles;
revoke all on public.user_roles from anon, authenticated;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon, authenticated;
comment on table public.user_roles is 'DEPRECATED: no longer used by the app; roles come from organization_members';
comment on function public.has_role(uuid, public.app_role) is 'DEPRECATED: no longer used; use is_org_admin()';
comment on column public.profiles.area_id is 'DEPRECATED: replaced by organization_members.area_id';

-- profiles.email is read-only for users and mirrors auth.users.
revoke update on public.profiles from anon, authenticated;
grant update (full_name, current_org_id) on public.profiles to authenticated;
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.app_role not null default 'owner',
  area_id uuid references public.areas(id) on delete set null,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
grant select on public.organization_invitations to authenticated;
grant all on public.organization_invitations to service_role;
alter table public.organization_invitations enable row level security;
create policy "admins read org invitations" on public.organization_invitations
  for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));
create unique index organization_invitations_pending_key on public.organization_invitations (organization_id, lower(email)) where accepted_at is null;
create index organization_invitations_pending_email_idx on public.organization_invitations (lower(email)) where accepted_at is null;
create index organization_invitations_area_id_idx on public.organization_invitations (area_id);
create index organization_invitations_invited_by_idx on public.organization_invitations (invited_by);

create or replace function public.apply_invitations(_user uuid, _email text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare inv record; last_org uuid;
begin
  if _email is null then return; end if;
  for inv in
    select id, organization_id, role, area_id from public.organization_invitations
    where lower(email) = lower(_email) and accepted_at is null order by created_at for update
  loop
    insert into public.organization_members (organization_id, user_id, role, area_id)
      values (inv.organization_id, _user, inv.role, inv.area_id)
      on conflict (organization_id, user_id) do update set role = excluded.role, area_id = excluded.area_id;
    update public.organization_invitations set accepted_at = now() where id = inv.id;
    last_org := inv.organization_id;
  end loop;
  if last_org is not null then
    update public.profiles set current_org_id = last_org where id = _user;
  end if;
end $$;
revoke execute on function public.apply_invitations(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_invitations(uuid, text) to service_role;

create or replace function public.add_member_by_email(_email text, _role public.app_role, _area uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare oid uuid := public.current_org_id(); pid uuid; em text := lower(trim(coalesce(_email, '')));
begin
  if oid is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if char_length(em) > 320 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'invalid email'; end if;
  if _area is not null and not exists (select 1 from public.areas where id = _area and organization_id = oid) then raise exception 'invalid area'; end if;
  -- Identity comes from the sign-in system, and only from confirmed emails.
  select u.id into pid from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = em and u.email_confirmed_at is not null limit 1;
  if pid = auth.uid() then return true; end if;
  if pid is not null then
    insert into public.organization_members (organization_id, user_id, role, area_id) values (oid, pid, _role, _area)
      on conflict (organization_id, user_id) do update set role = excluded.role, area_id = excluded.area_id;
    update public.profiles set current_org_id = oid where id = pid and current_org_id is null;
  else
    insert into public.organization_invitations (organization_id, email, role, area_id, invited_by)
      values (oid, em, _role, _area, auth.uid())
      on conflict (organization_id, lower(email)) where accepted_at is null
      do update set role = excluded.role, area_id = excluded.area_id, invited_by = excluded.invited_by, created_at = now();
  end if;
  -- Same answer either way, so it does not reveal whether the email is registered.
  return true;
end $$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.profiles (id, full_name, email)
    values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email);
  perform public.provision_user_orgs(new.id);
  if new.email_confirmed_at is not null then
    perform public.apply_invitations(new.id, new.email);
  end if;
  return new;
end $$;

create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  begin
    if new.email is distinct from old.email then
      update public.profiles set email = new.email where id = new.id;
    end if;
    if new.email_confirmed_at is not null and (old.email_confirmed_at is null or new.email is distinct from old.email) then
      perform public.apply_invitations(new.id, new.email);
    end if;
  exception when others then
    -- Never block sign-in or email confirmation because of this bookkeeping.
    raise warning 'handle_user_email_change failed for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

create trigger on_auth_user_email_updated
  after update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_user_email_change();