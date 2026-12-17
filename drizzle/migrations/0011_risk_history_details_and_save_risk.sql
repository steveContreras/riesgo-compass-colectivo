alter table public.risk_changes
  add column if not exists details jsonb not null default '[]'::jsonb,
  add column if not exists snapshot jsonb,
  add column if not exists changed_by_name text;

comment on column public.risk_changes.details is 'List of {field, old, new} (impact entries also carry label; control entries hold {description, design, effectiveness, annual_cost} or null). Written only by log_risk_change.';
comment on column public.risk_changes.snapshot is 'Set only when status changes to validado: {probability, impacts, controls, impact_weights} as they were at that moment.';

create or replace function public.log_risk_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  parts text[] := '{}';
  det jsonb := '[]'::jsonb;
  reason text := nullif(trim(coalesce(new.change_reason, '')), '');
  adm boolean;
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
    new.archived_at := null;
    return new;
  end if;
  if uid is null then return new; end if;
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

  -- Control changes are handed over by save_risk, the only way controls change, for this risk and this transaction only.
  cfg := nullif(current_setting('app.risk_control_changes', true), '')::jsonb;
  if cfg is not null and cfg ->> 'risk' = old.id::text and jsonb_typeof(cfg -> 'changes') = 'array' and jsonb_array_length(cfg -> 'changes') > 0 then
    parts := parts || 'Controles'::text;
    det := det || (cfg -> 'changes');
  end if;

  adm := public.is_org_admin();
  if new.archived_at is distinct from old.archived_at and not adm then
    raise exception 'only administrators can archive risks';
  end if;
  needs := adm and (old.status <> 'borrador' or old.created_by <> uid);
  validated := new.status = 'validado' and old.status <> 'validado';
  if needs and cardinality(parts) > 0 and reason is null then
    raise exception 'change reason required';
  end if;
  if (needs and reason is not null) or validated then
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
    select coalesce(nullif(trim(p.full_name), ''), p.email) into who from public.profiles p where p.id = uid;
    insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details, snapshot)
      values (old.id, uid, who, left(coalesce(reason, 'Validado'), 1000), array_to_string(parts, ', '), det, snap);
  end if;
  return new;
end $function$;

create or replace function public.save_risk(
  p_risk uuid default null,
  p_fields jsonb default '{}'::jsonb,
  p_controls jsonb default '[]'::jsonb,
  p_status public.risk_status default null,
  p_reason text default null,
  p_clear_review boolean default false
)
returns table(id uuid, code integer)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.current_org_id();
  v_adm boolean := public.is_org_admin();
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
  if not v_adm then
    if v_uarea is null or v_area <> v_uarea or v_st not in ('borrador', 'enviado') or coalesce(p_clear_review, false) then
      raise exception 'not allowed';
    end if;
  end if;

  if v_creating then
    insert into public.risks (organization_id, area_id, process_id, category_id, created_by, activity, risk, cause, consequence, probability, impacts, status)
      values (v_org, v_area, v_proc, v_cat, v_uid, left(coalesce(v_f ->> 'activity', ''), 2000), left(coalesce(v_f ->> 'risk', ''), 2000),
        left(coalesce(v_f ->> 'cause', ''), 2000), left(coalesce(v_f ->> 'consequence', ''), 2000), v_prob, v_imp, 'borrador')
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
      needs_review = case when coalesce(p_clear_review, false) then false else x.needs_review end,
      change_reason = left(v_reason, 1000)
      where x.id = v_rid;
    perform set_config('app.risk_control_changes', '', true);
  end if;

  return query select x.id, x.code from public.risks x where x.id = v_rid;
end $function$;

revoke execute on function public.save_risk(uuid, jsonb, jsonb, public.risk_status, text, boolean) from public, anon;
grant execute on function public.save_risk(uuid, jsonb, jsonb, public.risk_status, text, boolean) to authenticated, service_role;

-- Controls change only through save_risk (seed and reset functions run as the owner and are unaffected).
revoke insert, update, delete on public.controls from anon, authenticated;

notify pgrst, 'reload schema';