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
  v_ext text;
  v_force text := coalesce(current_setting('app.force_history',true),'');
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
  v_proc := case when p_fields ? 'process_ids' then null else nullif(v_f ->> 'process_id', '')::uuid end;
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
      select 1 from jsonb_each(v_imp) e where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 5) then
    raise exception 'invalid impacts';
  end if;
  -- 0 is "No aplica"; a risk leaves draft only with at least one dimension rated.
  if v_st <> 'borrador' and not exists (select 1 from jsonb_each(v_imp) e where (e.value #>> '{}')::numeric > 0) then
    raise exception 'rate at least one impact dimension';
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

  if p_fields ? 'process_ids' then
    v_changes := v_changes || public.sync_risk_processes(v_rid, p_fields -> 'process_ids');
  elsif p_fields ? 'process_id' then
    v_changes := v_changes || public.sync_risk_processes(v_rid, case when v_proc is null then '[]'::jsonb else jsonb_build_array(v_proc) end);
  end if;

  -- Controls are a catalog: an item with an id links that control, an item without one creates it (save_control) and links it.
  for v_c in select t.value from jsonb_array_elements(p_controls) t loop
    v_cid := nullif(v_c ->> 'id', '')::uuid;
    if v_cid is null then
      if trim(coalesce(v_c ->> 'name', '')) = '' then continue; end if;
      v_cid := public.save_control(null, v_c - 'id', null);
    end if;
    select k.* into v_oc from public.controls k where k.id = v_cid and k.organization_id = v_org;
    if not found then raise exception 'control not found'; end if;
    if not exists (select 1 from public.risk_controls l where l.risk_id = v_rid and l.control_id = v_cid) then
      if not v_oc.active then raise exception 'control is inactive'; end if;
      insert into public.risk_controls (risk_id, control_id) values (v_rid, v_cid);
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'control', 'old', null,
        'new', jsonb_build_object('code', v_oc.code, 'name', v_oc.name)));
    end if;
    v_keep := v_keep || v_cid;
  end loop;

  -- Unlinking removes only the link; the control stays in the catalog.
  if not v_creating then
    for v_oc in select k.* from public.risk_controls l join public.controls k on k.id = l.control_id
        where l.risk_id = v_rid and l.control_id <> all (v_keep) order by k.created_at, k.id loop
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'control',
        'old', jsonb_build_object('code', v_oc.code, 'name', v_oc.name), 'new', null));
    end loop;
    delete from public.risk_controls l where l.risk_id = v_rid and l.control_id <> all (v_keep);
  end if;

  if v_creating then
    if v_st <> 'borrador' then
      update public.risks x set status = v_st, change_reason = left(v_reason, 1000) where x.id = v_rid;
    end if;
  else
    -- log_risk_change reads the control changes from this transaction-local setting and writes the history row.
    if exists(select 1 from jsonb_array_elements(v_changes) d where d ->> 'field'='process') then
      perform set_config('app.force_history','1',true);
    end if;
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
    perform set_config('app.force_history',v_force,true);
  end if;

  return query select x.id, x.code from public.risks x where x.id = v_rid;
end $function$;


-- Link changes always reach the history: also for risks that are not in the uploaded risk sheets, and when an import is undone.
