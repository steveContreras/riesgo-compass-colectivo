
-- Bank catalogs (management units, departments, procedures, risk types, event types, factors, business lines) and the risk fields that use them.

-- ===== helpers =====
create or replace function public.clean_text(_t text) returns text language sql immutable set search_path = public as $$
  select nullif(regexp_replace(btrim(coalesce(_t, ''), E' \t\r\n'), '\s+', ' ', 'g'), '')
$$;
-- Comparison form of a name: no accents, lower case, single spaces.
create or replace function public.norm_name(_t text) returns text language sql immutable set search_path = public as $$
  select lower(translate(coalesce(public.clean_text(_t), ''), 'ÁÀÄÂÃáàäâãÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔÕóòöôõÚÙÜÛúùüû', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuu'))
$$;
-- Share of three-letter groups two names have in common (0 to 1); plain SQL so it needs no extension.
create or replace function public.name_similarity(_a text, _b text) returns numeric language sql immutable set search_path = public as $$
  with a as (select distinct substr('  ' || public.norm_name(_a) || ' ', i, 3) g from generate_series(1, length(public.norm_name(_a)) + 1) i),
       b as (select distinct substr('  ' || public.norm_name(_b) || ' ', i, 3) g from generate_series(1, length(public.norm_name(_b)) + 1) i)
  select coalesce((select count(*) from a join b using (g))::numeric / nullif((select count(*) from (select g from a union select g from b) u), 0), 0)
$$;
create or replace function public.closest_name(_needle text, _names text[]) returns text language sql stable set search_path = public as $$
  select n from unnest(_names) n where public.name_similarity(_needle, n) >= 0.25 order by public.name_similarity(_needle, n) desc, n limit 1
$$;

-- ===== tables =====
create table public.management_units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  code text,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, name)
);
create table public.risk_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  code_prefix text,
  name jsonb not null,
  sort_order integer not null default 0,
  active boolean not null default true
);
create index risk_types_org_idx on public.risk_types (organization_id);
create table public.event_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  level integer not null check (level in (2, 3)),
  code text not null,
  name text not null,
  parent_category_id uuid references public.risk_categories(id),
  parent_id uuid references public.event_types(id),
  active boolean not null default true,
  unique (organization_id, level, code),
  check ((level = 2 and parent_category_id is not null and parent_id is null) or (level = 3 and parent_id is not null and parent_category_id is null))
);
create index event_types_parent_idx on public.event_types (parent_id);
create index event_types_category_idx on public.event_types (parent_category_id);
create table public.risk_factors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  active boolean not null default true
);
create index risk_factors_org_idx on public.risk_factors (organization_id);
create table public.business_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  active boolean not null default true,
  unique (organization_id, name)
);

do $$
declare t text;
begin
  foreach t in array array['management_units', 'risk_types', 'event_types', 'risk_factors', 'business_lines'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read %1$s" on public.%1$I for select to authenticated using (organization_id = (select public.current_org_id()))', t);
    execute format('create policy "admin insert %1$s" on public.%1$I for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()))', t);
    execute format('create policy "admin update %1$s" on public.%1$I for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin())) with check (organization_id = (select public.current_org_id()))', t);
    execute format('create policy "admin delete %1$s" on public.%1$I for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()))', t);
  end loop;
end $$;

-- ===== departments (areas) and procedures (processes) =====
alter table public.areas add column management_unit_id uuid references public.management_units(id), add column active boolean not null default true;
create index areas_management_unit_idx on public.areas (management_unit_id);

alter table public.processes add column code text, add column old_code text,
  add column management_unit_id uuid references public.management_units(id), add column active boolean not null default true;
alter table public.processes alter column area_id drop not null;
alter table public.processes add constraint processes_area_or_unit check (area_id is not null or management_unit_id is not null);
create unique index processes_org_code_key on public.processes (organization_id, code) where code is not null;
create index processes_management_unit_idx on public.processes (management_unit_id);

drop policy "read processes" on public.processes;
create policy "read processes" on public.processes for select to authenticated using (
  organization_id = (select public.current_org_id()) and (
    (select public.is_org_admin())
    or area_id = (select public.user_area_id())
    or management_unit_id = (select a.management_unit_id from public.areas a where a.id = (select public.user_area_id()))));
drop policy "admin insert processes" on public.processes;
create policy "admin insert processes" on public.processes for insert to authenticated with check (
  organization_id = (select public.current_org_id()) and (select public.is_org_admin()));

create or replace function public.check_area() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.management_unit_id is not null and not exists (select 1 from public.management_units u where u.id = new.management_unit_id and u.organization_id = new.organization_id) then
    raise exception 'management unit not found in this organization';
  end if;
  return new;
end $$;
create trigger areas_check before insert or update on public.areas for each row execute function public.check_area();

-- Risks and procedures of a department follow it when it is linked to a management unit.
create or replace function public.sync_area_unit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.management_unit_id is not null and new.management_unit_id is distinct from old.management_unit_id then
    perform set_config('app.catalog_sync', '1', true);
    update public.risks set management_unit_id = new.management_unit_id where area_id = new.id and management_unit_id is distinct from new.management_unit_id;
    update public.processes set management_unit_id = new.management_unit_id where area_id = new.id and management_unit_id is distinct from new.management_unit_id;
    perform set_config('app.catalog_sync', '', true);
  end if;
  return null;
end $$;
create trigger areas_sync_unit after update of management_unit_id on public.areas for each row execute function public.sync_area_unit();

create or replace function public.check_process() returns trigger language plpgsql security definer set search_path = public as $$
declare v_unit uuid;
begin
  new.code := public.clean_text(new.code);
  new.old_code := public.clean_text(new.old_code);
  if new.area_id is not null then
    select a.management_unit_id into v_unit from public.areas a where a.id = new.area_id and a.organization_id = new.organization_id;
    if not found then raise exception 'department not found in this organization'; end if;
    if new.management_unit_id is null then new.management_unit_id := v_unit; end if;
  end if;
  if new.management_unit_id is not null and not exists (select 1 from public.management_units u where u.id = new.management_unit_id and u.organization_id = new.organization_id) then
    raise exception 'management unit not found in this organization';
  end if;
  return new;
end $$;
create trigger processes_check before insert or update on public.processes for each row execute function public.check_process();

-- Catalog entries that risks use are deactivated, not deleted.
create or replace function public.guard_catalog_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'areas' and exists (select 1 from public.risks r where r.area_id = old.id))
     or (tg_table_name = 'processes' and exists (select 1 from public.risks r where r.process_id = old.id)) then
    raise exception using errcode = '23503', message = 'this entry is used by risks; deactivate it instead';
  end if;
  return old;
end $$;
create trigger areas_guard_delete before delete on public.areas for each row execute function public.guard_catalog_delete();
create trigger processes_guard_delete before delete on public.processes for each row execute function public.guard_catalog_delete();

create or replace function public.check_event_type() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.code := public.clean_text(new.code);
  if new.level = 2 then
    new.parent_id := null;
    if not exists (select 1 from public.risk_categories c where c.id = new.parent_category_id and c.organization_id = new.organization_id) then
      raise exception 'level 1 event type not found in this organization';
    end if;
  else
    new.parent_category_id := null;
    if not exists (select 1 from public.event_types e where e.id = new.parent_id and e.level = 2 and e.organization_id = new.organization_id) then
      raise exception 'level 2 event type not found in this organization';
    end if;
  end if;
  return new;
end $$;
create trigger event_types_check before insert or update on public.event_types for each row execute function public.check_event_type();

-- Level 1 (risk category) of a level-3 event type; fails when the type is not a level 3 of that organization.
create or replace function public.event_type_level1(_et uuid, _org uuid) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_cat uuid;
begin
  select l2.parent_category_id into v_cat from public.event_types l3 join public.event_types l2 on l2.id = l3.parent_id
    where l3.id = _et and l3.level = 3 and l3.organization_id = _org;
  if v_cat is null then raise exception 'level 3 event type not found in this organization'; end if;
  return v_cat;
end $$;

-- ===== risks and events =====
alter table public.risks
  add column external_code text,
  add column risk_type_id uuid references public.risk_types(id),
  add column management_unit_id uuid references public.management_units(id),
  add column event_type_id uuid references public.event_types(id),
  add column factor_id uuid references public.risk_factors(id),
  add column business_line_id uuid references public.business_lines(id),
  add column treatment text check (treatment in ('evitar', 'mitigar', 'compartir', 'aceptar')),
  add column archive_reason text check (archive_reason in ('eliminado', 'unificado')),
  add column merged_into uuid references public.risks(id);
create unique index risks_org_external_code_key on public.risks (organization_id, external_code) where external_code is not null;
create index risks_risk_type_idx on public.risks (risk_type_id);
create index risks_management_unit_idx on public.risks (management_unit_id);
create index risks_event_type_idx on public.risks (event_type_id);
create index risks_factor_idx on public.risks (factor_id);
create index risks_business_line_idx on public.risks (business_line_id);
create index risks_merged_into_idx on public.risks (merged_into);
alter table public.events add column event_type_id uuid references public.event_types(id);
create index events_event_type_idx on public.events (event_type_id);

-- Keeps a risk's catalog fields consistent. Its name sorts before risks_log_change so the history sees the final values.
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
  elsif new.merged_into is null or new.merged_into = new.id
     or not exists (select 1 from public.risks x where x.id = new.merged_into and x.organization_id = new.organization_id) then
    raise exception 'choose the risk this one was merged into';
  end if;
  return new;
end $$;
create trigger risks_catalogs before insert or update on public.risks for each row execute function public.sync_risk_catalogs();

-- ===== reference and sample data =====
create or replace function public.seed_bank_reference(_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.risk_types where organization_id = _org) then
    insert into public.risk_types (organization_id, code_prefix, name, sort_order) values
      (_org, 'RO', '{"es":"Operacional","en":"Operational"}', 1),
      (_org, 'RS', '{"es":"Soborno","en":"Bribery"}', 2),
      (_org, null, '{"es":"Legal","en":"Legal"}', 3),
      (_org, null, '{"es":"Tecnológico","en":"Technological"}', 4);
  end if;
  if not exists (select 1 from public.risk_factors where organization_id = _org) then
    insert into public.risk_factors (organization_id, name, sort_order) values
      (_org, 'Recursos humanos', 1), (_org, 'Procesos internos', 2), (_org, 'Tecnología de la información', 3), (_org, 'Factores externos', 4);
  end if;
end $$;
select public.seed_bank_reference(id) from public.organizations;

create or replace function public.seed_unit(_org uuid, _name text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.management_units where organization_id = _org and name = _name;
  if v_id is null then insert into public.management_units (organization_id, name) values (_org, _name) returning id into v_id; end if;
  return v_id;
end $$;

-- Generic sample event types (Basel level 2 and examples of level 3) and business lines for sample organizations.
create or replace function public.seed_sample_catalogs(_org uuid) returns void language plpgsql security definer set search_path = public as $$
declare r record; v_cat uuid; v_l2 uuid;
begin
  for r in select * from (values
      (1, '11', 'Actividades no autorizadas', '111', 'Operaciones no reportadas'),
      (1, '12', 'Hurto y fraude', '121', 'Apropiación indebida de activos'),
      (2, '21', 'Hurto y fraude', '211', 'Falsificación de documentos'),
      (2, '22', 'Seguridad de los sistemas', '221', 'Robo de información'),
      (3, '31', 'Relaciones laborales', '311', 'Reclamos de compensación'),
      (4, '41', 'Adecuación, divulgación y confianza', '411', 'Uso indebido de información confidencial'),
      (4, '42', 'Prácticas de negocio impropias', '421', 'Prácticas de venta abusivas'),
      (5, '51', 'Desastres y otros eventos', '511', 'Daños por desastres naturales'),
      (6, '61', 'Sistemas', '611', 'Fallas de hardware o software'),
      (6, '61', 'Sistemas', '612', 'Interrupción de telecomunicaciones'),
      (7, '71', 'Captura, ejecución y mantenimiento de transacciones', '711', 'Errores en la captura de datos'),
      (7, '72', 'Seguimiento y reporte', '721', 'Inexactitud de informes')
    ) as v(cat, c2, n2, c3, n3) loop
    select id into v_cat from public.risk_categories where organization_id = _org and sort_order = r.cat order by id limit 1;
    if v_cat is null then continue; end if;
    select id into v_l2 from public.event_types where organization_id = _org and level = 2 and code = r.c2;
    if v_l2 is null then
      insert into public.event_types (organization_id, level, code, name, parent_category_id) values (_org, 2, r.c2, r.n2, v_cat) returning id into v_l2;
    end if;
    insert into public.event_types (organization_id, level, code, name, parent_id) values (_org, 3, r.c3, r.n3, v_l2) on conflict do nothing;
  end loop;
  insert into public.business_lines (organization_id, name, description) values
    (_org, 'Banca minorista', 'Productos y servicios para personas'),
    (_org, 'Banca comercial', 'Financiamiento y servicios para empresas'),
    (_org, 'Pago y liquidación', 'Transferencias, compensación y liquidación')
    on conflict do nothing;
end $$;

create or replace function public.seed_risk(_org uuid, _area uuid, _proc uuid, _cat uuid, _user uuid, _act text, _risk text, _cause text, _cons text, _prob integer, _imp integer[], _status public.risk_status, _controls jsonb)
 returns uuid language plpgsql security definer set search_path = public as $$
declare ic uuid[]; imps jsonb := '{}'::jsonb; rid uuid; c jsonb; i int; rt uuid; fa uuid; et uuid; cs int;
begin
  select array_agg(id order by sort_order) into ic from public.impact_categories where organization_id = _org;
  for i in 1..least(coalesce(array_length(ic,1),0), array_length(_imp,1)) loop imps := imps || jsonb_build_object(ic[i]::text, _imp[i]); end loop;
  select id into rt from public.risk_types where organization_id = _org order by (code_prefix = 'RO') desc nulls last, sort_order limit 1;
  select sort_order into cs from public.risk_categories where id = _cat;
  select id into fa from public.risk_factors where organization_id = _org and name = case
    when cs in (1, 3) then 'Recursos humanos' when cs in (2, 5) then 'Factores externos' when cs = 6 then 'Tecnología de la información' else 'Procesos internos' end limit 1;
  select l3.id into et from public.event_types l3 join public.event_types l2 on l2.id = l3.parent_id
    where l3.level = 3 and l2.parent_category_id = _cat order by l3.code limit 1;
  insert into public.risks (organization_id, area_id, process_id, category_id, created_by, activity, risk, cause, consequence, probability, impacts, status,
      risk_type_id, factor_id, event_type_id, treatment)
    values (_org, _area, _proc, _cat, _user, _act, _risk, _cause, _cons, _prob, imps, _status,
      rt, fa, et, case when jsonb_array_length(_controls) > 0 then 'mitigar' end) returning id into rid;
  for c in select * from jsonb_array_elements(_controls) loop
    insert into public.controls (risk_id, description, design, effectiveness, annual_cost)
      values (rid, c->>'d', (c->>'g')::int, (c->>'e')::int, nullif(c->>'c','')::numeric);
  end loop;
  return rid;
end $$;

-- ===== existing functions, extended =====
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

CREATE OR REPLACE FUNCTION public.prepare_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.reviewed_at := null; new.reviewed_by := null; new.review_note := null; new.review_outcome := null;
  if new.risk_id is not null then
    select r.organization_id, coalesce(new.area_id, r.area_id) into new.organization_id, new.area_id from public.risks r where r.id = new.risk_id;
  end if;
  if new.organization_id is null then raise exception 'no active organization'; end if;
  if new.area_id is not null and not exists (select 1 from public.areas a where a.id = new.area_id and a.organization_id = new.organization_id) then
    raise exception 'area is not in this organization';
  end if;
  if new.category_id is not null and not exists (select 1 from public.risk_categories c where c.id = new.category_id and c.organization_id = new.organization_id) then
    raise exception 'category is not in this organization';
  end if;
  if new.event_type_id is not null then
    new.category_id := public.event_type_level1(new.event_type_id, new.organization_id);
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.seed_reference(_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.impact_categories (organization_id, name, weight, sort_order) values
   (_org, '{"es":"Financiero","en":"Financial"}', 30, 1),
   (_org, '{"es":"Legal / Regulatorio","en":"Legal / Regulatory"}', 25, 2),
   (_org, '{"es":"Reputacional","en":"Reputational"}', 20, 3),
   (_org, '{"es":"Operativo / Continuidad","en":"Operational / Continuity"}', 15, 4),
   (_org, '{"es":"Clientes","en":"Customers"}', 10, 5);
  insert into public.risk_categories (organization_id, name, sort_order) values
   (_org, '{"es":"Fraude interno","en":"Internal fraud"}',1),
   (_org, '{"es":"Fraude externo","en":"External fraud"}',2),
   (_org, '{"es":"Relaciones laborales y seguridad en el puesto","en":"Employment practices and workplace safety"}',3),
   (_org, '{"es":"Clientes, productos y prácticas de negocio","en":"Clients, products and business practices"}',4),
   (_org, '{"es":"Daños a activos físicos","en":"Damage to physical assets"}',5),
   (_org, '{"es":"Interrupción del negocio y fallas en sistemas","en":"Business disruption and system failures"}',6),
   (_org, '{"es":"Ejecución, entrega y gestión de procesos","en":"Execution, delivery and process management"}',7);
  perform public.seed_bank_reference(_org);
end $function$;

CREATE OR REPLACE FUNCTION public.seed_demo(_org uuid, _template text, _user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rc uuid[]; a1 uuid; a2 uuid; a3 uuid; a4 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; p7 uuid; p8 uuid; r uuid;
begin
  select array_agg(id order by sort_order) into rc from public.risk_categories where organization_id = _org;
  if _template in ('retail', 'fintech') then perform public.seed_sample_catalogs(_org); end if;
  select array_agg(id order by sort_order) into rc from public.risk_categories where organization_id = _org;
  if _template = 'retail' then
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Operaciones y Sucursales', public.seed_unit(_org, 'Gerencia de Operaciones')) returning id into a1;
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Crédito', public.seed_unit(_org, 'Gerencia de Negocios')) returning id into a2;
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Tecnología y Ciberseguridad', public.seed_unit(_org, 'Gerencia de Operaciones')) returning id into a3;
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Cumplimiento (PLD/FT)', public.seed_unit(_org, 'Gerencia de Cumplimiento')) returning id into a4;
    insert into public.processes (organization_id, area_id, name) values (_org, a1, 'Operación de cajas') returning id into p1;
    insert into public.processes (organization_id, area_id, name) values (_org, a1, 'Transferencias SPEI / ACH') returning id into p2;
    insert into public.processes (organization_id, area_id, name) values (_org, a2, 'Originación de créditos PyME') returning id into p3;
    insert into public.processes (organization_id, area_id, name) values (_org, a2, 'Cobranza') returning id into p4;
    insert into public.processes (organization_id, area_id, name) values (_org, a3, 'Banca móvil') returning id into p5;
    insert into public.processes (organization_id, area_id, name) values (_org, a3, 'Respaldo y recuperación') returning id into p6;
    insert into public.processes (organization_id, area_id, name) values (_org, a4, 'Alta de clientes (KYC)') returning id into p7;
    insert into public.processes (organization_id, area_id, name) values (_org, a4, 'Monitoreo transaccional') returning id into p8;

    r := public.seed_risk(_org, a3, p5, rc[6], _user, 'Operación de la app de banca móvil', 'Ataque de ransomware o DDoS que deja fuera de servicio la app',
      'Parches de seguridad atrasados y dependencia de un solo proveedor de nube', 'Clientes sin acceso a sus cuentas por horas; multas y daño reputacional',
      5, array[5,4,5,5,5], 'validado', '[{"d":"Firewall de aplicaciones (WAF) y mitigación DDoS","g":3,"e":3,"c":"180000"},{"d":"Respaldos inmutables fuera de línea, probados cada trimestre","g":3,"e":2,"c":"60000"}]');
    insert into public.risk_changes (risk_id, changed_by, reason, summary) values (r, _user, 'Validado por Riesgos tras revisar la prueba de penetración del trimestre.', 'Estado: enviado → validado');
    r := public.seed_risk(_org, a1, p2, rc[6], _user, 'Envío de transferencias al cierre del día', 'Caída del enlace con la cámara de compensación',
      'Enlace de comunicaciones sin redundancia', 'Pagos de clientes no liquidados; penalidades del banco central',
      3, array[4,5,4,5,4], 'validado', '[{"d":"Enlace de respaldo con otro proveedor","g":3,"e":3,"c":"45000"}]');
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[6], _user, 'Caída del enlace 47 minutos al cierre; penalidad por liquidación tardía.', 45000, current_date - 12);
    r := public.seed_risk(_org, a1, p1, rc[1], _user, 'Cuadre de efectivo en cajas', 'Faltantes de efectivo por manipulación del cajero',
      'Arqueos sorpresa poco frecuentes', 'Pérdida de efectivo y sanciones internas',
      3, array[3,2,2,2,1], 'enviado', '[{"d":"Arqueo sorpresa mensual por el gerente","g":2,"e":2,"c":""},{"d":"Doble firma en bóveda","g":3,"e":2,"c":""}]');
    r := public.seed_risk(_org, a2, p3, rc[2], _user, 'Análisis de solicitudes de crédito PyME', 'Aprobación de créditos con estados financieros falsos',
      'Revisión manual por analistas junior sin validación con autoridad fiscal', 'Cartera vencida y pérdida de capital',
      4, array[4,3,3,2,2], 'enviado', '[{"d":"Revisión por muestreo del 10% de expedientes","g":1,"e":2,"c":"12000"}]');
    r := public.seed_risk(_org, a2, p4, rc[4], _user, 'Gestión de cobranza telefónica', 'Prácticas de cobranza abusivas por despachos externos',
      'Supervisión débil de terceros', 'Quejas ante el regulador y multas',
      2, array[2,4,4,1,4], 'borrador', '[]');
    r := public.seed_risk(_org, a3, p6, rc[6], _user, 'Respaldo de la base de clientes', 'Respaldos corruptos que no permiten restaurar',
      'No se prueban las restauraciones', 'Pérdida permanente de datos',
      2, array[5,4,3,5,4], 'borrador', '[{"d":"Respaldo diario automático","g":2,"e":1,"c":""}]');
    r := public.seed_risk(_org, a4, p7, rc[4], _user, 'Alta de clientes en sucursal y en línea', 'Alta de clientes en listas restrictivas (OFAC/PEP) sin debida diligencia',
      'Consulta manual de listas, sin bloqueo automático', 'Sanciones regulatorias severas y riesgo de corresponsalía',
      4, array[5,5,5,2,1], 'validado', '[{"d":"Filtro automático contra listas en el alta","g":3,"e":3,"c":"90000"},{"d":"Debida diligencia ampliada para PEP","g":3,"e":2,"c":""}]');
    insert into public.risk_changes (risk_id, changed_by, reason, summary) values (r, _user, 'Se ajustó el impacto legal a catastrófico por nueva circular del regulador.', 'Impacto Legal: 4 → 5');
    r := public.seed_risk(_org, a4, p8, rc[2], _user, 'Monitoreo de operaciones inusuales', 'Fraude con tarjetas clonadas no detectado a tiempo',
      'Reglas de monitoreo desactualizadas', 'Contracargos y pérdida para el banco',
      4, array[3,2,3,2,4], 'enviado', '[{"d":"Reglas de alerta en tiempo real","g":2,"e":2,"c":"30000"}]');
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[2], _user, 'Fraude con 23 tarjetas clonadas en cajeros de la zona norte.', 18750, current_date - 4);
    insert into public.events (organization_id, area_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, a1, rc[7], _user, 'La bóveda de documentos quedó abierta durante la noche tras el servicio de limpieza; no se detectaron faltantes.', 0, current_date - 1);
    perform public.seed_plan(_org, _user, 'Aprobación de créditos con estados financieros falsos', 'Validar los estados financieros de cada solicitud PyME contra la autoridad fiscal antes de aprobar.', null, current_date + 45, 'pendiente', null);
    perform public.seed_plan(_org, _user, 'Respaldos corruptos que no permiten restaurar', 'Probar la restauración completa de los respaldos cada trimestre y documentar el resultado.', 'Respaldo diario automático', current_date - 10, 'en_curso', 'Primera prueba de restauración programada con el proveedor.');
  elsif _template = 'fintech' then
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Producto y Pagos', public.seed_unit(_org, 'Gerencia de Producto')) returning id into a1;
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Plataforma e Infraestructura', public.seed_unit(_org, 'Gerencia de Tecnología')) returning id into a2;
    insert into public.areas (organization_id, name, management_unit_id) values (_org, 'Fraude y Cumplimiento', public.seed_unit(_org, 'Gerencia de Cumplimiento')) returning id into a3;
    insert into public.processes (organization_id, area_id, name) values (_org, a1, 'Procesamiento de pagos con tarjeta') returning id into p1;
    insert into public.processes (organization_id, area_id, name) values (_org, a1, 'Proveedores externos (BaaS)') returning id into p2;
    insert into public.processes (organization_id, area_id, name) values (_org, a2, 'APIs públicas') returning id into p3;
    insert into public.processes (organization_id, area_id, name) values (_org, a2, 'Infraestructura en la nube') returning id into p4;
    insert into public.processes (organization_id, area_id, name) values (_org, a3, 'Onboarding digital') returning id into p5;
    r := public.seed_risk(_org, a2, p3, rc[2], _user, 'Exposición de APIs a socios', 'Fuga de datos por API con autorización deficiente',
      'Pruebas de seguridad no incluidas en cada despliegue', 'Exposición de datos personales; multas de protección de datos',
      4, array[4,5,5,3,5], 'enviado', '[{"d":"Pruebas automáticas de seguridad en cada despliegue","g":3,"e":2,"c":"40000"}]');
    r := public.seed_risk(_org, a2, p4, rc[6], _user, 'Operación en un solo proveedor de nube', 'Caída regional del proveedor de nube',
      'Sin arquitectura multirregión', 'Servicio detenido para todos los clientes',
      2, array[4,2,4,5,5], 'validado', '[{"d":"Réplica en segunda región con conmutación probada","g":3,"e":3,"c":"120000"}]');
    r := public.seed_risk(_org, a1, p2, rc[7], _user, 'Dependencia del banco patrocinador (BaaS)', 'El banco patrocinador suspende la relación',
      'Hallazgos de cumplimiento no atendidos', 'Imposibilidad de operar cuentas',
      2, array[5,5,4,5,5], 'borrador', '[]');
    r := public.seed_risk(_org, a1, p1, rc[2], _user, 'Pagos con tarjeta en comercios en línea', 'Ola de contracargos por fraude de prueba de tarjetas',
      'Límites de velocidad laxos', 'Pérdidas por contracargos y penalidades de la red',
      4, array[3,2,2,2,3], 'enviado', '[{"d":"Límite de intentos por dispositivo","g":2,"e":2,"c":""}]');
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[2], _user, 'Ataque de prueba de tarjetas: 1,200 transacciones en 2 horas.', 9200, current_date - 6);
    r := public.seed_risk(_org, a3, p5, rc[2], _user, 'Verificación de identidad en la app', 'Cuentas abiertas con identidades sintéticas',
      'Verificación biométrica sin prueba de vida', 'Cuentas mula para lavado de dinero',
      3, array[3,5,4,2,2], 'borrador', '[{"d":"Validación de documento con proveedor externo","g":2,"e":2,"c":"25000"}]');
    insert into public.events (organization_id, area_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, a1, rc[4], _user, 'Soporte envió por error el estado de cuenta de un cliente al correo de otra persona.', 0, current_date - 1);
    perform public.seed_plan(_org, _user, 'Fuga de datos por API con autorización deficiente', 'Agregar pruebas de autorización por recurso a las pruebas automáticas de cada despliegue.', 'Pruebas automáticas de seguridad en cada despliegue', current_date + 30, 'en_curso', 'Se inició con las APIs de socios.');
    perform public.seed_plan(_org, _user, 'El banco patrocinador suspende la relación', 'Cerrar los hallazgos de cumplimiento abiertos y acordar un calendario de revisión con el banco patrocinador.', null, current_date - 7, 'pendiente', null);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.reset_demo_data()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare oid uuid := public.current_org_id(); tpl text;
begin
  if oid is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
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

drop function public.review_event(uuid, text, text, uuid);
CREATE OR REPLACE FUNCTION public.review_event(p_event uuid, p_outcome text, p_note text, p_risk uuid DEFAULT NULL::uuid, p_event_type uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid(); e public.events; note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into e from public.events where id = p_event for update;
  if not found or not exists (select 1 from public.organization_members m
      where m.organization_id = e.organization_id and m.user_id = uid and m.role = 'admin') then
    raise exception 'not allowed';
  end if;
  if note is null then raise exception 'review note required'; end if;
  if e.reviewed_at is not null then raise exception 'event already reviewed'; end if;
  if p_outcome not in ('kept', 'linked', 'new_risk') then raise exception 'unknown outcome'; end if;
  if e.risk_id is not null then raise exception 'event is linked to a risk; review it on the risk'; end if;
  if p_outcome in ('linked', 'new_risk') and (p_risk is null or not exists (select 1 from public.risks r where r.id = p_risk and r.organization_id = e.organization_id)) then
    raise exception 'risk not found in this organization';
  end if;
  if p_event_type is not null then
    update public.events set event_type_id = p_event_type, category_id = public.event_type_level1(p_event_type, e.organization_id) where id = e.id;
  end if;
  if p_outcome = 'kept' then
    update public.events set reviewed_at = now(), reviewed_by = uid, review_outcome = 'kept', review_note = note where id = e.id;
    return;
  end if;
  if p_risk is null or not exists (select 1 from public.risks r where r.id = p_risk and r.organization_id = e.organization_id) then
    raise exception 'risk not found in this organization';
  end if;
  if p_outcome = 'linked' then
    update public.events set risk_id = p_risk, review_note = note where id = e.id;
    update public.risks set needs_review = true where id = p_risk;
  else
    update public.events set risk_id = p_risk, reviewed_at = now(), reviewed_by = uid, review_outcome = 'new_risk', review_note = note where id = e.id;
  end if;
end $function$;

-- ===== CSV imports (admins only). p_dry_run runs the same import and undoes it, so the preview reports exactly what the real run will do. =====
create or replace function public.import_management_units(p_rows jsonb, p_dry_run boolean default false) returns jsonb
 language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_row jsonb; v_i int := 0; v_ins int := 0; v_upd int := 0; v_same int := 0;
  v_skip jsonb := '[]'::jsonb; v_res jsonb; v_un text; v_dn text; v_uid uuid; v_aid uuid; v_state text;
begin
  if v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'invalid input'; end if;
  begin
    for v_row in select t.value from jsonb_array_elements(p_rows) t loop
      v_i := v_i + 1; v_state := 'same';
      v_un := left(public.clean_text(v_row ->> 'management_unit'), 200);
      v_dn := left(public.clean_text(v_row ->> 'department'), 200);
      if v_un is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'unit_required'); continue;
      end if;
      select u.id into v_uid from public.management_units u where u.organization_id = v_org and public.norm_name(u.name) = public.norm_name(v_un) limit 1;
      if v_uid is null then
        insert into public.management_units (organization_id, name) values (v_org, v_un) returning id into v_uid;
        v_state := 'ins';
      end if;
      if v_dn is not null then
        -- A department is matched inside its unit; one that has no unit yet is linked instead of duplicated.
        select a.id into v_aid from public.areas a where a.organization_id = v_org and public.norm_name(a.name) = public.norm_name(v_dn) and a.management_unit_id = v_uid limit 1;
        if v_aid is null then
          select a.id into v_aid from public.areas a where a.organization_id = v_org and public.norm_name(a.name) = public.norm_name(v_dn) and a.management_unit_id is null limit 1;
          if v_aid is null then
            insert into public.areas (organization_id, name, management_unit_id) values (v_org, v_dn, v_uid);
            v_state := 'ins';
          else
            update public.areas set management_unit_id = v_uid where id = v_aid;
            if v_state = 'same' then v_state := 'upd'; end if;
          end if;
        end if;
      end if;
      if v_state = 'ins' then v_ins := v_ins + 1; elsif v_state = 'upd' then v_upd := v_upd + 1; else v_same := v_same + 1; end if;
    end loop;
    v_res := jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'unchanged', v_same, 'skipped', v_skip);
    if p_dry_run then raise exception using errcode = 'LVDRY', message = v_res::text; end if;
  exception when sqlstate 'LVDRY' then v_res := sqlerrm::jsonb;
  end;
  return v_res;
end $$;

create or replace function public.import_procedures(p_rows jsonb, p_dry_run boolean default false) returns jsonb
 language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_row jsonb; v_i int := 0; v_ins int := 0; v_upd int := 0; v_same int := 0;
  v_skip jsonb := '[]'::jsonb; v_res jsonb; v_code text; v_name text; v_old text; v_un text; v_dn text;
  v_uid uuid; v_aid uuid; v_au uuid; v_p public.processes;
begin
  if v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'invalid input'; end if;
  begin
    for v_row in select t.value from jsonb_array_elements(p_rows) t loop
      v_i := v_i + 1; v_uid := null; v_aid := null; v_au := null;
      v_code := left(public.clean_text(v_row ->> 'code'), 60);
      v_name := left(public.clean_text(v_row ->> 'name'), 300);
      v_old := left(public.clean_text(v_row ->> 'old_code'), 60);
      v_un := public.clean_text(v_row ->> 'management_unit');
      v_dn := public.clean_text(v_row ->> 'department');
      if v_name is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'name_required'); continue;
      end if;
      if v_un is not null then
        select u.id into v_uid from public.management_units u where u.organization_id = v_org and public.norm_name(u.name) = public.norm_name(v_un) limit 1;
        if v_uid is null then
          v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'unit_not_found', 'value', v_un,
            'closest', public.closest_name(v_un, array(select u.name from public.management_units u where u.organization_id = v_org)));
          continue;
        end if;
      end if;
      if v_dn is not null then
        select a.id, a.management_unit_id into v_aid, v_au from public.areas a
          where a.organization_id = v_org and public.norm_name(a.name) = public.norm_name(v_dn)
          order by (v_uid is not null and a.management_unit_id is not distinct from v_uid) desc limit 1;
        if v_aid is null then
          v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'department_not_found', 'value', v_dn,
            'closest', public.closest_name(v_dn, array(select a.name from public.areas a where a.organization_id = v_org)));
          continue;
        end if;
        if v_uid is not null and v_au is not null and v_au <> v_uid then
          v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'department_not_in_unit', 'value', v_dn); continue;
        end if;
        v_uid := coalesce(v_uid, v_au);
      end if;
      if v_uid is null and v_aid is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'unit_required'); continue;
      end if;
      if v_code is not null then
        select p.* into v_p from public.processes p where p.organization_id = v_org and p.code = v_code limit 1;
      else
        select p.* into v_p from public.processes p where p.organization_id = v_org and p.code is null
          and public.norm_name(p.name) = public.norm_name(v_name) and p.management_unit_id is not distinct from v_uid limit 1;
      end if;
      if v_p.id is null then
        insert into public.processes (organization_id, area_id, management_unit_id, code, old_code, name) values (v_org, v_aid, v_uid, v_code, v_old, v_name);
        v_ins := v_ins + 1;
      elsif v_p.name is distinct from v_name or (v_old is not null and v_p.old_code is distinct from v_old)
         or (v_uid is not null and v_p.management_unit_id is distinct from v_uid) or (v_aid is not null and v_p.area_id is distinct from v_aid) then
        update public.processes set name = v_name, old_code = coalesce(v_old, old_code),
          management_unit_id = coalesce(v_uid, management_unit_id), area_id = coalesce(v_aid, area_id) where id = v_p.id;
        v_upd := v_upd + 1;
      else
        v_same := v_same + 1;
      end if;
    end loop;
    v_res := jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'unchanged', v_same, 'skipped', v_skip);
    if p_dry_run then raise exception using errcode = 'LVDRY', message = v_res::text; end if;
  exception when sqlstate 'LVDRY' then v_res := sqlerrm::jsonb;
  end;
  return v_res;
end $$;

create or replace function public.import_event_types(p_rows jsonb, p_dry_run boolean default false) returns jsonb
 language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_row jsonb; v_i int := 0; v_ins int := 0; v_upd int := 0; v_same int := 0;
  v_skip jsonb := '[]'::jsonb; v_res jsonb; v_l1 text; v_c2 text; v_n2 text; v_c3 text; v_n3 text;
  v_cat uuid; v_id2 uuid; v_e2 public.event_types; v_e3 public.event_types; v_state text;
begin
  if v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'invalid input'; end if;
  begin
    for v_row in select t.value from jsonb_array_elements(p_rows) t loop
      v_i := v_i + 1; v_state := 'same';
      v_l1 := public.clean_text(v_row ->> 'level1');
      v_c2 := left(public.clean_text(v_row ->> 'level2_code'), 30);
      v_n2 := left(public.clean_text(v_row ->> 'level2_name'), 300);
      v_c3 := left(public.clean_text(v_row ->> 'level3_code'), 30);
      v_n3 := left(public.clean_text(v_row ->> 'level3_name'), 300);
      if v_l1 is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'level1_required'); continue;
      end if;
      select c.id into v_cat from public.risk_categories c where c.organization_id = v_org
        and public.norm_name(v_l1) in (public.norm_name(c.name ->> 'es'), public.norm_name(c.name ->> 'en')) limit 1;
      if v_cat is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'level1_not_found', 'value', v_l1,
          'closest', public.closest_name(v_l1, array(select c.name ->> 'es' from public.risk_categories c where c.organization_id = v_org)));
        continue;
      end if;
      if v_c2 is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'level2_required'); continue;
      end if;
      select e.* into v_e2 from public.event_types e where e.organization_id = v_org and e.level = 2 and e.code = v_c2;
      select e.* into v_e3 from public.event_types e where e.organization_id = v_org and e.level = 3 and e.code = v_c3;
      if v_e2.id is null and v_n2 is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'level2_name_required', 'value', v_c2); continue;
      end if;
      if v_c3 is not null and v_e3.id is null and v_n3 is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'level3_name_required', 'value', v_c3); continue;
      end if;
      if v_e2.id is null then
        insert into public.event_types (organization_id, level, code, name, parent_category_id) values (v_org, 2, v_c2, v_n2, v_cat) returning id into v_id2;
        v_state := 'ins';
      else
        v_id2 := v_e2.id;
        if v_e2.parent_category_id is distinct from v_cat or (v_n2 is not null and v_e2.name <> v_n2) then
          update public.event_types set parent_category_id = v_cat, name = coalesce(v_n2, name) where id = v_id2;
          v_state := 'upd';
        end if;
      end if;
      if v_c3 is not null then
        if v_e3.id is null then
          insert into public.event_types (organization_id, level, code, name, parent_id) values (v_org, 3, v_c3, v_n3, v_id2);
          v_state := 'ins';
        elsif v_e3.parent_id is distinct from v_id2 or (v_n3 is not null and v_e3.name <> v_n3) then
          update public.event_types set parent_id = v_id2, name = coalesce(v_n3, name) where id = v_e3.id;
          if v_state = 'same' then v_state := 'upd'; end if;
        end if;
      end if;
      if v_state = 'ins' then v_ins := v_ins + 1; elsif v_state = 'upd' then v_upd := v_upd + 1; else v_same := v_same + 1; end if;
    end loop;
    v_res := jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'unchanged', v_same, 'skipped', v_skip);
    if p_dry_run then raise exception using errcode = 'LVDRY', message = v_res::text; end if;
  exception when sqlstate 'LVDRY' then v_res := sqlerrm::jsonb;
  end;
  return v_res;
end $$;

create or replace function public.import_business_lines(p_rows jsonb, p_dry_run boolean default false) returns jsonb
 language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org_id(); v_row jsonb; v_i int := 0; v_ins int := 0; v_upd int := 0; v_same int := 0;
  v_skip jsonb := '[]'::jsonb; v_res jsonb; v_name text; v_desc text; v_b public.business_lines;
begin
  if v_org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'invalid input'; end if;
  begin
    for v_row in select t.value from jsonb_array_elements(p_rows) t loop
      v_i := v_i + 1;
      v_name := left(public.clean_text(v_row ->> 'name'), 200);
      v_desc := left(public.clean_text(v_row ->> 'description'), 1000);
      if v_name is null then
        v_skip := v_skip || jsonb_build_object('row', v_i, 'reason', 'name_required'); continue;
      end if;
      select b.* into v_b from public.business_lines b where b.organization_id = v_org and public.norm_name(b.name) = public.norm_name(v_name) limit 1;
      if v_b.id is null then
        insert into public.business_lines (organization_id, name, description) values (v_org, v_name, v_desc);
        v_ins := v_ins + 1;
      elsif v_desc is not null and v_b.description is distinct from v_desc then
        update public.business_lines set description = v_desc where id = v_b.id;
        v_upd := v_upd + 1;
      else
        v_same := v_same + 1;
      end if;
    end loop;
    v_res := jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'unchanged', v_same, 'skipped', v_skip);
    if p_dry_run then raise exception using errcode = 'LVDRY', message = v_res::text; end if;
  exception when sqlstate 'LVDRY' then v_res := sqlerrm::jsonb;
  end;
  return v_res;
end $$;

-- ===== who may call what =====
revoke execute on function public.clean_text(text), public.norm_name(text), public.name_similarity(text, text), public.closest_name(text, text[]),
  public.check_area(), public.sync_area_unit(), public.check_process(), public.guard_catalog_delete(), public.check_event_type(),
  public.event_type_level1(uuid, uuid), public.sync_risk_catalogs(), public.seed_bank_reference(uuid), public.seed_unit(uuid, text),
  public.seed_sample_catalogs(uuid) from public, anon, authenticated;
revoke execute on function public.import_management_units(jsonb, boolean), public.import_procedures(jsonb, boolean),
  public.import_event_types(jsonb, boolean), public.import_business_lines(jsonb, boolean),
  public.review_event(uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.import_management_units(jsonb, boolean), public.import_procedures(jsonb, boolean),
  public.import_event_types(jsonb, boolean), public.import_business_lines(jsonb, boolean),
  public.review_event(uuid, text, text, uuid, uuid) to authenticated, service_role;
