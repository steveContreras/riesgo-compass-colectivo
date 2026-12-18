-- All procedures linked to a risk are peers; its originating department remains unchanged.
create table public.risk_processes (
 risk_id uuid not null references public.risks(id) on delete cascade,
 process_id uuid not null references public.processes(id),
 primary key (risk_id, process_id)
);
create index risk_processes_process_idx on public.risk_processes(process_id);
grant select on public.risk_processes to authenticated;
grant all on public.risk_processes to service_role;
alter table public.risk_processes enable row level security;
create policy "read risk procedures" on public.risk_processes for select to authenticated using
 (risk_id in (select id from public.risks));
insert into public.risk_processes select id, process_id from public.risks where process_id is not null;
-- This catalog is intentionally visible to all members, so an owner can select another department's procedure.
drop policy "read processes" on public.processes;
create policy "read processes" on public.processes for select to authenticated using (organization_id = (select public.current_org_id()));

-- Private helper: only the audited save/import functions can change links.
create function public.sync_risk_processes(p_risk uuid, p_ids jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; org uuid; changes jsonb; old_names text; new_names text;
begin
 select organization_id into org from public.risks where id=p_risk for update;
 if org is null or org is distinct from public.current_org_id() then raise exception 'not allowed'; end if;
 if jsonb_typeof(p_ids) is distinct from 'array' or jsonb_array_length(p_ids)>500 then raise exception 'invalid procedures'; end if;
 ids := array(select distinct value::uuid from jsonb_array_elements_text(p_ids));
 if exists (select 1 from unnest(ids) x where x is null or not exists (
  select 1 from public.processes p where p.id=x and p.organization_id=org and
  (p.active or coalesce(current_setting('app.matrix_import',true),'')='1' or exists(select 1 from public.risk_processes l where l.risk_id=p_risk and l.process_id=p.id)))) then
  raise exception 'procedure not found or inactive';
 end if;
 if not exists (select 1 from public.risk_processes where risk_id=p_risk and process_id <> all(ids))
  and not exists(select 1 from unnest(ids) x where not exists(select 1 from public.risk_processes where risk_id=p_risk and process_id=x)) then return '[]'::jsonb; end if;
 select string_agg(concat_ws(' · ',p.code,p.name),' | ' order by p.code,p.name,p.id) into old_names
  from public.risk_processes l join public.processes p on p.id=l.process_id where l.risk_id=p_risk;
 select string_agg(concat_ws(' · ',p.code,p.name),' | ' order by p.code,p.name,p.id) into new_names from public.processes p where p.id=any(ids);
 delete from public.risk_processes where risk_id=p_risk and process_id<>all(ids);
 insert into public.risk_processes select p_risk,x from unnest(ids) x on conflict do nothing;
 return jsonb_build_array(jsonb_build_object('field','process','old',old_names,'new',new_names));
end $$;
revoke all on function public.sync_risk_processes(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sync_risk_processes(uuid,jsonb) to service_role;

-- Keep demo seeds and older clients compatible without choosing a primary among multiple links.
create function public.seed_risk_process_link() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.process_id is not null then insert into public.risk_processes values(new.id,new.process_id) on conflict do nothing; end if;
 return new;
end $$;
create trigger risks_seed_process_link after insert on public.risks for each row execute function public.seed_risk_process_link();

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
  -- Set by import_matrix, undo_matrix_import and use_calculated_coverage for their own transaction.
  force boolean := coalesce(current_setting('app.force_history', true), '') = '1';
  imp boolean := coalesce(current_setting('app.matrix_import', true), '') = '1';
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
  if new.import_source is distinct from old.import_source then
    parts := parts || 'Datos de la matriz original'::text;
    det := det || jsonb_build_object('field', 'import_source');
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
    -- The dimensions of the company's scale set; 0 is "No aplica".
    for ic in select d.value ->> 'id' as id, d.value -> 'name' as name
        from jsonb_array_elements(coalesce(public.risk_scale(old.organization_id, new.management_unit_id) -> 'dimensions', '[]'::jsonb)) with ordinality d(value, pos) order by d.pos loop
      o := case when jsonb_typeof(old.impacts -> ic.id) = 'number' then (old.impacts ->> ic.id)::numeric else 0 end;
      n := case when jsonb_typeof(new.impacts -> ic.id) = 'number' then (new.impacts ->> ic.id)::numeric else 0 end;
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
  if new.status = 'enviado' and old.status = 'borrador' and not imp then
    insert into public.notifications (user_id, risk_id, kind, message)
      select x.u, old.id, 'submitted', left(new.risk, 300)
      from (select new.assigned_to as u where new.assigned_to is not null
            union
            select m.user_id from public.organization_members m
              where new.assigned_to is null and m.organization_id = old.organization_id and m.role::text in ('admin', 'analyst')) x
      where x.u <> uid;
  end if;
  if (needs and reason is not null) or validated or atext is not null or (force and cardinality(parts) > 0) then
    if validated then
      -- The valuation is frozen with the method data it used: the company's scale set, the ratings and the controls' criteria.
      snap := jsonb_build_object(
        'method', 'bank-1',
        'scale', public.risk_scale(old.organization_id, new.management_unit_id),
        'probability', new.probability,
        'impacts', new.impacts,
        'controls', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'active', c.active, 'd_responsable', c.d_responsable, 'd_mejora', c.d_mejora, 'd_finalidad', c.d_finalidad, 'd_ejecucion', c.d_ejecucion, 'd_frecuencia', c.d_frecuencia, 'd_evidencia', c.d_evidencia, 'e_eventos', c.e_eventos, 'e_diseno', c.e_diseno, 'e_evidencia', c.e_evidencia, 'mit_probability', c.mit_probability, 'mit_impact', c.mit_impact)
            -- The coverage actually used: a link's saved value replaces the calculated one.
            || jsonb_strip_nulls(jsonb_build_object('cdc_f_saved', k.cdc_f_saved, 'cdc_i_saved', k.cdc_i_saved)) order by c.created_at, c.id)
          from public.risk_controls k join public.controls c on c.id = k.control_id where k.risk_id = old.id), '[]'::jsonb));
    end if;
    insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details, snapshot)
      values (old.id, uid, who, left(coalesce(reason, case when validated then 'Validado' end, atext, 'Cambio'), 1000), array_to_string(parts, ', '), det, snap);
  end if;
  return new;
end $function$;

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


-- Link changes always reach the history: also for risks that are not in the uploaded risk sheets, and when an import is undone.
create or replace function public.import_matrix(p_data jsonb, p_dry_run boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' set statement_timeout to '300s' as $function$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.current_org_id(); v_who text; v_now timestamptz := now();
  v_file text; v_reason text; v_note text; v_row jsonb; v_i bigint; v_res jsonb; v_skip jsonb := '[]'::jsonb;
  c_ins int := 0; c_upd int := 0; c_same int := 0; r_ins int := 0; r_upd int := 0; r_same int := 0; l_ins int := 0; l_upd int := 0; l_same int := 0;
  v_code text; v_c public.controls; v_c2 public.controls; v_cid uuid; v_fields jsonb;
  v_r public.risks; v_rid uuid; v_l public.risk_controls; v_f numeric; v_ci numeric;
  v_area uuid; v_proc uuid; v_cat uuid; v_unit uuid; v_type uuid; v_et uuid; v_factor uuid; v_prob int; v_imp jsonb; v_src jsonb;
  v_state text; v_target uuid; v_arch timestamptz; v_areason text; v_changes jsonb; v_created boolean; v_rated boolean;
  v_act text; v_risk text; v_cause text; v_cons text; v_kind text; v_source text; v_import uuid;
  u_risks_created uuid[] := '{}'; u_controls_created uuid[] := '{}';
  u_links_created jsonb := '[]'::jsonb; u_risks_before jsonb := '[]'::jsonb; u_controls_before jsonb := '[]'::jsonb; u_links_before jsonb := '[]'::jsonb;
  v_link_changes jsonb := '{}'::jsonb; v_done uuid[] := '{}'; v_key text; v_proc_changes jsonb; v_old_ids jsonb;
begin
  if v_uid is null or v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_data) is distinct from 'object'
     or jsonb_typeof(coalesce(p_data -> 'risks', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data -> 'risks', '[]'::jsonb)) > 5000
     or jsonb_typeof(coalesce(p_data -> 'controls', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data -> 'controls', '[]'::jsonb)) > 5000
     or jsonb_typeof(coalesce(p_data -> 'links', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data -> 'links', '[]'::jsonb)) > 20000
     or jsonb_typeof(coalesce(p_data -> 'mappings', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data -> 'mappings', '[]'::jsonb)) > 5000 then
    raise exception 'invalid input';
  end if;
  v_file := left(coalesce(public.clean_text(p_data ->> 'file'), 'matriz'), 200);
  v_reason := 'Importación de matriz ' || v_file || ' ' || to_char(v_now at time zone 'utc', 'YYYY-MM-DD');
  select coalesce(nullif(trim(p.full_name), ''), p.email) into v_who from public.profiles p where p.id = v_uid;
  begin
    perform set_config('app.matrix_import', '1', true);
    perform set_config('app.force_history', '1', true);

    -- The admin's choices for names that are not in the catalogs, remembered for the next import.
    for v_row in select t.value from jsonb_array_elements(coalesce(p_data -> 'mappings', '[]'::jsonb)) t loop
      v_kind := v_row ->> 'kind'; v_source := left(public.clean_text(v_row ->> 'source'), 500);
      if v_source is null or v_kind is null or v_kind not in ('unit', 'department', 'procedure', 'event1', 'event3', 'factor', 'risk_type') then continue; end if;
      insert into public.import_mappings (organization_id, kind, source, source_key, target_id, updated_by)
        values (v_org, v_kind, v_source, public.norm_name(v_source), nullif(v_row ->> 'target', '')::uuid, v_uid)
        on conflict (organization_id, kind, source_key) do update
          set target_id = excluded.target_id, source = excluded.source, updated_by = excluded.updated_by, updated_at = now()
          where import_mappings.target_id is distinct from excluded.target_id or import_mappings.source <> excluded.source;
    end loop;

    -- Controls, by code. save_control is the only way controls change: it validates, and logs an edit on every linked risk.
    for v_row, v_i in select t.value, t.ordinality from jsonb_array_elements(coalesce(p_data -> 'controls', '[]'::jsonb)) with ordinality t loop
      v_code := left(public.clean_text(v_row ->> 'code'), 40);
      if v_code is null then
        v_skip := v_skip || jsonb_build_object('sheet', 'controls', 'row', coalesce((v_row ->> 'row')::int, v_i), 'reason', 'no_code'); continue;
      end if;
      select jsonb_object_agg(k, v_row -> k) into v_fields
        from unnest(array['name', 'description', 'supervisor', 'd_responsable', 'd_mejora', 'd_finalidad', 'd_ejecucion', 'd_frecuencia', 'd_evidencia',
          'e_eventos', 'e_diseno', 'e_evidencia', 'mit_probability', 'mit_impact', 'active']) k where v_row ? k;
      v_fields := coalesce(v_fields, '{}'::jsonb) || jsonb_build_object('code', v_code);
      select x.* into v_c from public.controls x where x.organization_id = v_org and x.code = v_code;
      begin
        if v_c.id is null then
          v_cid := public.save_control(null, v_fields, null);
          u_controls_created := u_controls_created || v_cid; c_ins := c_ins + 1;
        else
          perform public.save_control(v_c.id, v_fields, v_reason);
          select x.* into v_c2 from public.controls x where x.id = v_c.id;
          if (to_jsonb(v_c2) - 'updated_at' - 'updated_by') <> (to_jsonb(v_c) - 'updated_at' - 'updated_by') then
            u_controls_before := u_controls_before || to_jsonb(v_c); c_upd := c_upd + 1;
          else
            c_same := c_same + 1;
          end if;
        end if;
      exception when others then
        v_skip := v_skip || jsonb_build_object('sheet', 'controls', 'row', coalesce((v_row ->> 'row')::int, v_i), 'code', v_code, 'reason', 'invalid', 'value', sqlerrm);
      end;
    end loop;

    -- New risks first, as drafts, so that links and "Unificado con" can point at them.
    for v_row, v_i in select t.value, t.ordinality from jsonb_array_elements(coalesce(p_data -> 'risks', '[]'::jsonb)) with ordinality t loop
      v_code := left(public.clean_text(v_row ->> 'code'), 60);
      if v_code is null then
        v_skip := v_skip || jsonb_build_object('sheet', 'risks', 'row', coalesce((v_row ->> 'row')::int, v_i), 'reason', 'no_code'); continue;
      end if;
      v_area := nullif(v_row ->> 'area_id', '')::uuid; v_proc := nullif(v_row ->> 'process_id', '')::uuid; v_cat := nullif(v_row ->> 'category_id', '')::uuid;
      v_et := nullif(v_row ->> 'event_type_id', '')::uuid; v_imp := coalesce(v_row -> 'impacts', '{}'::jsonb);
      if (v_area is not null and not exists (select 1 from public.areas a where a.id = v_area and a.organization_id = v_org))
         or (v_proc is not null and not exists (select 1 from public.processes p where p.id = v_proc and p.organization_id = v_org))
         or (v_cat is not null and not exists (select 1 from public.risk_categories c where c.id = v_cat and c.organization_id = v_org))
         or (v_et is not null and not exists (select 1 from public.event_types e where e.id = v_et and e.organization_id = v_org and e.level = 3))
         or jsonb_typeof(v_imp) <> 'object'
         or exists (select 1 from jsonb_each(v_imp) e where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 5)
         or coalesce(v_row ->> 'state', '') not in ('active', 'eliminado', 'unificado') then
        raise exception 'invalid input';
      end if;
      if exists (select 1 from public.risks x where x.organization_id = v_org and x.external_code = v_code) then continue; end if;
      insert into public.risks (organization_id, area_id, process_id, category_id, created_by, activity, risk, cause, consequence, probability, impacts, status,
          risk_type_id, management_unit_id, event_type_id, factor_id, external_code, created_at)
        values (v_org, v_area, v_proc, v_cat, v_uid, left(coalesce(v_row ->> 'activity', ''), 2000), left(coalesce(v_row ->> 'risk', ''), 2000),
          left(coalesce(v_row ->> 'cause', ''), 2000), left(coalesce(v_row ->> 'consequence', ''), 2000),
          least(5, greatest(1, coalesce((v_row ->> 'probability')::int, 1))), v_imp, 'borrador',
          nullif(v_row ->> 'risk_type_id', '')::uuid, nullif(v_row ->> 'management_unit_id', '')::uuid, v_et, nullif(v_row ->> 'factor_id', '')::uuid, v_code,
          coalesce(nullif(v_row ->> 'created_at', '')::timestamptz, v_now))
        returning id into v_rid;
      u_risks_created := u_risks_created || v_rid;
    end loop;

    -- Links, by (risk code, control code). The saved coverage is kept only where the browser found it differs from the calculation.
    for v_row, v_i in select t.value, t.ordinality from jsonb_array_elements(coalesce(p_data -> 'links', '[]'::jsonb)) with ordinality t loop
      select x.id into v_rid from public.risks x where x.organization_id = v_org and x.external_code = public.clean_text(v_row ->> 'risk');
      if not found then
        v_skip := v_skip || jsonb_build_object('sheet', 'links', 'row', coalesce((v_row ->> 'row')::int, v_i), 'code', v_row ->> 'risk', 'reason', 'risk_not_found', 'value', v_row ->> 'risk'); continue;
      end if;
      select x.* into v_c from public.controls x where x.organization_id = v_org and x.code = public.clean_text(v_row ->> 'control');
      if not found then
        v_skip := v_skip || jsonb_build_object('sheet', 'links', 'row', coalesce((v_row ->> 'row')::int, v_i), 'code', v_row ->> 'risk', 'reason', 'control_not_found', 'value', v_row ->> 'control'); continue;
      end if;
      v_f := (v_row ->> 'cdc_f')::numeric; v_ci := (v_row ->> 'cdc_i')::numeric;
      if v_f not between 0 and 1 or v_ci not between 0 and 1 then raise exception 'invalid input'; end if;
      v_created := v_rid = any (u_risks_created);
      select l.* into v_l from public.risk_controls l where l.risk_id = v_rid and l.control_id = v_c.id;
      if not found then
        insert into public.risk_controls (risk_id, control_id, cdc_f_saved, cdc_i_saved) values (v_rid, v_c.id, v_f, v_ci);
        l_ins := l_ins + 1;
        u_links_created := u_links_created || jsonb_build_array(jsonb_build_array(v_rid, v_c.id));
        if not v_created then
          v_link_changes := jsonb_set(v_link_changes, array[v_rid::text], coalesce(v_link_changes -> v_rid::text, '[]'::jsonb)
            || jsonb_build_object('field', 'control', 'old', null, 'new', jsonb_build_object('code', v_c.code, 'name', v_c.name)));
        end if;
      elsif (v_l.cdc_f_saved is distinct from v_f or v_l.cdc_i_saved is distinct from v_ci)
          -- A coverage that Risk switched to the calculation stays switched, whatever a later file says.
          and not (v_l.cdc_f_saved is null and v_l.cdc_i_saved is null and exists (select 1 from public.risk_changes h where h.risk_id = v_rid
            and h.details @> jsonb_build_array(jsonb_build_object('field', 'coverage', 'code', v_c.code, 'cleared', true)))) then
        update public.risk_controls l set cdc_f_saved = v_f, cdc_i_saved = v_ci where l.risk_id = v_rid and l.control_id = v_c.id;
        l_upd := l_upd + 1;
        u_links_before := u_links_before || jsonb_build_object('risk', v_rid, 'control', v_c.id, 'f', v_l.cdc_f_saved, 'i', v_l.cdc_i_saved);
        v_link_changes := jsonb_set(v_link_changes, array[v_rid::text], coalesce(v_link_changes -> v_rid::text, '[]'::jsonb)
          || jsonb_build_object('field', 'coverage', 'code', v_c.code, 'name', v_c.name, 'old_f', v_l.cdc_f_saved, 'old_i', v_l.cdc_i_saved, 'new_f', v_f, 'new_i', v_ci));
      else
        l_same := l_same + 1;
      end if;
    end loop;

    -- Status, archive and original data of every risk; fields of the risks that already existed. One history row per changed risk.
    for v_row in select t.value from jsonb_array_elements(coalesce(p_data -> 'risks', '[]'::jsonb)) t loop
      v_code := left(public.clean_text(v_row ->> 'code'), 60);
      continue when v_code is null;
      select x.* into v_r from public.risks x where x.organization_id = v_org and x.external_code = v_code for update;
      continue when not found;
      v_created := v_r.id = any (u_risks_created);
      select coalesce(jsonb_agg(process_id order by process_id),'[]'::jsonb) into v_old_ids from public.risk_processes where risk_id=v_r.id;
      v_proc_changes := '[]'::jsonb;
      -- Unresolved mapping must not erase earlier links. Explicitly empty procedures are cleared in the form, not imports.
      if jsonb_typeof(v_row -> 'process_ids')='array' and jsonb_array_length(v_row -> 'process_ids')>0 then
        v_proc_changes := public.sync_risk_processes(v_r.id,v_row -> 'process_ids');
      end if;
      v_state := v_row ->> 'state'; v_target := null;
      if v_state = 'unificado' then
        select x.id into v_target from public.risks x where x.organization_id = v_org and x.external_code = public.clean_text(v_row ->> 'merged') and x.id <> v_r.id;
      end if;
      v_src := case when jsonb_typeof(v_row -> 'source') = 'object' then v_row -> 'source' end;
      v_note := left(v_reason || coalesce(' · Estatus: ' || public.clean_text(v_row ->> 'status_text'), ''), 1000);
      if v_created then
        -- A risk leaves draft only with one impact dimension rated; validating writes the snapshot it was imported with.
        v_rated := exists (select 1 from jsonb_each(v_r.impacts) e where (e.value #>> '{}')::numeric > 0);
        update public.risks x set status = case when v_rated then 'validado'::public.risk_status else x.status end, import_source = v_src,
          archived_at = case when v_state <> 'active' then v_now end, archive_reason = case when v_state <> 'active' then v_state end,
          merged_into = v_target, change_reason = v_note
          where x.id = v_r.id;
        r_ins := r_ins + 1;
        continue;
      end if;
      -- A name left empty in the mapping does not erase what the risk already has.
      v_area := coalesce(nullif(v_row ->> 'area_id', '')::uuid, v_r.area_id);
      v_unit := coalesce((select a.management_unit_id from public.areas a where a.id = v_area), nullif(v_row ->> 'management_unit_id', '')::uuid, v_r.management_unit_id);
      v_proc := coalesce(nullif(v_row ->> 'process_id', '')::uuid, v_r.process_id);
      v_et := coalesce(nullif(v_row ->> 'event_type_id', '')::uuid, v_r.event_type_id);
      v_cat := case when v_et is not null then public.event_type_level1(v_et, v_org) else coalesce(nullif(v_row ->> 'category_id', '')::uuid, v_r.category_id) end;
      v_type := coalesce(nullif(v_row ->> 'risk_type_id', '')::uuid, v_r.risk_type_id);
      v_factor := coalesce(nullif(v_row ->> 'factor_id', '')::uuid, v_r.factor_id);
      v_prob := least(5, greatest(1, coalesce((v_row ->> 'probability')::int, 1)));
      v_imp := coalesce(v_row -> 'impacts', '{}'::jsonb);
      v_act := left(coalesce(v_row ->> 'activity', ''), 2000); v_risk := left(coalesce(v_row ->> 'risk', ''), 2000);
      v_cause := left(coalesce(v_row ->> 'cause', ''), 2000); v_cons := left(coalesce(v_row ->> 'consequence', ''), 2000);
      if v_state = 'active' then
        v_arch := null; v_areason := null; v_target := null;
      else
        v_arch := coalesce(v_r.archived_at, v_now); v_areason := v_state;
      end if;
      v_changes := coalesce(v_link_changes -> v_r.id::text, '[]'::jsonb) || v_proc_changes;
      if v_area is distinct from v_r.area_id or v_unit is distinct from v_r.management_unit_id or v_proc is distinct from v_r.process_id
         or v_et is distinct from v_r.event_type_id or v_cat is distinct from v_r.category_id or v_type is distinct from v_r.risk_type_id
         or v_factor is distinct from v_r.factor_id or v_prob <> v_r.probability or v_imp <> v_r.impacts
         or v_act <> v_r.activity or v_risk <> v_r.risk or v_cause <> v_r.cause or v_cons <> v_r.consequence
         or v_src is distinct from v_r.import_source or v_arch is distinct from v_r.archived_at or v_areason is distinct from v_r.archive_reason
         or v_target is distinct from v_r.merged_into or jsonb_array_length(v_changes) > 0 then
        u_risks_before := u_risks_before || (to_jsonb(v_r) || jsonb_build_object('process_ids',v_old_ids)); v_done := v_done || v_r.id;
        perform set_config('app.risk_control_changes', jsonb_build_object('risk', v_r.id, 'changes', v_changes)::text, true);
        update public.risks x set area_id = v_area, management_unit_id = v_unit, process_id = v_proc, event_type_id = v_et, category_id = v_cat,
          risk_type_id = v_type, factor_id = v_factor, probability = v_prob, impacts = v_imp, activity = v_act, risk = v_risk, cause = v_cause, consequence = v_cons,
          import_source = v_src, archived_at = v_arch, archive_reason = v_areason, merged_into = v_target, change_reason = v_note
          where x.id = v_r.id;
        perform set_config('app.risk_control_changes', '', true);
        r_upd := r_upd + 1;
      else
        r_same := r_same + 1;
      end if;
    end loop;

    -- Links of risks that are not in the uploaded risk sheets (for example when only the links sheet is loaded):
    -- the same history row, and the risk is kept for the undo and its "changed since" check.
    for v_key in select k from jsonb_object_keys(v_link_changes) k loop
      continue when v_key::uuid = any (v_done);
      select x.* into v_r from public.risks x where x.id = v_key::uuid for update;
      continue when not found;
      u_risks_before := u_risks_before || to_jsonb(v_r);
      perform set_config('app.risk_control_changes', jsonb_build_object('risk', v_r.id, 'changes', v_link_changes -> v_key)::text, true);
      update public.risks x set change_reason = left(v_reason, 1000) where x.id = v_r.id;
      perform set_config('app.risk_control_changes', '', true);
      r_upd := r_upd + 1;
    end loop;

    if c_ins + c_upd + r_ins + r_upd + l_ins + l_upd > 0 then
      insert into public.matrix_imports (organization_id, file_name, created_by, created_by_name, created_at, summary, undo)
        values (v_org, v_file, v_uid, v_who, v_now,
          jsonb_build_object('controls', jsonb_build_object('inserted', c_ins, 'updated', c_upd, 'unchanged', c_same),
            'risks', jsonb_build_object('inserted', r_ins, 'updated', r_upd, 'unchanged', r_same),
            'links', jsonb_build_object('inserted', l_ins, 'updated', l_upd, 'unchanged', l_same), 'skipped', jsonb_array_length(v_skip)),
          jsonb_build_object('risks_created', to_jsonb(u_risks_created), 'controls_created', to_jsonb(u_controls_created), 'links_created', u_links_created,
            'risks_before', u_risks_before, 'controls_before', u_controls_before, 'links_before', u_links_before))
        returning id into v_import;
    end if;
    perform set_config('app.matrix_import', '', true);
    perform set_config('app.force_history', '', true);
    v_res := jsonb_build_object('import_id', v_import,
      'controls', jsonb_build_object('inserted', c_ins, 'updated', c_upd, 'unchanged', c_same),
      'risks', jsonb_build_object('inserted', r_ins, 'updated', r_upd, 'unchanged', r_same),
      'links', jsonb_build_object('inserted', l_ins, 'updated', l_upd, 'unchanged', l_same), 'skipped', v_skip);
    if p_dry_run then raise exception using errcode = 'LVDRY', message = v_res::text; end if;
  exception when sqlstate 'LVDRY' then v_res := sqlerrm::jsonb;
  end;
  return v_res;
end $function$;

create or replace function public.undo_matrix_import(p_import uuid) returns void
language plpgsql security definer set search_path to 'public' set statement_timeout to '300s' as $function$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.current_org_id(); v_who text; m public.matrix_imports; e jsonb; b public.risks; v_note text;
  created_r uuid[]; created_c uuid[]; before_r uuid[]; before_c uuid[]; v_inv jsonb; v_proc_changes jsonb;
begin
  if v_uid is null or v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  select x.* into m from public.matrix_imports x where x.id = p_import and x.organization_id = v_org for update;
  if not found then raise exception 'not allowed'; end if;
  if m.undone_at is not null then raise exception 'import already undone'; end if;
  if m.created_at < now() - interval '24 hours' then raise exception 'undo period is over'; end if;
  created_r := array(select t::uuid from jsonb_array_elements_text(coalesce(m.undo -> 'risks_created', '[]'::jsonb)) t);
  created_c := array(select t::uuid from jsonb_array_elements_text(coalesce(m.undo -> 'controls_created', '[]'::jsonb)) t);
  before_r := array(select (t ->> 'id')::uuid from jsonb_array_elements(coalesce(m.undo -> 'risks_before', '[]'::jsonb)) t);
  before_c := array(select (t ->> 'id')::uuid from jsonb_array_elements(coalesce(m.undo -> 'controls_before', '[]'::jsonb)) t);
  -- Everything the import wrote carries the import's own timestamp; anything newer is a later change.
  if (select count(*) from public.risks x where x.id = any (created_r || before_r) and x.updated_at = m.created_at) <> cardinality(created_r || before_r)
     or (select count(*) from public.controls x where x.id = any (created_c || before_c) and x.updated_at = m.created_at) <> cardinality(created_c || before_c)
     or exists (select 1 from public.risk_changes h where h.risk_id = any (created_r || before_r) and h.created_at > m.created_at)
     or exists (select 1 from public.risk_controls l where (l.risk_id = any (created_r) or l.control_id = any (created_c)) and l.created_at > m.created_at)
     or exists (select 1 from public.events x where x.risk_id = any (created_r))
     or exists (select 1 from public.action_plans x where x.risk_id = any (created_r) or x.control_id = any (created_c))
     or exists (select 1 from public.risks x where x.merged_into = any (created_r) and x.id <> all (created_r || before_r)) then
    raise exception 'changed since the import';
  end if;
  select coalesce(nullif(trim(p.full_name), ''), p.email) into v_who from public.profiles p where p.id = v_uid;
  v_note := left('Importación deshecha: ' || m.file_name, 1000);
  perform set_config('app.matrix_import', '1', true);
  perform set_config('app.force_history', '1', true);
  perform set_config('app.allow_risk_delete', '1', true);
  -- What the undo does to each risk's links, for its history row: links removed and saved coverage put back.
  select coalesce(jsonb_object_agg(q.rid, q.ch), '{}'::jsonb) into v_inv from (
    select z.rid, jsonb_agg(z.ch) as ch from (
      select t.value ->> 0 as rid, jsonb_build_object('field', 'control', 'old', jsonb_build_object('code', c.code, 'name', c.name), 'new', null) as ch
        from jsonb_array_elements(coalesce(m.undo -> 'links_created', '[]'::jsonb)) t join public.controls c on c.id = (t.value ->> 1)::uuid
      union all
      select t.value ->> 'risk', jsonb_build_object('field', 'coverage', 'code', c.code, 'name', c.name, 'old_f', l.cdc_f_saved, 'old_i', l.cdc_i_saved,
          'new_f', (t.value ->> 'f')::numeric, 'new_i', (t.value ->> 'i')::numeric)
        from jsonb_array_elements(coalesce(m.undo -> 'links_before', '[]'::jsonb)) t join public.controls c on c.id = (t.value ->> 'control')::uuid
          join public.risk_controls l on l.risk_id = (t.value ->> 'risk')::uuid and l.control_id = c.id) z
    group by z.rid) q;
  for e in select t.value from jsonb_array_elements(coalesce(m.undo -> 'links_before', '[]'::jsonb)) t loop
    update public.risk_controls l set cdc_f_saved = (e ->> 'f')::numeric, cdc_i_saved = (e ->> 'i')::numeric
      where l.risk_id = (e ->> 'risk')::uuid and l.control_id = (e ->> 'control')::uuid;
  end loop;
  delete from public.risk_controls l using jsonb_array_elements(coalesce(m.undo -> 'links_created', '[]'::jsonb)) t
    where l.risk_id = (t.value ->> 0)::uuid and l.control_id = (t.value ->> 1)::uuid;
  for e in select t.value from jsonb_array_elements(coalesce(m.undo -> 'risks_before', '[]'::jsonb)) t loop
    b := jsonb_populate_record(null::public.risks, e);
    v_proc_changes := case when e ? 'process_ids' then public.sync_risk_processes(b.id,e -> 'process_ids') else '[]'::jsonb end;
    perform set_config('app.risk_control_changes', jsonb_build_object('risk', b.id, 'changes', coalesce(v_inv -> b.id::text, '[]'::jsonb) || v_proc_changes)::text, true);
    update public.risks x set area_id = b.area_id, management_unit_id = b.management_unit_id, process_id = b.process_id, event_type_id = b.event_type_id,
      category_id = b.category_id, risk_type_id = b.risk_type_id, factor_id = b.factor_id, probability = b.probability, impacts = b.impacts,
      activity = b.activity, risk = b.risk, cause = b.cause, consequence = b.consequence, import_source = b.import_source,
      archived_at = b.archived_at, archive_reason = b.archive_reason, merged_into = b.merged_into, change_reason = v_note
      where x.id = b.id;
    perform set_config('app.risk_control_changes', '', true);
  end loop;
  delete from public.notifications n where n.risk_id = any (created_r);
  delete from public.risk_changes h where h.risk_id = any (created_r);
  delete from public.risks x where x.id = any (created_r);
  for e in select t.value from jsonb_array_elements(coalesce(m.undo -> 'controls_before', '[]'::jsonb)) t loop
    perform public.save_control((e ->> 'id')::uuid, (select jsonb_object_agg(k, e -> k) from unnest(array['code', 'name', 'description', 'supervisor', 'management_unit_id',
      'd_responsable', 'd_mejora', 'd_finalidad', 'd_ejecucion', 'd_frecuencia', 'd_evidencia', 'e_eventos', 'e_diseno', 'e_evidencia', 'mit_probability', 'mit_impact', 'active']) k), v_note);
  end loop;
  delete from public.controls x where x.id = any (created_c);
  perform set_config('app.matrix_import', '', true);
  perform set_config('app.force_history', '', true);
  perform set_config('app.allow_risk_delete', '', true);
  update public.matrix_imports x set undone_at = now(), undone_by_name = v_who where x.id = m.id;
end $function$;
