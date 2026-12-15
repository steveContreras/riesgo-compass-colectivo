CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare _demo uuid := 'e0615fb0-3d3f-4a82-8b8b-37bfd7aef212';
begin
  insert into public.profiles (id, full_name, email) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email);
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin');
  else
    insert into public.user_roles (user_id, role) values (new.id, 'owner');
  end if;
  if exists (select 1 from public.organizations where id = _demo) then
    insert into public.organization_members (organization_id, user_id, role) values (_demo, new.id, 'admin');
    update public.profiles set current_org_id = _demo where id = new.id;
  end if;
  return new;
end $function$;

UPDATE public.organization_members SET role = 'admin' WHERE organization_id = 'e0615fb0-3d3f-4a82-8b8b-37bfd7aef212';