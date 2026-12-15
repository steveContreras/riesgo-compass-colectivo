create or replace function public.provision_user_orgs(_user uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare _demo uuid := 'e0615fb0-3d3f-4a82-8b8b-37bfd7aef212'; oid uuid;
begin
  -- Shared sample org: plain owner without area (visible to its admins, sees no risks).
  if exists (select 1 from public.organizations where id = _demo) then
    insert into public.organization_members (organization_id, user_id, role)
      values (_demo, _user, 'owner')
      on conflict (organization_id, user_id) do nothing;
  end if;
  -- Private sample org where the user is admin and can explore full test data.
  insert into public.organizations (name, template, created_by)
    values ('Mi banco de ejemplo', 'retail', _user) returning id into oid;
  insert into public.organization_members (organization_id, user_id, role) values (oid, _user, 'admin');
  update public.profiles set current_org_id = oid where id = _user;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, 'retail', _user);
end $$;

revoke execute on function public.provision_user_orgs(uuid) from public, anon, authenticated;
grant execute on function public.provision_user_orgs(uuid) to service_role;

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
  return new;
end $$;