
-- ===== 1. Home organization =====
create table public.app_settings (
  id boolean primary key default true check (id),
  home_organization_id uuid references public.organizations(id)
);
insert into public.app_settings (id) values (true);
revoke all on public.app_settings from public, anon, authenticated;
grant select on public.app_settings to authenticated;
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;
create policy "read settings" on public.app_settings for select to authenticated using (true);

create or replace function public.home_org_id() returns uuid language sql stable security definer set search_path = public as $$
  select home_organization_id from public.app_settings
$$;
revoke execute on function public.home_org_id() from public, anon;
grant execute on function public.home_org_id() to authenticated, service_role;

-- With a home organization, it is the active organization of its members and nobody else has one.
create or replace function public.current_org_id() returns uuid language sql stable security definer set search_path = public as $$
  select case when public.home_org_id() is not null then
    (select m.organization_id from public.organization_members m where m.organization_id = public.home_org_id() and m.user_id = auth.uid())
  else
    (select m.organization_id from public.profiles p join public.organization_members m on m.organization_id = p.current_org_id and m.user_id = p.id where p.id = auth.uid())
  end
$$;
create or replace function public.is_org_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m where m.organization_id = public.current_org_id() and m.user_id = auth.uid() and m.role::text = 'admin')
$$;
-- Risk department staff: administrators and risk analysts.
create or replace function public.is_org_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m where m.organization_id = public.current_org_id() and m.user_id = auth.uid() and m.role::text in ('admin', 'analyst'))
$$;
revoke execute on function public.is_org_staff() from public, anon;
grant execute on function public.is_org_staff() to authenticated, service_role;
create or replace function public.user_area_id() returns uuid language sql stable security definer set search_path = public as $$
  select m.area_id from public.organization_members m where m.organization_id = public.current_org_id() and m.user_id = auth.uid()
$$;
create or replace function public.user_org_ids() returns setof uuid language sql stable security definer set search_path = public as $$
  select organization_id from public.organization_members
  where user_id = auth.uid() and (public.home_org_id() is null or organization_id = public.home_org_id())
$$;

-- Run from the database console: select public.set_home_organization('<organization id>'); null goes back to sample organizations.
create or replace function public.set_home_organization(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_org is not null and not exists (select 1 from public.organizations where id = p_org) then
    raise exception 'organization not found';
  end if;
  update public.app_settings set home_organization_id = p_org;
  if p_org is null then return; end if;
  insert into public.organization_members (organization_id, user_id, role)
    select p_org, p.id, 'owner' from public.profiles p
    on conflict (organization_id, user_id) do nothing;
  update public.profiles set current_org_id = p_org where current_org_id is distinct from p_org;
end $$;
revoke execute on function public.set_home_organization(uuid) from public, anon, authenticated;
grant execute on function public.set_home_organization(uuid) to service_role;


create or replace function public.provision_user_orgs(_user uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare _demo uuid := 'e0615fb0-3d3f-4a82-8b8b-37bfd7aef212'; oid uuid;
begin
  -- One organization per installation: no sample organizations, the new user joins the home organization.
  if public.home_org_id() is not null then
    insert into public.organization_members (organization_id, user_id, role)
      values (public.home_org_id(), _user, 'owner')
      on conflict (organization_id, user_id) do nothing;
    update public.profiles set current_org_id = public.home_org_id() where id = _user;
    return;
  end if;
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

create or replace function public.create_organization(_name text, _template text default 'blank') returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); oid uuid; tpl text := case when _template in ('retail','fintech') then _template else 'blank' end;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if public.home_org_id() is not null then raise exception 'not allowed'; end if;
  if char_length(trim(coalesce(_name,''))) = 0 then raise exception 'name required'; end if;
  insert into public.organizations (name, template, created_by) values (left(trim(_name),120), tpl, uid) returning id into oid;
  insert into public.organization_members (organization_id, user_id, role) values (oid, uid, 'admin');
  update public.profiles set current_org_id = oid where id = uid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, uid);
  return oid;
end $$;

CREATE OR REPLACE FUNCTION public.reset_demo_data()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare oid uuid := public.current_org_id(); tpl text;
begin
  if oid is null or not public.is_org_admin() or oid = public.home_org_id() then raise exception 'not allowed'; end if;
  select template into tpl from public.organizations where id = oid;
  if tpl not in ('retail','fintech') then raise exception 'not a sample organization'; end if;
  perform set_config('app.allow_risk_delete', '1', true);
  delete from public.notifications where risk_id in (select id from public.risks where organization_id = oid)
    or event_id in (select id from public.events where organization_id = oid);
  delete from public.action_plan_updates where plan_id in (select id from public.action_plans where organization_id = oid);
  delete from public.action_plans where organization_id = oid;
  delete from public.risk_changes where risk_id in (select id from public.risks where organization_id = oid);
  delete from public.events where organization_id = oid;
  delete from public.risks where organization_id = oid;
  perform set_config('app.allow_risk_delete', '', true);
  update public.organization_members set area_id = null where organization_id = oid;
  delete from public.event_types where organization_id = oid;
  delete from public.business_lines where organization_id = oid;
  delete from public.risk_types where organization_id = oid;
  delete from public.risk_factors where organization_id = oid;
  delete from public.processes where organization_id = oid;
  delete from public.areas where organization_id = oid;
  delete from public.management_units where organization_id = oid;
  delete from public.impact_categories where organization_id = oid;
  delete from public.risk_categories where organization_id = oid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, auth.uid());
end $function$;


-- ===== 2. Staff (admin or analyst) for Risk work; admin only for users, catalogs, weights and settings =====
alter policy "read action plans" on public.action_plans using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or responsible_id = (select auth.uid()) or risk_id in (select id from public.risks)));
alter policy "read areas" on public.areas using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or id = (select public.user_area_id())));
alter policy "read processes" on public.processes using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or area_id = (select public.user_area_id()) or management_unit_id = (select a.management_unit_id from public.areas a where a.id = (select public.user_area_id()))));
alter policy "read events" on public.events using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or reported_by = (select auth.uid()) or risk_id in (select id from public.risks)));
alter policy "read risks" on public.risks using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or area_id = (select public.user_area_id())));
alter policy "delete risks" on public.risks using ((organization_id = (select public.current_org_id())) and status = 'borrador' and ((select public.is_org_staff()) or area_id = (select public.user_area_id())));
alter policy "insert risks" on public.risks with check ((organization_id = (select public.current_org_id())) and area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or (area_id = (select public.user_area_id()) and created_by = (select auth.uid()) and status = 'borrador')));
alter policy "update risks" on public.risks
  using ((organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or (area_id = (select public.user_area_id()) and status = 'borrador')))
  with check ((organization_id = (select public.current_org_id())) and area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id())) and ((select public.is_org_staff()) or (area_id = (select public.user_area_id()) and status in ('borrador', 'enviado'))));
alter policy "delete controls" on public.controls using (risk_id in (select r.id from public.risks r where (select public.is_org_staff()) or r.status = 'borrador'));
alter policy "insert controls" on public.controls with check (risk_id in (select r.id from public.risks r where (select public.is_org_staff()) or r.status = 'borrador'));
alter policy "update controls" on public.controls using (risk_id in (select r.id from public.risks r where (select public.is_org_staff()) or r.status = 'borrador'));
-- Analysts read who the members are (reporter names, plan responsibles); only admins change them.
alter policy "read own or org profiles" on public.profiles using (id = (select auth.uid()) or ((select public.is_org_staff()) and id in (select m.user_id from public.organization_members m where m.organization_id = (select public.current_org_id()))));
alter policy "read members" on public.organization_members using (user_id = (select auth.uid()) or (organization_id = (select public.current_org_id()) and (select public.is_org_staff())));

-- ===== 3. Taking and reassigning =====
alter table public.risks add column assigned_to uuid references public.profiles(id) on delete set null, add column assigned_at timestamptz, add column assigned_name text;
alter table public.events add column assigned_to uuid references public.profiles(id) on delete set null, add column assigned_at timestamptz, add column assigned_name text;
create index risks_assigned_to_idx on public.risks (assigned_to);
create index events_assigned_to_idx on public.events (assigned_to);
alter table public.notifications add column taken_by_name text;

create or replace function public.assign_text(_old text, _new text, _actor text, _self boolean) returns text language sql immutable set search_path = public as $$
  select case
    when _new is null then 'Asignación de ' || coalesce(_old, '—') || ' quitada por ' || coalesce(_actor, '—')
    when _old is null and _self then 'Tomado por ' || _new
    when _old is null then 'Asignado a ' || _new || ' por ' || coalesce(_actor, '—')
    else 'Reasignado de ' || _old || ' a ' || _new || ' por ' || coalesce(_actor, '—') end
$$;
-- The other staff's alerts for a taken item are closed and show who has it.
create or replace function public.item_taken(_kind text, _id uuid, _by uuid, _name text) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.notifications n set read = true, taken_by_name = _name
    where n.user_id <> _by and n.kind in ('submitted', 'event')
      and ((_kind = 'risk' and n.risk_id = _id) or (_kind = 'event' and n.event_id = _id));
end $$;
revoke execute on function public.assign_text(text, text, text, boolean), public.item_taken(text, uuid, uuid, text) from public, anon, authenticated;

create or replace function public.take_item(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); org uuid := public.current_org_id(); who text; r public.risks; e public.events;
begin
  if uid is null or org is null or not public.is_org_staff() then raise exception 'not allowed'; end if;
  select coalesce(nullif(trim(full_name), ''), email) into who from public.profiles where id = uid;
  if p_kind = 'risk' then
    select * into r from public.risks where id = p_id and organization_id = org for update;
    if not found then raise exception 'not allowed'; end if;
    if r.assigned_to = uid then return; end if;
    if r.assigned_to is not null then raise exception 'taken by %', coalesce(r.assigned_name, '—'); end if;
    -- log_risk_change writes the history row and closes the other staff's alerts.
    perform set_config('app.assign_item', '1', true);
    update public.risks set assigned_to = uid, assigned_at = now(), assigned_name = who where id = r.id;
    perform set_config('app.assign_item', '', true);
  elsif p_kind = 'event' then
    select * into e from public.events where id = p_id and organization_id = org for update;
    if not found then raise exception 'not allowed'; end if;
    if e.assigned_to = uid then return; end if;
    if e.assigned_to is not null then raise exception 'taken by %', coalesce(e.assigned_name, '—'); end if;
    update public.events set assigned_to = uid, assigned_at = now(), assigned_name = who,
      review_note = left(concat_ws(' — ', review_note, public.assign_text(null, who, who, true)), 2000) where id = e.id;
    perform public.item_taken('event', e.id, uid, who);
  else
    raise exception 'unknown kind';
  end if;
end $$;
revoke execute on function public.take_item(text, uuid) from public, anon;
grant execute on function public.take_item(text, uuid) to authenticated, service_role;

create or replace function public.assign_item(p_kind text, p_id uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); org uuid := public.current_org_id(); who text; target text; r public.risks; e public.events;
begin
  if uid is null or org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if p_user is not null then
    if not exists (select 1 from public.organization_members m where m.organization_id = org and m.user_id = p_user and m.role::text in ('admin', 'analyst')) then
      raise exception 'not a Risk staff member of this organization';
    end if;
    select coalesce(nullif(trim(full_name), ''), email) into target from public.profiles where id = p_user;
  end if;
  select coalesce(nullif(trim(full_name), ''), email) into who from public.profiles where id = uid;
  if p_kind = 'risk' then
    select * into r from public.risks where id = p_id and organization_id = org for update;
    if not found then raise exception 'not allowed'; end if;
    if r.assigned_to is not distinct from p_user then return; end if;
    perform set_config('app.assign_item', '1', true);
    update public.risks set assigned_to = p_user, assigned_at = case when p_user is null then null else now() end, assigned_name = target where id = r.id;
    perform set_config('app.assign_item', '', true);
    if p_user is not null and p_user <> uid then
      insert into public.notifications (user_id, risk_id, kind, message) values (p_user, r.id, 'assigned', left('R' || r.code || ' · ' || r.risk, 300));
    end if;
  elsif p_kind = 'event' then
    select * into e from public.events where id = p_id and organization_id = org for update;
    if not found then raise exception 'not allowed'; end if;
    if e.assigned_to is not distinct from p_user then return; end if;
    update public.events set assigned_to = p_user, assigned_at = case when p_user is null then null else now() end, assigned_name = target,
      review_note = left(concat_ws(' — ', review_note, public.assign_text(e.assigned_name, target, who, p_user = uid)), 2000) where id = e.id;
    if p_user is not null then
      perform public.item_taken('event', e.id, p_user, target);
      if p_user <> uid then
        insert into public.notifications (user_id, event_id, kind, message) values (p_user, e.id, 'assigned', left(e.description, 300));
      end if;
    end if;
  else
    raise exception 'unknown kind';
  end if;
end $$;
revoke execute on function public.assign_item(text, uuid, uuid) from public, anon;
grant execute on function public.assign_item(text, uuid, uuid) to authenticated, service_role;


CREATE OR REPLACE FUNCTION public.save_risk(p_risk uuid DEFAULT NULL::uuid, p_fields jsonb DEFAULT '{}'::jsonb, p_controls jsonb DEFAULT '[]'::jsonb, p_status risk_status DEFAULT NULL::risk_status, p_reason text DEFAULT NULL::text, p_clear_review boolean DEFAULT false)
 RETURNS TABLE(id uuid, code integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.current_org_id();
  v_adm boolean := public.is_org_staff();
  v_uarea uuid := public.user_area_id();
  v_creating boolean := p_risk is null;
  v_r public.risks;
  v_f jsonb;
  v_rid uuid;
  v_st public.risk_status;
  v_area uuid;
  v_proc uuid;
  v_cat uuid;
  v_prob integer;
  v_imp jsonb;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_c jsonb;
  v_oc public.controls;
  v_cid uuid;
  v_keep uuid[] := '{}';
  v_changes jsonb := '[]'::jsonb;
  v_d text;
  v_g integer;
  v_e integer;
  v_cost numeric;
  v_new jsonb;
  v_ext text;
begin
  if v_uid is null or v_org is null then raise exception 'not allowed'; end if;
  p_fields := coalesce(p_fields, '{}'::jsonb);
  p_controls := coalesce(p_controls, '[]'::jsonb);
  if jsonb_typeof(p_fields) <> 'object' or jsonb_typeof(p_controls) <> 'array' or jsonb_array_length(p_controls) > 100 then
    raise exception 'invalid input';
  end if;

  if v_creating then
    v_f := jsonb_build_object('activity', '', 'risk', '', 'cause', '', 'consequence', '', 'probability', 1, 'impacts', '{}'::jsonb) || p_fields;
  else
    select x.* into v_r from public.risks x where x.id = p_risk and x.organization_id = v_org for update;
    if not found then raise exception 'not allowed'; end if;
    -- Same as the update policy: owners edit only drafts in their own area.
    if not v_adm and not (v_uarea is not null and v_r.area_id = v_uarea and v_r.status = 'borrador') then
      raise exception 'not allowed';
    end if;
    -- Taken by another analyst: only that analyst or an administrator may change it.
    if v_adm and not public.is_org_admin() and v_r.assigned_to is not null and v_r.assigned_to <> v_uid then
      raise exception 'taken by %', coalesce(v_r.assigned_name, '—');
    end if;
    v_f := to_jsonb(v_r) || p_fields;
    v_rid := v_r.id;
  end if;

  v_area := nullif(v_f ->> 'area_id', '')::uuid;
  v_proc := nullif(v_f ->> 'process_id', '')::uuid;
  v_cat := nullif(v_f ->> 'category_id', '')::uuid;
  v_prob := (v_f ->> 'probability')::integer;
  v_imp := coalesce(v_f -> 'impacts', '{}'::jsonb);
  v_st := coalesce(p_status, case when v_creating then 'borrador'::public.risk_status else v_r.status end);

  if v_area is null or not exists (select 1 from public.areas a where a.id = v_area and a.organization_id = v_org) then
    raise exception 'area not found in this organization';
  end if;
  if v_proc is not null and not exists (select 1 from public.processes p where p.id = v_proc and p.organization_id = v_org) then
    raise exception 'process not found in this organization';
  end if;
  if v_cat is not null and not exists (select 1 from public.risk_categories c where c.id = v_cat and c.organization_id = v_org) then
    raise exception 'category not found in this organization';
  end if;
  if v_prob is null or v_prob not between 1 and 5 then raise exception 'invalid probability'; end if;
  if jsonb_typeof(v_imp) <> 'object' or exists (
      select 1 from jsonb_each(v_imp) e where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 1 and 5) then
    raise exception 'invalid impacts';
  end if;
  v_ext := left(nullif(trim(coalesce(v_f ->> 'external_code', '')), ''), 60);
  if v_ext is not null and exists (select 1 from public.risks x where x.organization_id = v_org and x.external_code = v_ext and x.id is distinct from v_rid) then
    raise exception 'bank code already used by another risk';
  end if;
  if nullif(v_f ->> 'treatment', '') is not null and (v_f ->> 'treatment') not in ('evitar', 'mitigar', 'compartir', 'aceptar') then
    raise exception 'invalid treatment';
  end if;
  if not v_adm then
    if v_uarea is null or v_area <> v_uarea or v_st not in ('borrador', 'enviado') or coalesce(p_clear_review, false) then
      raise exception 'not allowed';
    end if;
  end if;

  if v_creating then
    insert into public.risks (organization_id, area_id, process_id, category_id, created_by, activity, risk, cause, consequence, probability, impacts, status,
        risk_type_id, management_unit_id, event_type_id, factor_id, business_line_id, treatment, external_code)
      values (v_org, v_area, v_proc, v_cat, v_uid, left(coalesce(v_f ->> 'activity', ''), 2000), left(coalesce(v_f ->> 'risk', ''), 2000),
        left(coalesce(v_f ->> 'cause', ''), 2000), left(coalesce(v_f ->> 'consequence', ''), 2000), v_prob, v_imp, 'borrador',
        nullif(v_f ->> 'risk_type_id', '')::uuid, nullif(v_f ->> 'management_unit_id', '')::uuid, nullif(v_f ->> 'event_type_id', '')::uuid,
        nullif(v_f ->> 'factor_id', '')::uuid, nullif(v_f ->> 'business_line_id', '')::uuid, nullif(v_f ->> 'treatment', ''), v_ext)
      returning risks.id into v_rid;
  end if;

  for v_c in select t.value from jsonb_array_elements(p_controls) t loop
    v_d := left(trim(coalesce(v_c ->> 'description', '')), 1000);
    if v_d = '' then continue; end if;
    v_g := (v_c ->> 'design')::integer;
    v_e := (v_c ->> 'effectiveness')::integer;
    v_cost := nullif(v_c ->> 'annual_cost', '')::numeric;
    if v_g is null or v_e is null or v_g not between 1 and 3 or v_e not between 1 and 3 or v_cost < 0 then
      raise exception 'invalid control';
    end if;
    v_new := jsonb_build_object('description', v_d, 'design', v_g, 'effectiveness', v_e, 'annual_cost', v_cost);
    v_cid := case when v_creating then null else nullif(v_c ->> 'id', '')::uuid end;
    if v_cid is null then
      insert into public.controls (risk_id, description, design, effectiveness, annual_cost)
        values (v_rid, v_d, v_g, v_e, v_cost) returning controls.id into v_cid;
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'control', 'old', null, 'new', v_new));
    else
      select k.* into v_oc from public.controls k where k.id = v_cid and k.risk_id = v_rid;
      if not found then raise exception 'control not found'; end if;
      if v_oc.description <> v_d or v_oc.design <> v_g or v_oc.effectiveness <> v_e or v_oc.annual_cost is distinct from v_cost then
        update public.controls k set description = v_d, design = v_g, effectiveness = v_e, annual_cost = v_cost where k.id = v_cid;
        v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'control',
          'old', jsonb_build_object('description', v_oc.description, 'design', v_oc.design, 'effectiveness', v_oc.effectiveness, 'annual_cost', v_oc.annual_cost),
          'new', v_new));
      end if;
    end if;
    v_keep := v_keep || v_cid;
  end loop;

  if not v_creating then
    for v_oc in select k.* from public.controls k where k.risk_id = v_rid and k.id <> all (v_keep) order by k.created_at, k.id loop
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'control',
        'old', jsonb_build_object('description', v_oc.description, 'design', v_oc.design, 'effectiveness', v_oc.effectiveness, 'annual_cost', v_oc.annual_cost),
        'new', null));
    end loop;
    delete from public.controls k where k.risk_id = v_rid and k.id <> all (v_keep);
  end if;

  if v_creating then
    if v_st <> 'borrador' then
      update public.risks x set status = v_st, change_reason = left(v_reason, 1000) where x.id = v_rid;
    end if;
  else
    -- log_risk_change reads the control changes from this transaction-local setting and writes the history row.
    perform set_config('app.risk_control_changes', jsonb_build_object('risk', v_rid, 'changes', v_changes)::text, true);
    update public.risks x set
      area_id = v_area, process_id = v_proc, category_id = v_cat,
      activity = left(coalesce(v_f ->> 'activity', ''), 2000), risk = left(coalesce(v_f ->> 'risk', ''), 2000),
      cause = left(coalesce(v_f ->> 'cause', ''), 2000), consequence = left(coalesce(v_f ->> 'consequence', ''), 2000),
      probability = v_prob, impacts = v_imp, status = v_st,
      risk_type_id = nullif(v_f ->> 'risk_type_id', '')::uuid, management_unit_id = nullif(v_f ->> 'management_unit_id', '')::uuid,
      event_type_id = nullif(v_f ->> 'event_type_id', '')::uuid, factor_id = nullif(v_f ->> 'factor_id', '')::uuid,
      business_line_id = nullif(v_f ->> 'business_line_id', '')::uuid, treatment = nullif(v_f ->> 'treatment', ''), external_code = v_ext,
      needs_review = case when coalesce(p_clear_review, false) then false else x.needs_review end,
      change_reason = left(v_reason, 1000)
      where x.id = v_rid;
    perform set_config('app.risk_control_changes', '', true);
  end if;

  return query select x.id, x.code from public.risks x where x.id = v_rid;
end $function$;

CREATE OR REPLACE FUNCTION public.log_risk_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := auth.uid();
  parts text[] := '{}';
  det jsonb := '[]'::jsonb;
  reason text := nullif(trim(coalesce(new.change_reason, '')), '');
  adm boolean;
  staff boolean;
  assign_ok boolean;
  atext text;
  needs boolean;
  validated boolean;
  cfg jsonb;
  snap jsonb;
  who text;
  ic record;
  o numeric;
  n numeric;
begin
  new.change_reason := null;
  if tg_op = 'INSERT' then
    new.archived_at := null; new.archive_reason := null; new.merged_into := null;
    return new;
  end if;
  if uid is null then return new; end if;
  -- Catalog maintenance (a department moved to another management unit) is not a change to the risk itself.
  if coalesce(current_setting('app.catalog_sync', true), '') = '1' then return new; end if;
  new.created_by := old.created_by;
  new.code := old.code;

  if new.area_id is distinct from old.area_id then
    parts := parts || 'Área'::text;
    det := det || jsonb_build_object('field', 'area',
      'old', (select a.name from public.areas a where a.id = old.area_id and a.organization_id = old.organization_id),
      'new', (select a.name from public.areas a where a.id = new.area_id and a.organization_id = old.organization_id));
  end if;
  if new.process_id is distinct from old.process_id then
    parts := parts || 'Proceso'::text;
    det := det || jsonb_build_object('field', 'process',
      'old', (select p.name from public.processes p where p.id = old.process_id and p.organization_id = old.organization_id),
      'new', (select p.name from public.processes p where p.id = new.process_id and p.organization_id = old.organization_id));
  end if;
  if new.category_id is distinct from old.category_id then
    parts := parts || 'Categoría'::text;
    det := det || jsonb_build_object('field', 'category',
      'old', (select c.name from public.risk_categories c where c.id = old.category_id and c.organization_id = old.organization_id),
      'new', (select c.name from public.risk_categories c where c.id = new.category_id and c.organization_id = old.organization_id));
  end if;
  if new.management_unit_id is distinct from old.management_unit_id then
    parts := parts || 'Gerencia'::text;
    det := det || jsonb_build_object('field', 'management_unit',
      'old', (select u.name from public.management_units u where u.id = old.management_unit_id),
      'new', (select u.name from public.management_units u where u.id = new.management_unit_id));
  end if;
  if new.risk_type_id is distinct from old.risk_type_id then
    parts := parts || 'Tipo de riesgo'::text;
    det := det || jsonb_build_object('field', 'risk_type',
      'old', (select x.name from public.risk_types x where x.id = old.risk_type_id),
      'new', (select x.name from public.risk_types x where x.id = new.risk_type_id));
  end if;
  if new.event_type_id is distinct from old.event_type_id then
    parts := parts || 'Tipo de evento'::text;
    det := det || jsonb_build_object('field', 'event_type',
      'old', (select x.code || ' ' || x.name from public.event_types x where x.id = old.event_type_id),
      'new', (select x.code || ' ' || x.name from public.event_types x where x.id = new.event_type_id));
  end if;
  if new.factor_id is distinct from old.factor_id then
    parts := parts || 'Factor de riesgo'::text;
    det := det || jsonb_build_object('field', 'factor',
      'old', (select x.name from public.risk_factors x where x.id = old.factor_id),
      'new', (select x.name from public.risk_factors x where x.id = new.factor_id));
  end if;
  if new.business_line_id is distinct from old.business_line_id then
    parts := parts || 'Línea de negocio'::text;
    det := det || jsonb_build_object('field', 'business_line',
      'old', (select x.name from public.business_lines x where x.id = old.business_line_id),
      'new', (select x.name from public.business_lines x where x.id = new.business_line_id));
  end if;
  if new.treatment is distinct from old.treatment then
    parts := parts || 'Tratamiento'::text;
    det := det || jsonb_build_object('field', 'treatment', 'old', old.treatment, 'new', new.treatment);
  end if;
  if new.external_code is distinct from old.external_code then
    parts := parts || 'Código del banco'::text;
    det := det || jsonb_build_object('field', 'external_code', 'old', old.external_code, 'new', new.external_code);
  end if;
  if new.activity is distinct from old.activity then
    parts := parts || 'Actividad'::text;
    det := det || jsonb_build_object('field', 'activity', 'old', left(old.activity, 300), 'new', left(new.activity, 300));
  end if;
  if new.risk is distinct from old.risk then
    parts := parts || 'Riesgo'::text;
    det := det || jsonb_build_object('field', 'risk', 'old', left(old.risk, 300), 'new', left(new.risk, 300));
  end if;
  if new.cause is distinct from old.cause then
    parts := parts || 'Causa'::text;
    det := det || jsonb_build_object('field', 'cause', 'old', left(old.cause, 300), 'new', left(new.cause, 300));
  end if;
  if new.consequence is distinct from old.consequence then
    parts := parts || 'Consecuencia'::text;
    det := det || jsonb_build_object('field', 'consequence', 'old', left(old.consequence, 300), 'new', left(new.consequence, 300));
  end if;
  if new.probability is distinct from old.probability then
    parts := parts || ('Probabilidad: ' || old.probability || ' → ' || new.probability);
    det := det || jsonb_build_object('field', 'probability', 'old', old.probability, 'new', new.probability);
  end if;
  if new.impacts is distinct from old.impacts then
    parts := parts || 'Impacto'::text;
    for ic in select i.id, i.name from public.impact_categories i where i.organization_id = old.organization_id order by i.sort_order, i.id loop
      o := case when jsonb_typeof(old.impacts -> ic.id::text) = 'number' then (old.impacts ->> ic.id::text)::numeric else 1 end;
      n := case when jsonb_typeof(new.impacts -> ic.id::text) = 'number' then (new.impacts ->> ic.id::text)::numeric else 1 end;
      if o <> n then
        det := det || jsonb_build_object('field', 'impact', 'label', ic.name, 'old', o, 'new', n);
      end if;
    end loop;
  end if;
  if new.status is distinct from old.status then
    parts := parts || ('Estado: ' || old.status || ' → ' || new.status);
    det := det || jsonb_build_object('field', 'status', 'old', old.status, 'new', new.status);
  end if;
  if new.archived_at is distinct from old.archived_at then
    parts := parts || (case when new.archived_at is null then 'Restaurado' else 'Archivado' end)::text;
    det := det || jsonb_build_object('field', 'archived', 'old', old.archived_at is not null, 'new', new.archived_at is not null);
  end if;
  if new.archive_reason is distinct from old.archive_reason or new.merged_into is distinct from old.merged_into then
    if new.archive_reason is not null then parts := parts || ('Motivo: ' || new.archive_reason); end if;
    det := det || jsonb_build_object('field', 'archive_reason', 'old', old.archive_reason, 'new', new.archive_reason,
      'merged_old', (select 'R' || x.code from public.risks x where x.id = old.merged_into),
      'merged_new', (select 'R' || x.code from public.risks x where x.id = new.merged_into));
  end if;

  -- Control changes are handed over by save_risk, the only way controls change, for this risk and this transaction only.
  cfg := nullif(current_setting('app.risk_control_changes', true), '')::jsonb;
  if cfg is not null and cfg ->> 'risk' = old.id::text and jsonb_typeof(cfg -> 'changes') = 'array' and jsonb_array_length(cfg -> 'changes') > 0 then
    parts := parts || 'Controles'::text;
    det := det || (cfg -> 'changes');
  end if;

  adm := public.is_org_admin();
  staff := adm or public.is_org_staff();
  select coalesce(nullif(trim(p.full_name), ''), p.email) into who from public.profiles p where p.id = uid;
  -- The assignee changes only through take_item / assign_item, or below when an analyst acts on an unassigned risk.
  assign_ok := coalesce(current_setting('app.assign_item', true), '') = '1';
  if not assign_ok then
    new.assigned_to := old.assigned_to; new.assigned_at := old.assigned_at; new.assigned_name := old.assigned_name;
  end if;
  if new.archived_at is distinct from old.archived_at and not staff then
    raise exception 'only Risk can archive risks';
  end if;
  needs := staff and (old.status <> 'borrador' or old.created_by <> uid);
  validated := new.status = 'validado' and old.status <> 'validado';
  if staff and not adm and not assign_ok and (cardinality(parts) > 0 or (old.needs_review and not new.needs_review)) then
    if old.assigned_to is not null and old.assigned_to <> uid then
      raise exception 'taken by %', coalesce(old.assigned_name, '—');
    end if;
    if old.assigned_to is null and (needs or validated or (old.needs_review and not new.needs_review)) then
      new.assigned_to := uid; new.assigned_at := now(); new.assigned_name := who;
    end if;
  end if;
  if needs and cardinality(parts) > 0 and reason is null then
    raise exception 'change reason required';
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    atext := public.assign_text(old.assigned_name, new.assigned_name, who, new.assigned_to = uid);
    parts := parts || atext;
    det := det || jsonb_build_object('field', 'assigned', 'old', old.assigned_name, 'new', new.assigned_name, 'by', who);
    if new.assigned_to is not null then
      perform public.item_taken('risk', old.id, new.assigned_to, new.assigned_name);
    end if;
  end if;
  -- A submitted risk alerts the analyst who has it, or all Risk staff when nobody does.
  if new.status = 'enviado' and old.status = 'borrador' then
    insert into public.notifications (user_id, risk_id, kind, message)
      select x.u, old.id, 'submitted', left(new.risk, 300)
      from (select new.assigned_to as u where new.assigned_to is not null
            union
            select m.user_id from public.organization_members m
              where new.assigned_to is null and m.organization_id = old.organization_id and m.role::text in ('admin', 'analyst')) x
      where x.u <> uid;
  end if;
  if (needs and reason is not null) or validated or atext is not null then
    if validated then
      snap := jsonb_build_object(
        'probability', new.probability,
        'impacts', new.impacts,
        'controls', coalesce((select jsonb_agg(jsonb_build_object('description', c.description, 'design', c.design,
            'effectiveness', c.effectiveness, 'annual_cost', c.annual_cost) order by c.created_at, c.id)
          from public.controls c where c.risk_id = old.id), '[]'::jsonb),
        'impact_weights', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'weight', i.weight) order by i.sort_order, i.id)
          from public.impact_categories i where i.organization_id = old.organization_id), '[]'::jsonb));
    end if;
    insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details, snapshot)
      values (old.id, uid, who, left(coalesce(reason, case when validated then 'Validado' end, atext), 1000), array_to_string(parts, ', '), det, snap);
  end if;
  return new;
end $function$;

create or replace function public.close_risk_events() returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); note text := nullif(trim(coalesce(new.change_reason, '')), ''); outcome text;
begin
  if old.needs_review and not new.needs_review then
    if uid is not null and not public.is_org_staff() then
      new.needs_review := true;
      return new;
    end if;
    outcome := case
      when note like 'Evento revisado, sin revaloración%' or note like 'Event reviewed, no reassessment%' then 'kept'
      when note like 'Evento revisado, origina un nuevo riesgo%' or note like 'Event reviewed, leads to a new risk%' then 'new_risk'
      else 'reassessed' end;
    update public.events set reviewed_at = now(), reviewed_by = uid, review_outcome = outcome,
      review_note = left(concat_ws(' — ', review_note, coalesce(note, 'Riesgo actualizado sin nota de revisión.')), 2000)
      where risk_id = old.id and reviewed_at is null;
  end if;
  return new;
end $$;

create or replace function public.on_event_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.risk_id is not null then
    update public.risks set needs_review = true where id = new.risk_id;
  end if;
  insert into public.notifications (user_id, risk_id, event_id, kind, message)
    select m.user_id, new.risk_id, new.id, 'event', new.description
    from public.organization_members m where m.organization_id = new.organization_id and m.role::text in ('admin', 'analyst');
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.review_event(p_event uuid, p_outcome text, p_note text, p_risk uuid DEFAULT NULL::uuid, p_event_type uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid(); e public.events; my_role text; who text; note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into e from public.events where id = p_event for update;
  if not found or e.organization_id is distinct from public.current_org_id() then raise exception 'not allowed'; end if;
  select m.role::text into my_role from public.organization_members m where m.organization_id = e.organization_id and m.user_id = uid;
  if my_role is null or my_role not in ('admin', 'analyst') then raise exception 'not allowed'; end if;
  -- Taken by another analyst: only that analyst or an administrator may review it.
  if my_role = 'analyst' and e.assigned_to is not null and e.assigned_to <> uid then
    raise exception 'taken by %', coalesce(e.assigned_name, '—');
  end if;
  if note is null then raise exception 'review note required'; end if;
  if e.reviewed_at is not null then raise exception 'event already reviewed'; end if;
  if p_outcome not in ('kept', 'linked', 'new_risk') then raise exception 'unknown outcome'; end if;
  if e.risk_id is not null then raise exception 'event is linked to a risk; review it on the risk'; end if;
  if p_outcome in ('linked', 'new_risk') and (p_risk is null or not exists (select 1 from public.risks r where r.id = p_risk and r.organization_id = e.organization_id)) then
    raise exception 'risk not found in this organization';
  end if;
  if my_role = 'analyst' and e.assigned_to is null then
    select coalesce(nullif(trim(full_name), ''), email) into who from public.profiles where id = uid;
    update public.events set assigned_to = uid, assigned_at = now(), assigned_name = who,
      review_note = left(concat_ws(' — ', review_note, public.assign_text(null, who, who, true)), 2000) where id = e.id;
    perform public.item_taken('event', e.id, uid, who);
  end if;
  if p_event_type is not null then
    update public.events set event_type_id = p_event_type, category_id = public.event_type_level1(p_event_type, e.organization_id) where id = e.id;
  end if;
  if p_outcome = 'kept' then
    update public.events set reviewed_at = now(), reviewed_by = uid, review_outcome = 'kept', review_note = left(concat_ws(' — ', review_note, note), 2000) where id = e.id;
    return;
  end if;
  if p_risk is null or not exists (select 1 from public.risks r where r.id = p_risk and r.organization_id = e.organization_id) then
    raise exception 'risk not found in this organization';
  end if;
  if p_outcome = 'linked' then
    update public.events set risk_id = p_risk, review_note = left(concat_ws(' — ', review_note, note), 2000) where id = e.id;
    update public.risks set needs_review = true where id = p_risk;
  else
    update public.events set risk_id = p_risk, reviewed_at = now(), reviewed_by = uid, review_outcome = 'new_risk', review_note = left(concat_ws(' — ', review_note, note), 2000) where id = e.id;
  end if;
end $function$;

create or replace function public.create_action_plan(p_risk uuid, p_description text, p_control uuid default null, p_responsible uuid default null, p_due date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r public.risks; m public.organization_members; resp uuid; pid uuid; ctl text; actor text; resp_name text;
  descr text := left(nullif(trim(coalesce(p_description, '')), ''), 2000);
  note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into r from public.risks where id = p_risk;
  if not found or r.organization_id is distinct from public.current_org_id() then raise exception 'not allowed'; end if;
  select * into m from public.organization_members where organization_id = r.organization_id and user_id = uid;
  if not found then raise exception 'not allowed'; end if;
  if m.role::text in ('admin', 'analyst') then
    resp := coalesce(p_responsible, uid);
    if not exists (select 1 from public.organization_members x where x.organization_id = r.organization_id and x.user_id = resp) then
      raise exception 'responsible person is not a member of this organization';
    end if;
  elsif m.area_id is not null and m.area_id = r.area_id then
    if p_responsible is not null and p_responsible <> uid then raise exception 'only Risk can assign another person'; end if;
    resp := uid;
  else
    raise exception 'not allowed';
  end if;
  if r.archived_at is not null then raise exception 'risk is archived'; end if;
  if descr is null then raise exception 'description required'; end if;
  if p_due is null then raise exception 'due date required'; end if;
  if p_control is not null then
    select c.description into ctl from public.controls c where c.id = p_control and c.risk_id = r.id;
    if not found then raise exception 'control does not belong to this risk'; end if;
  end if;
  select coalesce(nullif(trim(full_name), ''), email) into actor from public.profiles where id = uid;
  select coalesce(nullif(trim(full_name), ''), email) into resp_name from public.profiles where id = resp;
  insert into public.action_plans (organization_id, risk_id, description, control_id, control_text, responsible_id, responsible_name, due_date, created_by)
    values (r.organization_id, r.id, descr, p_control, ctl, resp, resp_name, p_due, uid) returning id into pid;
  insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, note) values (pid, uid, actor, 'pendiente', p_due, note);
  insert into public.notifications (user_id, risk_id, kind, message)
    select u.user_id, r.id, 'action_plan', left(descr, 300)
    from (select resp as user_id union
          select x.user_id from public.organization_members x where x.organization_id = r.organization_id and x.role::text in ('admin', 'analyst')) u
    where u.user_id <> uid;
  return pid;
end $$;

create or replace function public.update_action_plan(p_plan uuid, p_status text, p_note text, p_due date default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.action_plans; is_admin boolean; actor text; new_status text; new_due date;
  note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into p from public.action_plans where id = p_plan for update;
  if not found or p.organization_id is distinct from public.current_org_id() then raise exception 'not allowed'; end if;
  select (x.role::text in ('admin', 'analyst')) into is_admin from public.organization_members x where x.organization_id = p.organization_id and x.user_id = uid;
  if not found or not (is_admin or p.responsible_id = uid) then raise exception 'not allowed'; end if;
  if note is null then raise exception 'note required'; end if;
  new_status := coalesce(p_status, p.status);
  if new_status not in ('pendiente', 'en_curso', 'completado', 'cancelado') then raise exception 'unknown status'; end if;
  new_due := coalesce(p_due, p.due_date);
  if not is_admin then
    if new_due <> p.due_date then raise exception 'only Risk can change the due date'; end if;
    if p.status in ('completado', 'cancelado') then raise exception 'only Risk can reopen a closed plan'; end if;
  end if;
  select coalesce(nullif(trim(full_name), ''), email) into actor from public.profiles where id = uid;
  update public.action_plans set status = new_status, due_date = new_due,
    completed_at = case when new_status <> 'completado' then null when p.status = 'completado' then completed_at else now() end
    where id = p.id;
  insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, note) values (p.id, uid, actor, new_status, new_due, note);
  insert into public.notifications (user_id, risk_id, kind, message)
    select u.user_id, p.risk_id, 'action_plan',
      left(left(p.description, 150) || ' → ' || case new_status when 'pendiente' then 'Pendiente' when 'en_curso' then 'En curso' when 'completado' then 'Completado' else 'Cancelado' end || ': ' || note, 500)
    from (select p.responsible_id as user_id where is_admin union
          select x.user_id from public.organization_members x
            where x.organization_id = p.organization_id and x.role::text in ('admin', 'analyst')
              and new_status in ('completado', 'cancelado') and new_status <> p.status) u
    where u.user_id <> uid;
end $$;
