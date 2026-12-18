-- Import of the bank's risk matrix: saved coverage on links, original data on risks, name mappings, import log with undo.

alter table public.risks add column import_source jsonb;
comment on column public.risks.import_source is 'Fields of the bank''s matrix with no place in the app (original unit, department and procedure text, user, plan, their inherent and residual result). Written only by import_matrix.';

alter table public.risk_controls add column cdc_f_saved numeric, add column cdc_i_saved numeric;
alter table public.risk_controls add constraint risk_controls_cdc_saved_check
  check ((cdc_f_saved is null or cdc_f_saved between 0 and 1) and (cdc_i_saved is null or cdc_i_saved between 0 and 1));
comment on column public.risk_controls.cdc_f_saved is 'Coverage on probability saved in the bank''s matrix when it differs from the calculated one; scoring uses it instead of the calculation. Cleared by use_calculated_coverage.';
comment on column public.risk_controls.cdc_i_saved is 'Coverage on impact saved in the bank''s matrix when it differs from the calculated one; scoring uses it instead of the calculation. Cleared by use_calculated_coverage.';

create table public.import_mappings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('unit', 'department', 'procedure', 'event1', 'event3', 'factor', 'risk_type')),
  source text not null,
  source_key text not null,
  target_id uuid,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (organization_id, kind, source_key)
);
comment on table public.import_mappings is 'How a name in the bank''s matrix maps to a catalog entry (target_id null = leave empty). Written only by import_matrix.';
revoke all on public.import_mappings from public, anon, authenticated;
grant select on public.import_mappings to authenticated;
grant all on public.import_mappings to service_role;
alter table public.import_mappings enable row level security;
create policy "staff read import mappings" on public.import_mappings for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_staff()));

create table public.matrix_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  file_name text not null,
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb,
  undo jsonb not null default '{}'::jsonb,
  undone_at timestamptz,
  undone_by_name text
);
comment on table public.matrix_imports is 'One row per confirmed import of the bank''s matrix: what it did and what is needed to undo it. Written only by import_matrix and undo_matrix_import.';
create index matrix_imports_org_idx on public.matrix_imports (organization_id, created_at desc);
revoke all on public.matrix_imports from public, anon, authenticated;
grant select on public.matrix_imports to authenticated;
grant all on public.matrix_imports to service_role;
alter table public.matrix_imports enable row level security;
create policy "staff read matrix imports" on public.matrix_imports for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_staff()));

create or replace function public.sync_risk_catalogs() returns trigger language plpgsql security definer set search_path = public as $$
declare v_unit uuid;
begin
  new.external_code := public.clean_text(new.external_code);
  select a.management_unit_id into v_unit from public.areas a where a.id = new.area_id;
  if v_unit is not null then new.management_unit_id := v_unit; end if;
  if new.management_unit_id is not null and not exists (select 1 from public.management_units x where x.id = new.management_unit_id and x.organization_id = new.organization_id) then
    raise exception 'management unit not found in this organization';
  end if;
  if new.risk_type_id is not null and not exists (select 1 from public.risk_types x where x.id = new.risk_type_id and x.organization_id = new.organization_id) then
    raise exception 'risk type not found in this organization';
  end if;
  if new.factor_id is not null and not exists (select 1 from public.risk_factors x where x.id = new.factor_id and x.organization_id = new.organization_id) then
    raise exception 'risk factor not found in this organization';
  end if;
  if new.business_line_id is not null and not exists (select 1 from public.business_lines x where x.id = new.business_line_id and x.organization_id = new.organization_id) then
    raise exception 'business line not found in this organization';
  end if;
  if new.event_type_id is not null then
    new.category_id := public.event_type_level1(new.event_type_id, new.organization_id);
  end if;
  if new.archived_at is null then
    new.archive_reason := null; new.merged_into := null;
  elsif new.archive_reason is distinct from 'unificado' then
    new.merged_into := null;
  elsif new.merged_into is null and coalesce(current_setting('app.matrix_import', true), '') = '1' then
    -- The bank's matrix names a risk that is not in it: the reason is kept without a target.
    null;
  elsif new.merged_into is null or new.merged_into = new.id
     or not exists (select 1 from public.risks x where x.id = new.merged_into and x.organization_id = new.organization_id) then
    raise exception 'choose the risk this one was merged into';
  end if;
  return new;
end $$;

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
  delete from public.controls where organization_id = oid;
  delete from public.matrix_imports where organization_id = oid;
  delete from public.import_mappings where organization_id = oid;
  perform set_config('app.allow_risk_delete', '', true);
  update public.organization_members set area_id = null where organization_id = oid;
  delete from public.event_types where organization_id = oid;
  delete from public.business_lines where organization_id = oid;
  delete from public.risk_types where organization_id = oid;
  delete from public.risk_factors where organization_id = oid;
  delete from public.processes where organization_id = oid;
  delete from public.areas where organization_id = oid;
  delete from public.management_units where organization_id = oid;
  delete from public.companies where organization_id = oid;
  delete from public.impact_categories where organization_id = oid;
  delete from public.risk_categories where organization_id = oid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, auth.uid());
end $function$;

-- Imports the bank's matrix (already parsed and matched to the catalogs by the admin's browser) in one transaction:
-- controls by code through save_control, risks by external_code, links by (risk, control). The history is written by
-- save_control and the risks trigger, with the import as the reason. p_dry_run runs it all and rolls it back.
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
  v_link_changes jsonb := '{}'::jsonb;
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
      v_changes := coalesce(v_link_changes -> v_r.id::text, '[]'::jsonb);
      if v_area is distinct from v_r.area_id or v_unit is distinct from v_r.management_unit_id or v_proc is distinct from v_r.process_id
         or v_et is distinct from v_r.event_type_id or v_cat is distinct from v_r.category_id or v_type is distinct from v_r.risk_type_id
         or v_factor is distinct from v_r.factor_id or v_prob <> v_r.probability or v_imp <> v_r.impacts
         or v_act <> v_r.activity or v_risk <> v_r.risk or v_cause <> v_r.cause or v_cons <> v_r.consequence
         or v_src is distinct from v_r.import_source or v_arch is distinct from v_r.archived_at or v_areason is distinct from v_r.archive_reason
         or v_target is distinct from v_r.merged_into or jsonb_array_length(v_changes) > 0 then
        u_risks_before := u_risks_before || to_jsonb(v_r);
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
revoke all on function public.import_matrix(jsonb, boolean) from public, anon;
grant execute on function public.import_matrix(jsonb, boolean) to authenticated;

-- Undoes an import within 24 hours, only while nothing it touched has changed since: removes what it created,
-- restores what it updated (with a history row), and keeps the import's own record.
create or replace function public.undo_matrix_import(p_import uuid) returns void
language plpgsql security definer set search_path to 'public' set statement_timeout to '300s' as $function$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.current_org_id(); v_who text; m public.matrix_imports; e jsonb; b public.risks; v_note text;
  created_r uuid[]; created_c uuid[]; before_r uuid[]; before_c uuid[];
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
  for e in select t.value from jsonb_array_elements(coalesce(m.undo -> 'links_before', '[]'::jsonb)) t loop
    update public.risk_controls l set cdc_f_saved = (e ->> 'f')::numeric, cdc_i_saved = (e ->> 'i')::numeric
      where l.risk_id = (e ->> 'risk')::uuid and l.control_id = (e ->> 'control')::uuid;
  end loop;
  delete from public.risk_controls l using jsonb_array_elements(coalesce(m.undo -> 'links_created', '[]'::jsonb)) t
    where l.risk_id = (t.value ->> 0)::uuid and l.control_id = (t.value ->> 1)::uuid;
  for e in select t.value from jsonb_array_elements(coalesce(m.undo -> 'risks_before', '[]'::jsonb)) t loop
    b := jsonb_populate_record(null::public.risks, e);
    update public.risks x set area_id = b.area_id, management_unit_id = b.management_unit_id, process_id = b.process_id, event_type_id = b.event_type_id,
      category_id = b.category_id, risk_type_id = b.risk_type_id, factor_id = b.factor_id, probability = b.probability, impacts = b.impacts,
      activity = b.activity, risk = b.risk, cause = b.cause, consequence = b.consequence, import_source = b.import_source,
      archived_at = b.archived_at, archive_reason = b.archive_reason, merged_into = b.merged_into, change_reason = v_note
      where x.id = b.id;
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
revoke all on function public.undo_matrix_import(uuid) from public, anon;
grant execute on function public.undo_matrix_import(uuid) to authenticated;

-- "Usar el cálculo": clears the coverage saved from the bank's matrix on one link (Risk staff), or on every link of the
-- organization when no risk is given (administrators), with a reason and a history row on each risk.
create or replace function public.use_calculated_coverage(p_reason text, p_risk uuid default null, p_control uuid default null) returns integer
language plpgsql security definer set search_path to 'public' set statement_timeout to '300s' as $function$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.current_org_id(); v_adm boolean := public.is_org_admin();
  v_reason text := nullif(trim(coalesce(p_reason, '')), ''); r public.risks; v_changes jsonb; n integer := 0;
begin
  if v_uid is null or v_org is null or not public.is_org_staff() or (p_risk is null and not v_adm) then raise exception 'not allowed'; end if;
  if v_reason is null then raise exception 'change reason required'; end if;
  for r in select x.* from public.risks x where x.organization_id = v_org and (p_risk is null or x.id = p_risk)
      and exists (select 1 from public.risk_controls l where l.risk_id = x.id and (p_control is null or l.control_id = p_control)
        and (l.cdc_f_saved is not null or l.cdc_i_saved is not null))
      order by x.code for update loop
    if not v_adm and r.assigned_to is not null and r.assigned_to <> v_uid then raise exception 'taken by %', coalesce(r.assigned_name, '—'); end if;
    select jsonb_agg(jsonb_build_object('field', 'coverage', 'code', c.code, 'name', c.name, 'old_f', l.cdc_f_saved, 'old_i', l.cdc_i_saved,
        'new_f', null, 'new_i', null, 'cleared', true) order by c.code, c.id) into v_changes
      from public.risk_controls l join public.controls c on c.id = l.control_id
      where l.risk_id = r.id and (p_control is null or l.control_id = p_control) and (l.cdc_f_saved is not null or l.cdc_i_saved is not null);
    update public.risk_controls l set cdc_f_saved = null, cdc_i_saved = null
      where l.risk_id = r.id and (p_control is null or l.control_id = p_control) and (l.cdc_f_saved is not null or l.cdc_i_saved is not null);
    perform set_config('app.risk_control_changes', jsonb_build_object('risk', r.id, 'changes', v_changes)::text, true);
    perform set_config('app.force_history', '1', true);
    update public.risks x set change_reason = left(v_reason, 1000) where x.id = r.id;
    perform set_config('app.risk_control_changes', '', true);
    perform set_config('app.force_history', '', true);
    n := n + 1;
  end loop;
  return n;
end $function$;
revoke all on function public.use_calculated_coverage(text, uuid, uuid) from public, anon;
grant execute on function public.use_calculated_coverage(text, uuid, uuid) to authenticated;

-- The bank's own impact descriptions replace the provisional ones in the default scale set. Existing scale sets are
-- updated only where a description is still the old default text; one an admin edited is never overwritten.
create temp table _old_scale on commit drop as select public.default_scale_config() as c;

create or replace function public.default_scale_config() returns jsonb
language sql immutable set search_path to 'public' as $function$
  select '{"probability": [{"name": {"es": "Rara vez (cada 10 años o más)", "en": "Rare (every 10 years or more)"}, "description": {"es": "Puede ocurrir una vez cada 10 años o más.", "en": "May happen once every 10 years or more."}, "value": 5}, {"name": {"es": "Ocasional (cada 5 años)", "en": "Occasional (every 5 years)"}, "description": {"es": "Puede ocurrir una vez cada 5 años.", "en": "May happen once every 5 years."}, "value": 10}, {"name": {"es": "Poco frecuente (anual)", "en": "Infrequent (yearly)"}, "description": {"es": "Puede ocurrir una vez al año.", "en": "May happen once a year."}, "value": 25}, {"name": {"es": "Frecuente (trimestral)", "en": "Frequent (quarterly)"}, "description": {"es": "Puede ocurrir una vez por trimestre.", "en": "May happen once a quarter."}, "value": 50}, {"name": {"es": "Muy frecuente (mensual)", "en": "Very frequent (monthly)"}, "description": {"es": "Puede ocurrir una vez al mes o más.", "en": "May happen once a month or more."}, "value": 75}], "dimensions": [{"id": "eco", "name": {"es": "Económico", "en": "Economic"}, "weight": 30, "active": true, "levels": [{"description": {"es": "Hasta Q185,000", "en": "Up to Q185,000"}, "active": true}, {"description": {"es": "Más de Q185,000 y hasta Q370,000", "en": "Over Q185,000 and up to Q370,000"}, "active": true}, {"description": {"es": "Más de Q370,000 y hasta Q555,000", "en": "Over Q370,000 and up to Q555,000"}, "active": true}, {"description": {"es": "Más de Q555,000 y hasta Q740,000", "en": "Over Q555,000 and up to Q740,000"}, "active": true}, {"description": {"es": "Más de Q740,000", "en": "Over Q740,000"}, "active": true}]}, {"id": "legal", "name": {"es": "Legal", "en": "Legal"}, "weight": 30, "active": true, "levels": [{"description": {"es": "Reclamos o quejas ante los entes reguladores.", "en": "Claims or complaints filed with the regulators."}, "active": true}, {"description": {"es": "Recomendaciones u observaciones realizadas por los entes reguladores.", "en": "Recommendations or observations made by the regulators."}, "active": true}, {"description": {"es": "Demandas o denuncias de grupos de interés / Responsabilidad civil por daños a terceros / Incumplimiento de obligaciones contractuales / Uso indebido de marcas por terceros, laborales, etc.", "en": "Lawsuits or complaints from stakeholders / Civil liability for damage to third parties / Breach of contractual obligations / Misuse of trademarks by third parties, labour claims, etc."}, "active": true}, {"description": {"es": "Pérdidas económicas / Imposición de multas y/o sanciones de los entes reguladores / Sanciones de índole internacional (incumplimientos con corresponsales, FATCA, etc.).", "en": "Economic losses / Fines and/or sanctions imposed by the regulators / International sanctions (breaches with correspondents, FATCA, etc.)."}, "active": true}, {"description": {"es": "Intervención de los entes reguladores / Vinculación a hechos delictivos.", "en": "Intervention by the regulators / Link to criminal acts."}, "active": true}]}, {"id": "rep", "name": {"es": "Reputacional", "en": "Reputational"}, "weight": 25, "active": true, "levels": [{"description": {"es": "No impacta de forma directa a la reputación de El Crédito ante la opinión de forma masiva.", "en": "Does not directly affect El Crédito''s reputation with the public at large."}, "active": true}, {"description": {"es": "Afecta de forma indirecta la reputación de El Crédito ante la opinión pública.", "en": "Indirectly affects El Crédito''s reputation with the public."}, "active": true}, {"description": {"es": "Afecta de manera directa, la situación llega a los medios de comunicación, se activan monitoreos de medios y protocolos de atención.", "en": "Direct effect: the situation reaches the media; media monitoring and response protocols are activated."}, "active": true}, {"description": {"es": "Afecta de manera directa, la situación llega a los medios de comunicación, se activan monitoreos reactivos y protocolos de atención y comunicación con posiciones oficiales.", "en": "Direct effect: the situation reaches the media; reactive monitoring and response and communication protocols with official statements are activated."}, "active": true}, {"description": {"es": "Afecta de manera directa, la situación llega a los medios de comunicación, se pronuncia la Superintendencia de Bancos y entidades financieras.", "en": "Direct effect: the situation reaches the media; the Superintendency of Banks and financial institutions make statements."}, "active": true}]}, {"id": "tec", "name": {"es": "Tecnológico", "en": "Technological"}, "weight": 15, "active": true, "levels": [{"description": {"es": "Degradación mínima o imperceptible en sistemas no críticos o secundarios. No afecta la atención al cliente ni la operación. Se resuelve con soporte de primer nivel en minutos.", "en": "Minimal or imperceptible degradation of non-critical or secondary systems. No effect on customer service or operations. Solved by first-level support in minutes."}, "active": true}, {"description": {"es": "Falla parcial en sistemas de soporte (ej. Intranet, herramientas administrativas). Existen alternativas o procesos manuales activos.", "en": "Partial failure of support systems (e.g. intranet, administrative tools). Alternatives or manual processes are in place."}, "active": true}, {"description": {"es": "Interrupción parcial o intermitencia en sistemas clave de cara al cliente o la operación principal (ej. lentitud en canales de venta, fallas en reportería). Afecta acuerdos de nivel de servicio (SLA) internos sin paralizar el negocio.", "en": "Partial or intermittent interruption of key customer-facing or core operation systems (e.g. slow sales channels, reporting failures). Affects internal service level agreements (SLA) without stopping the business."}, "active": true}, {"description": {"es": "Indisponibilidad total de sistemas core o infraestructura crítica (ej. caída del ERP, banca en línea) por varias horas. Interrupción severa de la operación que afecta a una parte significativa de los clientes.", "en": "Core systems or critical infrastructure fully unavailable (e.g. ERP or online banking down) for several hours. Severe interruption of operations affecting a significant share of customers."}, "active": true}, {"description": {"es": "Parálisis total y prolongada del negocio (RTO mayor a 24 horas) o destrucción/pérdida permanente de integridad en datos críticos (ej. ataque de Ransomware masivo sin respaldos viables). Requiere activar el Plan de Continuidad de Negocio (BCP).", "en": "Total and prolonged standstill of the business (RTO over 24 hours) or destruction/permanent loss of integrity of critical data (e.g. massive ransomware attack without viable backups). Requires activating the Business Continuity Plan (BCP)."}, "active": true}]}], "severityNames": [{"es": "Inferior", "en": "Minimal"}, {"es": "Bajo", "en": "Low"}, {"es": "Moderado", "en": "Moderate"}, {"es": "Crítico", "en": "Critical"}, {"es": "Catastrófico", "en": "Catastrophic"}], "points": [20, 45, 65, 85, 100], "severityBands": [10, 25, 50, 75], "probabilityBands": [5.1, 10.1, 25.1, 50.1], "grid": {"1-1": "inferior", "1-2": "inferior", "1-3": "bajo", "1-4": "bajo", "1-5": "bajo", "2-1": "inferior", "2-2": "bajo", "2-3": "bajo", "2-4": "alto", "2-5": "alto", "3-1": "inferior", "3-2": "bajo", "3-3": "alto", "3-4": "alto", "3-5": "critico", "4-1": "bajo", "4-2": "bajo", "4-3": "alto", "4-4": "critico", "4-5": "critico", "5-1": "bajo", "5-2": "alto", "5-3": "alto", "5-4": "critico", "5-5": "critico"}, "levels": [{"key": "inferior", "name": {"es": "Inferior", "en": "Minimal"}, "color": "#00B0F0"}, {"key": "bajo", "name": {"es": "Bajo", "en": "Low"}, "color": "#00B050"}, {"key": "alto", "name": {"es": "Alto", "en": "High"}, "color": "#FFFF00"}, {"key": "critico", "name": {"es": "Crítico", "en": "Critical"}, "color": "#FF0000"}], "actionPlanLevels": ["alto", "critico"], "control": {"design": [{"key": "d_responsable", "weight": 10, "max": 2}, {"key": "d_mejora", "weight": 10, "max": 3}, {"key": "d_finalidad", "weight": 15, "max": 3}, {"key": "d_ejecucion", "weight": 25, "max": 3}, {"key": "d_frecuencia", "weight": 25, "max": 4}, {"key": "d_evidencia", "weight": 15, "max": 4}], "execution": [{"key": "e_eventos", "weight": 20}, {"key": "e_diseno", "weight": 40}, {"key": "e_evidencia", "weight": 40}], "factors": [0, 0.3, 0.6, 0.95]}}'::jsonb
$function$;

do $do$
declare s public.scale_sets; v_old jsonb; v_new jsonb := public.default_scale_config(); cfg jsonb; d int; l int; od jsonb; nd jsonb;
begin
  select c into v_old from _old_scale;
  for s in select * from public.scale_sets loop
    cfg := s.config;
    continue when jsonb_typeof(cfg -> 'dimensions') is distinct from 'array';
    for d in 0 .. jsonb_array_length(cfg -> 'dimensions') - 1 loop
      od := null; nd := null;
      select t.value into od from jsonb_array_elements(v_old -> 'dimensions') t where t.value ->> 'id' = cfg -> 'dimensions' -> d ->> 'id';
      select t.value into nd from jsonb_array_elements(v_new -> 'dimensions') t where t.value ->> 'id' = cfg -> 'dimensions' -> d ->> 'id';
      continue when od is null or nd is null;
      for l in 0 .. 4 loop
        if cfg #>> array['dimensions', d::text, 'levels', l::text, 'description', 'es'] = od #>> array['levels', l::text, 'description', 'es']
           and nd #> array['levels', l::text, 'description'] is not null
           and nd #> array['levels', l::text, 'description'] <> cfg #> array['dimensions', d::text, 'levels', l::text, 'description'] then
          cfg := jsonb_set(cfg, array['dimensions', d::text, 'levels', l::text, 'description'], nd #> array['levels', l::text, 'description']);
        end if;
      end loop;
    end loop;
    if cfg <> s.config then
      update public.scale_sets x set config = cfg, updated_at = now() where x.id = s.id;
      insert into public.scale_set_changes (organization_id, company_id, changed_by, changed_by_name, note, before, after)
        values (s.organization_id, s.company_id, null, 'Sistema', 'Descripciones de impacto del banco', s.config, cfg);
    end if;
  end loop;
end $do$;
