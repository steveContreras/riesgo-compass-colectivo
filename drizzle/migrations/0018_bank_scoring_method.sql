-- The bank's scoring method: companies with their own scale sets, controls as a catalog shared across risks.

-- ============ Companies and scale sets
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  name text not null,
  active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, name)
);
create unique index companies_one_default on public.companies (organization_id) where is_default;
revoke all on public.companies from public, anon, authenticated;
grant select on public.companies to authenticated;
grant update (name, active) on public.companies to authenticated;
grant all on public.companies to service_role;
alter table public.companies enable row level security;
create policy "read companies" on public.companies for select to authenticated
  using (organization_id = (select public.current_org_id()));
create policy "admin update companies" on public.companies for update to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()))
  with check (organization_id = (select public.current_org_id()));

alter table public.management_units add column company_id uuid references public.companies(id) on delete set null;
create index management_units_company_id_idx on public.management_units (company_id);

create or replace function public.check_unit_company() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.company_id is not null and not exists (select 1 from public.companies c where c.id = new.company_id and c.organization_id = new.organization_id) then
    raise exception 'company not found in this organization';
  end if;
  return new;
end $function$;
create trigger management_units_check before insert or update on public.management_units for each row execute function public.check_unit_company();

create table public.scale_sets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null unique references public.companies(id) on delete cascade,
  config jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index scale_sets_organization_id_idx on public.scale_sets (organization_id);
revoke all on public.scale_sets from public, anon, authenticated;
grant select on public.scale_sets to authenticated;
grant all on public.scale_sets to service_role;
alter table public.scale_sets enable row level security;
create policy "read scale sets" on public.scale_sets for select to authenticated
  using (organization_id = (select public.current_org_id()));

-- Append-only record of every change to a company's scale set: who, when, and the set before and after.
create table public.scale_set_changes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  changed_by uuid,
  changed_by_name text,
  note text,
  before jsonb,
  after jsonb not null,
  created_at timestamptz not null default now()
);
create index scale_set_changes_company_idx on public.scale_set_changes (company_id, created_at desc);
create index scale_set_changes_organization_id_idx on public.scale_set_changes (organization_id);
revoke all on public.scale_set_changes from public, anon, authenticated;
grant select on public.scale_set_changes to authenticated;
grant all on public.scale_set_changes to service_role;
alter table public.scale_set_changes enable row level security;
create policy "staff read scale set changes" on public.scale_set_changes for select to authenticated
  using (organization_id = (select public.current_org_id()) and (select public.is_org_staff()));

create or replace function public.default_scale_config() returns jsonb
language sql immutable set search_path to 'public' as $function$
  select '{"probability": [{"name": {"es": "Rara vez (cada 10 años o más)", "en": "Rare (every 10 years or more)"}, "description": {"es": "Puede ocurrir una vez cada 10 años o más.", "en": "May happen once every 10 years or more."}, "value": 5}, {"name": {"es": "Ocasional (cada 5 años)", "en": "Occasional (every 5 years)"}, "description": {"es": "Puede ocurrir una vez cada 5 años.", "en": "May happen once every 5 years."}, "value": 10}, {"name": {"es": "Poco frecuente (anual)", "en": "Infrequent (yearly)"}, "description": {"es": "Puede ocurrir una vez al año.", "en": "May happen once a year."}, "value": 25}, {"name": {"es": "Frecuente (trimestral)", "en": "Frequent (quarterly)"}, "description": {"es": "Puede ocurrir una vez por trimestre.", "en": "May happen once a quarter."}, "value": 50}, {"name": {"es": "Muy frecuente (mensual)", "en": "Very frequent (monthly)"}, "description": {"es": "Puede ocurrir una vez al mes o más.", "en": "May happen once a month or more."}, "value": 75}], "dimensions": [{"id": "eco", "name": {"es": "Económico", "en": "Economic"}, "weight": 30, "active": true, "levels": [{"description": {"es": "Hasta Q185,000", "en": "Up to Q185,000"}, "active": true}, {"description": {"es": "De Q185,000 a Q370,000", "en": "Q185,000 to Q370,000"}, "active": true}, {"description": {"es": "De Q370,000 a Q555,000", "en": "Q370,000 to Q555,000"}, "active": true}, {"description": {"es": "De Q555,000 a Q740,000", "en": "Q555,000 to Q740,000"}, "active": true}, {"description": {"es": "Más de Q740,000", "en": "Above Q740,000"}, "active": true}]}, {"id": "legal", "name": {"es": "Legal", "en": "Legal"}, "weight": 30, "active": true, "levels": [{"description": {"es": "Observación sin sanción", "en": "Observation without penalty"}, "active": true}, {"description": {"es": "Amonestación o requerimiento del regulador", "en": "Warning or request from the regulator"}, "active": true}, {"description": {"es": "Multa menor o proceso administrativo", "en": "Minor fine or administrative proceeding"}, "active": true}, {"description": {"es": "Multa significativa o demanda", "en": "Significant fine or lawsuit"}, "active": true}, {"description": {"es": "Sanción grave, suspensión o pérdida de licencia", "en": "Severe sanction, suspension or loss of licence"}, "active": true}]}, {"id": "rep", "name": {"es": "Reputacional", "en": "Reputational"}, "weight": 25, "active": true, "levels": [{"description": {"es": "Sin difusión; conocimiento interno", "en": "No exposure; known internally only"}, "active": true}, {"description": {"es": "Quejas aisladas de clientes", "en": "Isolated customer complaints"}, "active": true}, {"description": {"es": "Difusión local o en redes sociales", "en": "Local or social media exposure"}, "active": true}, {"description": {"es": "Cobertura en medios nacionales", "en": "National media coverage"}, "active": true}, {"description": {"es": "Pérdida generalizada de confianza", "en": "Widespread loss of trust"}, "active": true}]}, {"id": "tec", "name": {"es": "Tecnológico", "en": "Technological"}, "weight": 15, "active": true, "levels": [{"description": {"es": "Falla menor sin interrupción", "en": "Minor fault without interruption"}, "active": true}, {"description": {"es": "Interrupción breve de un servicio no crítico", "en": "Short interruption of a non-critical service"}, "active": true}, {"description": {"es": "Interrupción de un servicio crítico por horas", "en": "Critical service interrupted for hours"}, "active": true}, {"description": {"es": "Interrupción de servicios críticos por un día o más", "en": "Critical services interrupted for a day or more"}, "active": true}, {"description": {"es": "Pérdida de datos o caída total prolongada", "en": "Data loss or prolonged total outage"}, "active": true}]}], "severityNames": [{"es": "Inferior", "en": "Minimal"}, {"es": "Bajo", "en": "Low"}, {"es": "Moderado", "en": "Moderate"}, {"es": "Crítico", "en": "Critical"}, {"es": "Catastrófico", "en": "Catastrophic"}], "points": [20, 45, 65, 85, 100], "severityBands": [10, 25, 50, 75], "probabilityBands": [5.1, 10.1, 25.1, 50.1], "grid": {"1-1": "inferior", "1-2": "inferior", "1-3": "bajo", "1-4": "bajo", "1-5": "bajo", "2-1": "inferior", "2-2": "bajo", "2-3": "bajo", "2-4": "alto", "2-5": "alto", "3-1": "inferior", "3-2": "bajo", "3-3": "alto", "3-4": "alto", "3-5": "critico", "4-1": "bajo", "4-2": "bajo", "4-3": "alto", "4-4": "critico", "4-5": "critico", "5-1": "bajo", "5-2": "alto", "5-3": "alto", "5-4": "critico", "5-5": "critico"}, "levels": [{"key": "inferior", "name": {"es": "Inferior", "en": "Minimal"}, "color": "#00B0F0"}, {"key": "bajo", "name": {"es": "Bajo", "en": "Low"}, "color": "#00B050"}, {"key": "alto", "name": {"es": "Alto", "en": "High"}, "color": "#FFFF00"}, {"key": "critico", "name": {"es": "Crítico", "en": "Critical"}, "color": "#FF0000"}], "actionPlanLevels": ["alto", "critico"], "control": {"design": [{"key": "d_responsable", "weight": 10, "max": 2}, {"key": "d_mejora", "weight": 10, "max": 3}, {"key": "d_finalidad", "weight": 15, "max": 3}, {"key": "d_ejecucion", "weight": 25, "max": 3}, {"key": "d_frecuencia", "weight": 25, "max": 4}, {"key": "d_evidencia", "weight": 15, "max": 4}], "execution": [{"key": "e_eventos", "weight": 20}, {"key": "e_diseno", "weight": 40}, {"key": "e_evidencia", "weight": 40}], "factors": [0, 0.3, 0.6, 0.95]}}'::jsonb
$function$;

-- Null when the scale set is well formed, otherwise what is wrong with it.
create or replace function public.scale_config_error(c jsonb) returns text
language plpgsql immutable set search_path to 'public' as $function$
declare k text; n int;
begin
  if c is null or jsonb_typeof(c) <> 'object' or length(c::text) > 200000 then return 'invalid scale set'; end if;
  if jsonb_typeof(c -> 'probability') <> 'array' or jsonb_array_length(c -> 'probability') <> 5
     or exists (select 1 from jsonb_array_elements(c -> 'probability') p where jsonb_typeof(p -> 'value') <> 'number' or (p ->> 'value')::numeric not between 0 and 100) then
    return 'probability needs 5 levels with a value between 0 and 100';
  end if;
  if jsonb_typeof(c -> 'dimensions') <> 'array' or jsonb_array_length(c -> 'dimensions') not between 1 and 12
     or exists (select 1 from jsonb_array_elements(c -> 'dimensions') d where coalesce(d ->> 'id', '') = '' or jsonb_typeof(d -> 'weight') <> 'number' or (d ->> 'weight')::numeric < 0
        or jsonb_typeof(d -> 'active') <> 'boolean' or jsonb_typeof(d -> 'levels') <> 'array' or jsonb_array_length(d -> 'levels') <> 5)
     or (select count(distinct d ->> 'id') from jsonb_array_elements(c -> 'dimensions') d) <> jsonb_array_length(c -> 'dimensions') then
    return 'invalid impact dimensions';
  end if;
  if not exists (select 1 from jsonb_array_elements(c -> 'dimensions') d where (d ->> 'active')::boolean and (d ->> 'weight')::numeric > 0) then
    return 'at least one impact dimension needs a weight';
  end if;
  if jsonb_typeof(c -> 'points') <> 'array' or jsonb_array_length(c -> 'points') <> 5
     or exists (select 1 from jsonb_array_elements(c -> 'points') p where jsonb_typeof(p) <> 'number' or (p #>> '{}')::numeric not between 0 and 100) then
    return 'points need 5 values between 0 and 100';
  end if;
  foreach k in array array['severityBands', 'probabilityBands'] loop
    if jsonb_typeof(c -> k) <> 'array' or jsonb_array_length(c -> k) <> 4
       or exists (select 1 from jsonb_array_elements(c -> k) p where jsonb_typeof(p) <> 'number')
       or exists (select 1 from generate_series(0, 2) i where (c -> k ->> i)::numeric >= (c -> k ->> (i + 1))::numeric) then
      return 'bands need 4 increasing values';
    end if;
  end loop;
  if jsonb_typeof(c -> 'levels') <> 'array'
     or (select array_agg(l ->> 'key' order by l ->> 'key') from jsonb_array_elements(c -> 'levels') l) is distinct from array['alto', 'bajo', 'critico', 'inferior']
     or exists (select 1 from jsonb_array_elements(c -> 'levels') l where coalesce(l ->> 'color', '') !~ '^#[0-9A-Fa-f]{6}$') then
    return 'invalid risk levels or colours';
  end if;
  if jsonb_typeof(c -> 'grid') <> 'object' then return 'invalid grid'; end if;
  select count(*) into n from generate_series(1, 5) p, generate_series(1, 5) s
    where (c -> 'grid' ->> (p || '-' || s)) in ('inferior', 'bajo', 'alto', 'critico');
  if n <> 25 then return 'the grid needs a level in each of its 25 cells'; end if;
  if jsonb_typeof(c -> 'actionPlanLevels') <> 'array'
     or exists (select 1 from jsonb_array_elements_text(c -> 'actionPlanLevels') l where l not in ('inferior', 'bajo', 'alto', 'critico')) then
    return 'invalid action plan levels';
  end if;
  if jsonb_typeof(c -> 'severityNames') <> 'array' or jsonb_array_length(c -> 'severityNames') <> 5 or jsonb_typeof(c -> 'control') <> 'object' then
    return 'invalid scale set';
  end if;
  return null;
end $function$;

-- Every organization has one default company, "Principal", with the bank's default scale set.
create or replace function public.seed_method(_org uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare cid uuid;
begin
  select id into cid from public.companies where organization_id = _org and is_default;
  if cid is null then
    insert into public.companies (organization_id, name, is_default) values (_org, 'Principal', true) returning id into cid;
  end if;
  insert into public.scale_sets (organization_id, company_id, config) values (_org, cid, public.default_scale_config())
    on conflict (company_id) do nothing;
end $function$;

-- The scale set a risk uses: the one of its management unit's company, or of the default company.
create or replace function public.risk_scale(_org uuid, _unit uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $function$
  select s.config from public.scale_sets s
  where s.organization_id = _org and s.company_id = coalesce(
    (select u.company_id from public.management_units u where u.id = _unit and u.organization_id = _org),
    (select c.id from public.companies c where c.organization_id = _org and c.is_default))
$function$;

-- A new company starts as a copy of another company's scale set (the default company's when none is given).
create or replace function public.create_company(p_name text, p_copy_from uuid default null) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); org uuid := public.current_org_id(); src public.companies; cfg jsonb; cid uuid; who text;
  nm text := left(trim(coalesce(p_name, '')), 200);
begin
  if uid is null or org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if nm = '' then raise exception 'name required'; end if;
  if exists (select 1 from public.companies where organization_id = org and lower(name) = lower(nm)) then raise exception 'a company with this name already exists'; end if;
  select * into src from public.companies where organization_id = org and (id = p_copy_from or (p_copy_from is null and is_default));
  if not found then raise exception 'company to copy not found'; end if;
  select config into cfg from public.scale_sets where company_id = src.id;
  cfg := coalesce(cfg, public.default_scale_config());
  select coalesce(nullif(trim(full_name), ''), email) into who from public.profiles where id = uid;
  insert into public.companies (organization_id, name) values (org, nm) returning id into cid;
  insert into public.scale_sets (organization_id, company_id, config, updated_by) values (org, cid, cfg, uid);
  insert into public.scale_set_changes (organization_id, company_id, changed_by, changed_by_name, note, before, after)
    values (org, cid, uid, who, 'Copiado de ' || src.name, null, cfg);
  return cid;
end $function$;

-- The only way a scale set changes. The control criteria are not editable from the screen, so they are kept as they were.
create or replace function public.save_scale_set(p_company uuid, p_config jsonb, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); org uuid := public.current_org_id(); old public.scale_sets; cfg jsonb; err text; who text;
begin
  if uid is null or org is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  select * into old from public.scale_sets where company_id = p_company and organization_id = org for update;
  if not found then raise exception 'not allowed'; end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' then raise exception 'invalid scale set'; end if;
  cfg := p_config || jsonb_build_object('control', old.config -> 'control');
  err := public.scale_config_error(cfg);
  if err is not null then raise exception '%', err; end if;
  if cfg = old.config then return; end if;
  select coalesce(nullif(trim(full_name), ''), email) into who from public.profiles where id = uid;
  update public.scale_sets set config = cfg, updated_at = now(), updated_by = uid where id = old.id;
  insert into public.scale_set_changes (organization_id, company_id, changed_by, changed_by_name, note, before, after)
    values (org, p_company, uid, who, left(nullif(trim(coalesce(p_note, '')), ''), 1000), old.config, cfg);
end $function$;

-- ============ Controls: a catalog of the organization, linked to risks
alter table public.controls
  add column organization_id uuid references public.organizations(id) on delete cascade,
  add column code text,
  add column name text not null default '',
  add column supervisor text,
  add column management_unit_id uuid references public.management_units(id) on delete set null,
  add column d_responsable integer not null default 0 check (d_responsable between 0 and 2),
  add column d_mejora integer not null default 0 check (d_mejora between 0 and 3),
  add column d_finalidad integer not null default 0 check (d_finalidad between 0 and 3),
  add column d_ejecucion integer not null default 0 check (d_ejecucion between 0 and 3),
  add column d_frecuencia integer not null default 0 check (d_frecuencia between 0 and 4),
  add column d_evidencia integer not null default 0 check (d_evidencia between 0 and 4),
  add column e_eventos boolean not null default false,
  add column e_diseno boolean not null default false,
  add column e_evidencia boolean not null default false,
  add column mit_probability integer not null default 0 check (mit_probability between 0 and 3),
  add column mit_impact integer not null default 0 check (mit_impact between 0 and 3),
  add column active boolean not null default true,
  add column created_by uuid,
  add column updated_by uuid,
  add column updated_at timestamptz not null default now();
alter table public.controls alter column description set default '';
alter table public.controls alter column design set default 1;
alter table public.controls alter column effectiveness set default 1;
comment on column public.controls.risk_id is 'DEPRECATED: replaced by risk_controls (one control, several risks)';
comment on column public.controls.design is 'DEPRECATED: replaced by the d_* design criteria';
comment on column public.controls.effectiveness is 'DEPRECATED: replaced by the e_* execution criteria';
comment on column public.controls.annual_cost is 'DEPRECATED: not part of the bank''s control rating';
comment on table public.impact_categories is 'DEPRECATED: replaced by the impact dimensions of scale_sets.config';

create table public.risk_controls (
  risk_id uuid not null references public.risks(id) on delete cascade,
  control_id uuid not null references public.controls(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (risk_id, control_id)
);
create index risk_controls_control_id_idx on public.risk_controls (control_id);
revoke all on public.risk_controls from public, anon, authenticated;
grant select on public.risk_controls to authenticated;
grant all on public.risk_controls to service_role;
alter table public.risk_controls enable row level security;
create policy "read risk controls" on public.risk_controls for select to authenticated
  using (risk_id in (select r.id from public.risks r));

-- Existing controls: each becomes a catalog control linked to its risk. Old design and effectiveness (1-3) map to
-- Forma de ejecución and Evidencia; the other criteria start at 0, execution at "no", both mitigation levels at 2.
update public.controls c set
  organization_id = r.organization_id, name = left(c.description, 300), description = '',
  management_unit_id = r.management_unit_id, created_by = r.created_by,
  d_ejecucion = c.design, d_evidencia = c.effectiveness, mit_probability = 2, mit_impact = 2
  from public.risks r where r.id = c.risk_id;
insert into public.risk_controls (risk_id, control_id) select c.risk_id, c.id from public.controls c where c.risk_id is not null;
update public.controls set risk_id = null where risk_id is not null;
create index controls_organization_id_idx on public.controls (organization_id);
create index controls_management_unit_id_idx on public.controls (management_unit_id);
create unique index controls_org_code_key on public.controls (organization_id, code) where code is not null;

drop policy if exists "read controls" on public.controls;
drop policy if exists "insert controls" on public.controls;
drop policy if exists "update controls" on public.controls;
drop policy if exists "delete controls" on public.controls;
revoke all on public.controls from public, anon, authenticated;
grant select on public.controls to authenticated;
create policy "read controls" on public.controls for select to authenticated
  using (organization_id = (select public.current_org_id()));

-- How many risks use each control, counting risks the reader may not see.
create or replace function public.control_usage() returns table (control_id uuid, risks integer)
language sql stable security definer set search_path to 'public' as $function$
  select k.control_id, count(*)::integer from public.risk_controls k join public.risks r on r.id = k.risk_id
  where r.organization_id = public.current_org_id() group by k.control_id
$function$;

-- The bank's wording of a control criterion and of its levels, for the history summaries.
create or replace function public.control_label(_key text, _lvl integer default null) returns text
language sql immutable set search_path to 'public' as $function$
  select case when _lvl is null then
    case _key when 'd_responsable' then 'Responsable' when 'd_mejora' then 'Mejora continua' when 'd_finalidad' then 'Finalidad'
      when 'd_ejecucion' then 'Forma de ejecución' when 'd_frecuencia' then 'Frecuencia' when 'd_evidencia' then 'Evidencia'
      when 'e_eventos' then '¿Sin eventos que afecten el control?' when 'e_diseno' then '¿El diseño es efectivo?' when 'e_evidencia' then '¿La evidencia es efectiva?'
      when 'mit_probability' then 'Mitigación de probabilidad' when 'mit_impact' then 'Mitigación de impacto' else _key end
  else _lvl || coalesce(' ' || case _key
    when 'd_responsable' then (array['Sin definir', 'No asignado', 'Asignado'])[_lvl + 1]
    when 'd_mejora' then (array['Ninguna', 'Inicial', 'Administrado', 'Optimizado'])[_lvl + 1]
    when 'd_finalidad' then (array['Sin definir', 'Correctivo', 'Detectivo', 'Preventivo'])[_lvl + 1]
    when 'd_ejecucion' then (array['Sin definir', 'Manual', 'Semiautomático', 'Automático'])[_lvl + 1]
    when 'd_frecuencia' then (array['Sin definir', 'Ocasional', 'Mensual', 'Semanal', 'Diario'])[_lvl + 1]
    when 'd_evidencia' then (array['Inexistente', 'Deficiente', 'Limitada', 'Adecuada', 'Óptima'])[_lvl + 1]
    end, '') end
$function$;

-- The only way a control is created or changed. A change is written to the history of every risk that uses the control.
create or replace function public.save_control(p_control uuid default null, p_fields jsonb default '{}'::jsonb, p_reason text default null) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  uid uuid := auth.uid(); org uuid := public.current_org_id(); staff boolean := public.is_org_staff(); adm boolean := public.is_org_admin();
  uarea uuid := public.user_area_id();
  c public.controls; f jsonb; who text; taken text; cid uuid;
  reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_name text; v_code text; v_desc text; v_sup text; v_unit uuid; v_active boolean;
  k text; o integer; n integer; ob boolean; nb boolean;
  parts text[] := '{}'; changes jsonb := '[]'::jsonb; label text;
begin
  if uid is null or org is null or (not staff and uarea is null) then raise exception 'not allowed'; end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then raise exception 'invalid input'; end if;
  if p_control is null then
    f := jsonb_build_object('d_responsable', 0, 'd_mejora', 0, 'd_finalidad', 0, 'd_ejecucion', 0, 'd_frecuencia', 0, 'd_evidencia', 0,
      'e_eventos', false, 'e_diseno', false, 'e_evidencia', false, 'mit_probability', 0, 'mit_impact', 0, 'active', true) || p_fields;
  else
    select * into c from public.controls where id = p_control and organization_id = org for update;
    if not found then raise exception 'not allowed'; end if;
    if not staff then
      -- Owners edit a control only while nothing but their own drafts use it; an unused one only when they created it.
      if exists (select 1 from public.risk_controls l join public.risks r on r.id = l.risk_id
            where l.control_id = c.id and (r.status <> 'borrador' or r.area_id is distinct from uarea or r.archived_at is not null))
         or (c.created_by is distinct from uid and not exists (select 1 from public.risk_controls l where l.control_id = c.id)) then
        raise exception 'control is used by other risks';
      end if;
    elsif not adm then
      -- Taken by another analyst: only that analyst or an administrator changes what the risk is rated with.
      select r.assigned_name into taken from public.risk_controls l join public.risks r on r.id = l.risk_id
        where l.control_id = c.id and r.archived_at is null and r.assigned_to is not null and r.assigned_to <> uid limit 1;
      if found then raise exception 'taken by %', coalesce(taken, '—'); end if;
    end if;
    f := to_jsonb(c) || p_fields;
  end if;

  v_name := left(trim(coalesce(f ->> 'name', '')), 300);
  v_code := left(nullif(trim(coalesce(f ->> 'code', '')), ''), 40);
  v_desc := left(trim(coalesce(f ->> 'description', '')), 2000);
  v_sup := left(nullif(trim(coalesce(f ->> 'supervisor', '')), ''), 300);
  v_unit := nullif(f ->> 'management_unit_id', '')::uuid;
  v_active := coalesce((f ->> 'active')::boolean, true);
  if v_name = '' then raise exception 'control name required'; end if;
  if v_code is not null and exists (select 1 from public.controls x where x.organization_id = org and x.code = v_code and x.id is distinct from p_control) then
    raise exception 'control code already used';
  end if;
  if v_unit is not null and not exists (select 1 from public.management_units u where u.id = v_unit and u.organization_id = org) then
    raise exception 'management unit not found in this organization';
  end if;
  if jsonb_typeof(f -> 'd_responsable') <> 'number' or jsonb_typeof(f -> 'd_mejora') <> 'number' or jsonb_typeof(f -> 'd_finalidad') <> 'number'
     or jsonb_typeof(f -> 'd_ejecucion') <> 'number' or jsonb_typeof(f -> 'd_frecuencia') <> 'number' or jsonb_typeof(f -> 'd_evidencia') <> 'number'
     or jsonb_typeof(f -> 'mit_probability') <> 'number' or jsonb_typeof(f -> 'mit_impact') <> 'number'
     or jsonb_typeof(f -> 'e_eventos') <> 'boolean' or jsonb_typeof(f -> 'e_diseno') <> 'boolean' or jsonb_typeof(f -> 'e_evidencia') <> 'boolean'
     or (f ->> 'd_responsable')::numeric not in (0, 1, 2) or (f ->> 'd_mejora')::numeric not in (0, 1, 2, 3) or (f ->> 'd_finalidad')::numeric not in (0, 1, 2, 3)
     or (f ->> 'd_ejecucion')::numeric not in (0, 1, 2, 3) or (f ->> 'd_frecuencia')::numeric not in (0, 1, 2, 3, 4) or (f ->> 'd_evidencia')::numeric not in (0, 1, 2, 3, 4)
     or (f ->> 'mit_probability')::numeric not in (0, 1, 2, 3) or (f ->> 'mit_impact')::numeric not in (0, 1, 2, 3) then
    raise exception 'invalid control';
  end if;

  if p_control is null then
    insert into public.controls (organization_id, code, name, description, supervisor, management_unit_id,
        d_responsable, d_mejora, d_finalidad, d_ejecucion, d_frecuencia, d_evidencia, e_eventos, e_diseno, e_evidencia, mit_probability, mit_impact,
        active, created_by, updated_by)
      values (org, v_code, v_name, v_desc, v_sup, v_unit,
        (f ->> 'd_responsable')::integer, (f ->> 'd_mejora')::integer, (f ->> 'd_finalidad')::integer, (f ->> 'd_ejecucion')::integer, (f ->> 'd_frecuencia')::integer, (f ->> 'd_evidencia')::integer,
        (f ->> 'e_eventos')::boolean, (f ->> 'e_diseno')::boolean, (f ->> 'e_evidencia')::boolean, (f ->> 'mit_probability')::integer, (f ->> 'mit_impact')::integer,
        v_active, uid, uid)
      returning id into cid;
    return cid;
  end if;

  -- What changed, in the bank's words (summary) and as data (details) for the history of each linked risk.
  if c.code is distinct from v_code then
    parts := parts || ('Código ' || coalesce(c.code, '—') || ' → ' || coalesce(v_code, '—'));
    changes := changes || jsonb_build_object('key', 'code', 'old', c.code, 'new', v_code);
  end if;
  if c.name <> v_name then
    parts := parts || ('Nombre ' || left(c.name, 80) || ' → ' || left(v_name, 80));
    changes := changes || jsonb_build_object('key', 'name', 'old', left(c.name, 300), 'new', v_name);
  end if;
  if c.description <> v_desc then
    parts := parts || 'Descripción'::text;
    changes := changes || jsonb_build_object('key', 'description', 'old', left(c.description, 300), 'new', left(v_desc, 300));
  end if;
  if c.supervisor is distinct from v_sup then
    parts := parts || ('Supervisa ' || coalesce(c.supervisor, '—') || ' → ' || coalesce(v_sup, '—'));
    changes := changes || jsonb_build_object('key', 'supervisor', 'old', c.supervisor, 'new', v_sup);
  end if;
  if c.management_unit_id is distinct from v_unit then
    parts := parts || 'Gerencia'::text;
    changes := changes || jsonb_build_object('key', 'management_unit',
      'old', (select u.name from public.management_units u where u.id = c.management_unit_id),
      'new', (select u.name from public.management_units u where u.id = v_unit));
  end if;
  foreach k in array array['d_responsable', 'd_mejora', 'd_finalidad', 'd_ejecucion', 'd_frecuencia', 'd_evidencia', 'mit_probability', 'mit_impact'] loop
    o := (to_jsonb(c) ->> k)::integer; n := (f ->> k)::integer;
    if o <> n then
      parts := parts || (public.control_label(k) || ' ' || public.control_label(k, o) || ' → ' || public.control_label(k, n));
      changes := changes || jsonb_build_object('key', k, 'old', o, 'new', n);
    end if;
  end loop;
  foreach k in array array['e_eventos', 'e_diseno', 'e_evidencia', 'active'] loop
    ob := (to_jsonb(c) ->> k)::boolean; nb := case when k = 'active' then v_active else (f ->> k)::boolean end;
    if ob <> nb then
      parts := parts || (case when k = 'active' then 'Activo' else public.control_label(k) end || ' ' || case when ob then 'Sí' else 'No' end || ' → ' || case when nb then 'Sí' else 'No' end);
      changes := changes || jsonb_build_object('key', k, 'old', ob, 'new', nb);
    end if;
  end loop;
  if cardinality(parts) = 0 then return c.id; end if;

  -- Like any other change by Risk to a risk that is not a draft, it needs a reason.
  if staff and reason is null and exists (select 1 from public.risk_controls l join public.risks r on r.id = l.risk_id where l.control_id = c.id and r.status <> 'borrador') then
    raise exception 'change reason required';
  end if;
  update public.controls set code = v_code, name = v_name, description = v_desc, supervisor = v_sup, management_unit_id = v_unit,
    d_responsable = (f ->> 'd_responsable')::integer, d_mejora = (f ->> 'd_mejora')::integer, d_finalidad = (f ->> 'd_finalidad')::integer,
    d_ejecucion = (f ->> 'd_ejecucion')::integer, d_frecuencia = (f ->> 'd_frecuencia')::integer, d_evidencia = (f ->> 'd_evidencia')::integer,
    e_eventos = (f ->> 'e_eventos')::boolean, e_diseno = (f ->> 'e_diseno')::boolean, e_evidencia = (f ->> 'e_evidencia')::boolean,
    mit_probability = (f ->> 'mit_probability')::integer, mit_impact = (f ->> 'mit_impact')::integer,
    active = v_active, updated_by = uid, updated_at = now()
    where id = c.id;
  select coalesce(nullif(trim(p.full_name), ''), p.email) into who from public.profiles p where p.id = uid;
  label := coalesce(c.code, left(c.name, 80));
  insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details)
    select l.risk_id, uid, who, coalesce(left(reason, 1000), 'Control modificado'),
      left('Control ' || label || ' modificado: ' || array_to_string(parts, ', '), 2000),
      jsonb_build_array(jsonb_build_object('field', 'control_edit', 'code', c.code, 'name', v_name, 'changes', changes))
    from public.risk_controls l where l.control_id = c.id;
  return c.id;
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
      -- The valuation is frozen with the method data it used: the company's scale set, the ratings and the controls' criteria.
      snap := jsonb_build_object(
        'method', 'bank-1',
        'scale', public.risk_scale(old.organization_id, new.management_unit_id),
        'probability', new.probability,
        'impacts', new.impacts,
        'controls', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'active', c.active, 'd_responsable', c.d_responsable, 'd_mejora', c.d_mejora, 'd_finalidad', c.d_finalidad, 'd_ejecucion', c.d_ejecucion, 'd_frecuencia', c.d_frecuencia, 'd_evidencia', c.d_evidencia, 'e_eventos', c.e_eventos, 'e_diseno', c.e_diseno, 'e_evidencia', c.e_evidencia, 'mit_probability', c.mit_probability, 'mit_impact', c.mit_impact) order by c.created_at, c.id)
          from public.risk_controls k join public.controls c on c.id = k.control_id where k.risk_id = old.id), '[]'::jsonb));
    end if;
    insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details, snapshot)
      values (old.id, uid, who, left(coalesce(reason, case when validated then 'Validado' end, atext), 1000), array_to_string(parts, ', '), det, snap);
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

CREATE OR REPLACE FUNCTION public.create_action_plan(p_risk uuid, p_description text, p_control uuid DEFAULT NULL::uuid, p_responsible uuid DEFAULT NULL::uuid, p_due date DEFAULT NULL::date, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    select coalesce(c.code || ' · ', '') || c.name into ctl from public.controls c join public.risk_controls k on k.control_id = c.id where c.id = p_control and k.risk_id = r.id;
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
end $function$;

CREATE OR REPLACE FUNCTION public.seed_plan(_org uuid, _user uuid, _risk text, _desc text, _control text, _due date, _status text, _note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rid uuid; cid uuid; nm text; pid uuid;
begin
  select id into rid from public.risks where organization_id = _org and risk = _risk limit 1;
  if rid is null or _user is null then return; end if;
  if _control is not null then select c.id into cid from public.controls c join public.risk_controls k on k.control_id = c.id where k.risk_id = rid and c.name = _control limit 1; end if;
  select coalesce(nullif(trim(full_name), ''), email) into nm from public.profiles where id = _user;
  insert into public.action_plans (organization_id, risk_id, description, control_id, control_text, responsible_id, responsible_name, due_date, status, created_by, created_at)
    values (_org, rid, _desc, cid, case when cid is not null then _control end, _user, nm, _due, _status, _user, now() - interval '20 days') returning id into pid;
  insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, created_at)
    values (pid, _user, nm, 'pendiente', _due, now() - interval '20 days');
  if _status <> 'pendiente' then
    insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, note, created_at)
      values (pid, _user, nm, _status, _due, _note, now() - interval '8 days');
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

CREATE OR REPLACE FUNCTION public.seed_reference(_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.seed_method(_org);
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

CREATE OR REPLACE FUNCTION public.seed_risk(_org uuid, _area uuid, _proc uuid, _cat uuid, _user uuid, _act text, _risk text, _cause text, _cons text, _prob integer, _imp integer[], _status risk_status, _controls jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare dims text[] := array['eco', 'legal', 'rep', 'tec']; imps jsonb := '{}'::jsonb; rid uuid; c jsonb; i int; rt uuid; fa uuid; et uuid; cs int; cid uuid; un uuid;
begin
  -- _imp: the ratings of Económico, Legal, Reputacional and Tecnológico (0 = No aplica).
  for i in 1..least(4, coalesce(array_length(_imp, 1), 0)) loop imps := imps || jsonb_build_object(dims[i], _imp[i]); end loop;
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
  select management_unit_id into un from public.areas where id = _area;
  -- A control is {k code, n name, d [6 design levels], e [3 execution answers], p, i}; a code already in the catalog is linked, not repeated.
  for c in select * from jsonb_array_elements(_controls) loop
    select id into cid from public.controls where organization_id = _org and code = c ->> 'k';
    if cid is null then
      insert into public.controls (organization_id, code, name, management_unit_id, created_by,
          d_responsable, d_mejora, d_finalidad, d_ejecucion, d_frecuencia, d_evidencia, e_eventos, e_diseno, e_evidencia, mit_probability, mit_impact)
        values (_org, c ->> 'k', c ->> 'n', un, _user,
          (c -> 'd' ->> 0)::int, (c -> 'd' ->> 1)::int, (c -> 'd' ->> 2)::int, (c -> 'd' ->> 3)::int, (c -> 'd' ->> 4)::int, (c -> 'd' ->> 5)::int,
          (c -> 'e' ->> 0) = '1', (c -> 'e' ->> 1) = '1', (c -> 'e' ->> 2) = '1', (c ->> 'p')::int, (c ->> 'i')::int)
        returning id into cid;
    end if;
    insert into public.risk_controls (risk_id, control_id) values (rid, cid) on conflict do nothing;
  end loop;
  return rid;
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
      5, array[5,4,5,5], 'validado', '[{"k":"C-001","n":"Firewall de aplicaciones (WAF) y mitigación DDoS","d":[2,2,3,3,4,3],"e":[1,1,1],"p":3,"i":1},{"k":"C-002","n":"Respaldos inmutables fuera de línea, probados cada trimestre","d":[2,2,1,2,1,3],"e":[1,1,1],"p":0,"i":3}]');
    insert into public.risk_changes (risk_id, changed_by, reason, summary) values (r, _user, 'Validado por Riesgos tras revisar la prueba de penetración del trimestre.', 'Estado: enviado → validado');
    r := public.seed_risk(_org, a1, p2, rc[6], _user, 'Envío de transferencias al cierre del día', 'Caída del enlace con la cámara de compensación',
      'Enlace de comunicaciones sin redundancia', 'Pagos de clientes no liquidados; penalidades del banco central',
      3, array[4,5,4,5], 'validado', '[{"k":"C-003","n":"Enlace de respaldo con otro proveedor","d":[2,2,3,3,4,3],"e":[1,1,1],"p":2,"i":2}]');
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[6], _user, 'Caída del enlace 47 minutos al cierre; penalidad por liquidación tardía.', 45000, current_date - 12);
    r := public.seed_risk(_org, a1, p1, rc[1], _user, 'Cuadre de efectivo en cajas', 'Faltantes de efectivo por manipulación del cajero',
      'Arqueos sorpresa poco frecuentes', 'Pérdida de efectivo y sanciones internas',
      2, array[1,0,1,0], 'enviado', '[{"k":"C-004","n":"Arqueo sorpresa mensual por el gerente","d":[2,1,2,1,2,3],"e":[1,1,0],"p":1,"i":0},{"k":"C-005","n":"Doble firma en bóveda","d":[2,2,3,1,4,3],"e":[1,1,1],"p":3,"i":0}]');
    r := public.seed_risk(_org, a2, p3, rc[2], _user, 'Análisis de solicitudes de crédito PyME', 'Aprobación de créditos con estados financieros falsos',
      'Revisión manual por analistas junior sin validación con autoridad fiscal', 'Cartera vencida y pérdida de capital',
      4, array[4,3,3,0], 'enviado', '[{"k":"C-006","n":"Revisión por muestreo del 10% de expedientes","d":[2,1,2,1,2,2],"e":[0,1,0],"p":1,"i":0}]');
    r := public.seed_risk(_org, a2, p4, rc[4], _user, 'Gestión de cobranza telefónica', 'Prácticas de cobranza abusivas por despachos externos',
      'Supervisión débil de terceros', 'Quejas ante el regulador y multas',
      2, array[1,3,3,0], 'borrador', '[]');
    r := public.seed_risk(_org, a3, p6, rc[6], _user, 'Respaldo de la base de clientes', 'Respaldos corruptos que no permiten restaurar',
      'No se prueban las restauraciones', 'Pérdida permanente de datos',
      2, array[5,4,3,5], 'borrador', '[{"k":"C-007","n":"Respaldo diario automático","d":[2,1,3,3,4,2],"e":[1,0,0],"p":0,"i":1},{"k":"C-002","n":"Respaldos inmutables fuera de línea, probados cada trimestre","d":[2,2,1,2,1,3],"e":[1,1,1],"p":0,"i":3}]');
    r := public.seed_risk(_org, a4, p7, rc[4], _user, 'Alta de clientes en sucursal y en línea', 'Alta de clientes en listas restrictivas (OFAC/PEP) sin debida diligencia',
      'Consulta manual de listas, sin bloqueo automático', 'Sanciones regulatorias severas y riesgo de corresponsalía',
      4, array[5,5,5,2], 'validado', '[{"k":"C-008","n":"Filtro automático contra listas en el alta","d":[2,3,3,3,4,4],"e":[1,1,1],"p":3,"i":0},{"k":"C-009","n":"Debida diligencia ampliada para PEP","d":[2,2,3,1,2,3],"e":[1,1,1],"p":2,"i":1}]');
    insert into public.risk_changes (risk_id, changed_by, reason, summary) values (r, _user, 'Se ajustó el impacto legal a catastrófico por nueva circular del regulador.', 'Impacto Legal: 4 → 5');
    r := public.seed_risk(_org, a4, p8, rc[2], _user, 'Monitoreo de operaciones inusuales', 'Fraude con tarjetas clonadas no detectado a tiempo',
      'Reglas de monitoreo desactualizadas', 'Contracargos y pérdida para el banco',
      4, array[3,2,3,2], 'enviado', '[{"k":"C-010","n":"Reglas de alerta en tiempo real","d":[2,2,2,3,4,3],"e":[1,1,1],"p":2,"i":1}]');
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
      4, array[4,5,5,3], 'enviado', '[{"k":"C-001","n":"Pruebas automáticas de seguridad en cada despliegue","d":[2,2,3,3,3,3],"e":[1,1,0],"p":2,"i":0}]');
    r := public.seed_risk(_org, a2, p4, rc[6], _user, 'Operación en un solo proveedor de nube', 'Caída regional del proveedor de nube',
      'Sin arquitectura multirregión', 'Servicio detenido para todos los clientes',
      2, array[4,2,4,5], 'validado', '[{"k":"C-002","n":"Réplica en segunda región con conmutación probada","d":[2,3,3,3,4,4],"e":[1,1,1],"p":1,"i":3}]');
    r := public.seed_risk(_org, a1, p2, rc[7], _user, 'Dependencia del banco patrocinador (BaaS)', 'El banco patrocinador suspende la relación',
      'Hallazgos de cumplimiento no atendidos', 'Imposibilidad de operar cuentas',
      2, array[5,5,4,0], 'borrador', '[]');
    r := public.seed_risk(_org, a1, p1, rc[2], _user, 'Pagos con tarjeta en comercios en línea', 'Ola de contracargos por fraude de prueba de tarjetas',
      'Límites de velocidad laxos', 'Pérdidas por contracargos y penalidades de la red',
      4, array[3,2,2,0], 'enviado', '[{"k":"C-003","n":"Límite de intentos por dispositivo","d":[2,1,3,3,4,2],"e":[1,1,1],"p":2,"i":0},{"k":"C-004","n":"Monitoreo de fraude en tiempo real","d":[2,2,2,3,4,3],"e":[1,1,1],"p":2,"i":1}]');
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[2], _user, 'Ataque de prueba de tarjetas: 1,200 transacciones en 2 horas.', 9200, current_date - 6);
    r := public.seed_risk(_org, a3, p5, rc[2], _user, 'Verificación de identidad en la app', 'Cuentas abiertas con identidades sintéticas',
      'Verificación biométrica sin prueba de vida', 'Cuentas mula para lavado de dinero',
      3, array[1,2,1,0], 'borrador', '[{"k":"C-005","n":"Validación de documento con proveedor externo","d":[2,2,3,2,4,3],"e":[1,1,0],"p":2,"i":0},{"k":"C-004","n":"Monitoreo de fraude en tiempo real","d":[2,2,2,3,4,3],"e":[1,1,1],"p":2,"i":1}]');
    insert into public.events (organization_id, area_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, a1, rc[4], _user, 'Soporte envió por error el estado de cuenta de un cliente al correo de otra persona.', 0, current_date - 1);
    perform public.seed_plan(_org, _user, 'Fuga de datos por API con autorización deficiente', 'Agregar pruebas de autorización por recurso a las pruebas automáticas de cada despliegue.', 'Pruebas automáticas de seguridad en cada despliegue', current_date + 30, 'en_curso', 'Se inició con las APIs de socios.');
    perform public.seed_plan(_org, _user, 'El banco patrocinador suspende la relación', 'Cerrar los hallazgos de cumplimiento abiertos y acordar un calendario de revisión con el banco patrocinador.', null, current_date - 7, 'pendiente', null);
  end if;
end $function$;


-- ============ Existing data
select public.seed_method(o.id) from public.organizations o;

-- Impact ratings move from the old impact categories to the dimensions of the default scale set, in the same order.
update public.risks r set impacts = coalesce((
  select jsonb_object_agg(m.dim, (r.impacts ->> m.id::text)::integer)
  from (select i.id, (array['eco', 'legal', 'rep', 'tec'])[row_number() over (order by i.sort_order, i.id)] as dim
        from public.impact_categories i where i.organization_id = r.organization_id) m
  where m.dim is not null and jsonb_typeof(r.impacts -> m.id::text) = 'number'), '{}'::jsonb);

insert into public.risk_changes (risk_id, changed_by, changed_by_name, reason, summary, details)
  select r.id, r.created_by, 'Sistema', 'Control migrado al método del banco', 'Controles', '[{"field":"control_migrated"}]'::jsonb
  from public.risks r where exists (select 1 from public.risk_controls k where k.risk_id = r.id);

-- ============ Who may call what
revoke execute on function public.default_scale_config(), public.scale_config_error(jsonb), public.seed_method(uuid), public.risk_scale(uuid, uuid),
  public.control_label(text, integer), public.check_unit_company() from public, anon, authenticated;
revoke execute on function public.create_company(text, uuid), public.save_scale_set(uuid, jsonb, text), public.save_control(uuid, jsonb, text), public.control_usage() from public, anon;
grant execute on function public.create_company(text, uuid), public.save_scale_set(uuid, jsonb, text), public.save_control(uuid, jsonb, text), public.control_usage() to authenticated, service_role;
