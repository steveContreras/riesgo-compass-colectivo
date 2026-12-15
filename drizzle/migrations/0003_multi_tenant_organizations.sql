create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  template text not null default 'blank',
  created_by uuid,
  created_at timestamptz not null default now()
);
create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null default 'owner',
  area_id uuid references public.areas(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members(user_id, organization_id);
create index organization_members_area_idx on public.organization_members(area_id);
grant select, update on public.organizations to authenticated;
grant select, insert, update, delete on public.organization_members to authenticated;
grant all on public.organizations, public.organization_members to service_role;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

alter table public.profiles add column current_org_id uuid references public.organizations(id) on delete set null;
create index profiles_current_org_idx on public.profiles(current_org_id);

-- helpers
create or replace function public.current_org_id() returns uuid language sql stable security definer set search_path = public as $$
  select m.organization_id from public.profiles p join public.organization_members m on m.organization_id = p.current_org_id and m.user_id = p.id where p.id = auth.uid()
$$;
create or replace function public.is_org_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p join public.organization_members m on m.organization_id = p.current_org_id and m.user_id = p.id where p.id = auth.uid() and m.role = 'admin')
$$;
create or replace function public.user_area_id() returns uuid language sql stable security definer set search_path = public as $$
  select m.area_id from public.profiles p join public.organization_members m on m.organization_id = p.current_org_id and m.user_id = p.id where p.id = auth.uid()
$$;
create or replace function public.user_org_ids() returns setof uuid language sql stable security definer set search_path = public as $$
  select organization_id from public.organization_members where user_id = auth.uid()
$$;
revoke execute on function public.current_org_id() from public, anon;
revoke execute on function public.is_org_admin() from public, anon;
revoke execute on function public.user_org_ids() from public, anon;
grant execute on function public.current_org_id(), public.is_org_admin(), public.user_org_ids() to authenticated, service_role;

-- tenant columns
alter table public.areas add column organization_id uuid default public.current_org_id() references public.organizations(id) on delete cascade;
alter table public.processes add column organization_id uuid default public.current_org_id() references public.organizations(id) on delete cascade;
alter table public.impact_categories add column organization_id uuid default public.current_org_id() references public.organizations(id) on delete cascade;
alter table public.risk_categories add column organization_id uuid default public.current_org_id() references public.organizations(id) on delete cascade;
alter table public.risks add column organization_id uuid default public.current_org_id() references public.organizations(id) on delete cascade;
create index areas_org_idx on public.areas(organization_id);
create index processes_org_idx on public.processes(organization_id);
create index impact_categories_org_idx on public.impact_categories(organization_id, sort_order);
create index risk_categories_org_idx on public.risk_categories(organization_id, sort_order);
create index risks_org_idx on public.risks(organization_id, created_at desc);

-- backfill existing data into the first organization
insert into public.organizations (id, name, template) values ('00000000-0000-0000-0000-00000000b001', 'Banco Principal', 'blank');
update public.areas set organization_id = '00000000-0000-0000-0000-00000000b001' where organization_id is null;
update public.processes set organization_id = '00000000-0000-0000-0000-00000000b001' where organization_id is null;
update public.impact_categories set organization_id = '00000000-0000-0000-0000-00000000b001' where organization_id is null;
update public.risk_categories set organization_id = '00000000-0000-0000-0000-00000000b001' where organization_id is null;
update public.risks set organization_id = '00000000-0000-0000-0000-00000000b001' where organization_id is null;
insert into public.organization_members (organization_id, user_id, role, area_id)
  select '00000000-0000-0000-0000-00000000b001', p.id,
    case when exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin') then 'admin'::public.app_role else 'owner'::public.app_role end,
    p.area_id
  from public.profiles p;
update public.profiles set current_org_id = '00000000-0000-0000-0000-00000000b001' where current_org_id is null;
alter table public.areas alter column organization_id set not null;
alter table public.processes alter column organization_id set not null;
alter table public.impact_categories alter column organization_id set not null;
alter table public.risk_categories alter column organization_id set not null;
alter table public.risks alter column organization_id set not null;
comment on column public.profiles.area_id is 'DEPRECATED: replaced by organization_members.area_id';
comment on table public.user_roles is 'DEPRECATED: roles are per organization in organization_members.role';

-- policies: organizations & members
create policy "read my orgs" on public.organizations for select to authenticated using (id in (select public.user_org_ids()));
create policy "admin update org" on public.organizations for update to authenticated using (id = (select public.current_org_id()) and (select public.is_org_admin()));
create policy "read members" on public.organization_members for select to authenticated using (user_id = (select auth.uid()) or (organization_id = (select public.current_org_id()) and (select public.is_org_admin())));
create policy "admin insert members" on public.organization_members for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()) and (area_id is null or area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id()))));
create policy "admin update members" on public.organization_members for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()) and user_id <> (select auth.uid())) with check (organization_id = (select public.current_org_id()) and (area_id is null or area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id()))));
create policy "admin delete members" on public.organization_members for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()) and user_id <> (select auth.uid()));

-- profiles
drop policy "read own or admin profiles" on public.profiles;
drop policy "admin update profiles" on public.profiles;
create policy "read own or org profiles" on public.profiles for select to authenticated using (id = (select auth.uid()) or ((select public.is_org_admin()) and id in (select m.user_id from public.organization_members m where m.organization_id = (select public.current_org_id()))));
create policy "update own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- reference tables
drop policy "read areas" on public.areas; drop policy "admin insert areas" on public.areas; drop policy "admin update areas" on public.areas; drop policy "admin delete areas" on public.areas;
create policy "read areas" on public.areas for select to authenticated using (organization_id = (select public.current_org_id()) and ((select public.is_org_admin()) or id = (select public.user_area_id())));
create policy "admin insert areas" on public.areas for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));
create policy "admin update areas" on public.areas for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin())) with check (organization_id = (select public.current_org_id()));
create policy "admin delete areas" on public.areas for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));

drop policy "read processes" on public.processes; drop policy "admin insert processes" on public.processes; drop policy "admin update processes" on public.processes; drop policy "admin delete processes" on public.processes;
create policy "read processes" on public.processes for select to authenticated using (organization_id = (select public.current_org_id()) and ((select public.is_org_admin()) or area_id = (select public.user_area_id())));
create policy "admin insert processes" on public.processes for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()) and area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id())));
create policy "admin update processes" on public.processes for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin())) with check (organization_id = (select public.current_org_id()));
create policy "admin delete processes" on public.processes for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));

drop policy "read impact cats" on public.impact_categories; drop policy "admin insert impact cats" on public.impact_categories; drop policy "admin update impact cats" on public.impact_categories; drop policy "admin delete impact cats" on public.impact_categories;
create policy "read impact cats" on public.impact_categories for select to authenticated using (organization_id = (select public.current_org_id()));
create policy "admin insert impact cats" on public.impact_categories for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));
create policy "admin update impact cats" on public.impact_categories for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin())) with check (organization_id = (select public.current_org_id()));
create policy "admin delete impact cats" on public.impact_categories for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));

drop policy "read risk cats" on public.risk_categories; drop policy "admin insert risk cats" on public.risk_categories; drop policy "admin update risk cats" on public.risk_categories; drop policy "admin delete risk cats" on public.risk_categories;
create policy "read risk cats" on public.risk_categories for select to authenticated using (organization_id = (select public.current_org_id()));
create policy "admin insert risk cats" on public.risk_categories for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));
create policy "admin update risk cats" on public.risk_categories for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin())) with check (organization_id = (select public.current_org_id()));
create policy "admin delete risk cats" on public.risk_categories for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.is_org_admin()));

-- risks
drop policy "read risks" on public.risks; drop policy "insert risks" on public.risks; drop policy "update risks" on public.risks; drop policy "delete risks" on public.risks;
create policy "read risks" on public.risks for select to authenticated using (organization_id = (select public.current_org_id()) and ((select public.is_org_admin()) or area_id = (select public.user_area_id())));
create policy "insert risks" on public.risks for insert to authenticated with check (organization_id = (select public.current_org_id())
  and area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id()))
  and ((select public.is_org_admin()) or (area_id = (select public.user_area_id()) and created_by = (select auth.uid()) and status = 'borrador')));
create policy "update risks" on public.risks for update to authenticated
  using (organization_id = (select public.current_org_id()) and ((select public.is_org_admin()) or (area_id = (select public.user_area_id()) and status = 'borrador')))
  with check (organization_id = (select public.current_org_id()) and area_id in (select a.id from public.areas a where a.organization_id = (select public.current_org_id()))
    and ((select public.is_org_admin()) or (area_id = (select public.user_area_id()) and status in ('borrador','enviado'))));
create policy "delete risks" on public.risks for delete to authenticated using (organization_id = (select public.current_org_id()) and ((select public.is_org_admin()) or (area_id = (select public.user_area_id()) and status = 'borrador')));

-- controls / changes (risk visibility already tenant-scoped)
drop policy "insert controls" on public.controls; drop policy "update controls" on public.controls; drop policy "delete controls" on public.controls;
create policy "insert controls" on public.controls for insert to authenticated with check (risk_id in (select r.id from public.risks r where (select public.is_org_admin()) or r.status = 'borrador'));
create policy "update controls" on public.controls for update to authenticated using (risk_id in (select r.id from public.risks r where (select public.is_org_admin()) or r.status = 'borrador'));
create policy "delete controls" on public.controls for delete to authenticated using (risk_id in (select r.id from public.risks r where (select public.is_org_admin()) or r.status = 'borrador'));
drop policy "admin insert changes" on public.risk_changes;
create policy "admin insert changes" on public.risk_changes for insert to authenticated with check ((select public.is_org_admin()) and changed_by = (select auth.uid()) and risk_id in (select r.id from public.risks r));

-- events alert the admins of the risk's organization
create or replace function public.on_event_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.risks set needs_review = true where id = new.risk_id;
  insert into public.notifications (user_id, risk_id, kind, message)
    select m.user_id, new.risk_id, 'event', new.description
    from public.organization_members m join public.risks r on r.organization_id = m.organization_id
    where r.id = new.risk_id and m.role = 'admin';
  return new;
end $$;

-- sample data
create or replace function public.seed_reference(_org uuid) returns void language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.seed_risk(_org uuid, _area uuid, _proc uuid, _cat uuid, _user uuid, _act text, _risk text, _cause text, _cons text,
  _prob int, _imp int[], _status public.risk_status, _controls jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare ic uuid[]; imps jsonb := '{}'::jsonb; rid uuid; c jsonb; i int;
begin
  select array_agg(id order by sort_order) into ic from public.impact_categories where organization_id = _org;
  for i in 1..least(coalesce(array_length(ic,1),0), array_length(_imp,1)) loop imps := imps || jsonb_build_object(ic[i]::text, _imp[i]); end loop;
  insert into public.risks (organization_id, area_id, process_id, category_id, created_by, activity, risk, cause, consequence, probability, impacts, status)
    values (_org, _area, _proc, _cat, _user, _act, _risk, _cause, _cons, _prob, imps, _status) returning id into rid;
  for c in select * from jsonb_array_elements(_controls) loop
    insert into public.controls (risk_id, description, design, effectiveness, annual_cost)
      values (rid, c->>'d', (c->>'g')::int, (c->>'e')::int, nullif(c->>'c','')::numeric);
  end loop;
  return rid;
end $$;

create or replace function public.seed_demo(_org uuid, _template text, _user uuid) returns void language plpgsql security definer set search_path = public as $$
declare rc uuid[]; a1 uuid; a2 uuid; a3 uuid; a4 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; p7 uuid; p8 uuid; r uuid;
begin
  select array_agg(id order by sort_order) into rc from public.risk_categories where organization_id = _org;
  if _template = 'retail' then
    insert into public.areas (organization_id, name) values (_org, 'Operaciones y Sucursales') returning id into a1;
    insert into public.areas (organization_id, name) values (_org, 'Crédito') returning id into a2;
    insert into public.areas (organization_id, name) values (_org, 'Tecnología y Ciberseguridad') returning id into a3;
    insert into public.areas (organization_id, name) values (_org, 'Cumplimiento (PLD/FT)') returning id into a4;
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
    insert into public.events (risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (r, rc[6], _user, 'Caída del enlace 47 minutos al cierre; penalidad por liquidación tardía.', 45000, current_date - 12);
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
    insert into public.events (risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (r, rc[2], _user, 'Fraude con 23 tarjetas clonadas en cajeros de la zona norte.', 18750, current_date - 4);
  elsif _template = 'fintech' then
    insert into public.areas (organization_id, name) values (_org, 'Producto y Pagos') returning id into a1;
    insert into public.areas (organization_id, name) values (_org, 'Plataforma e Infraestructura') returning id into a2;
    insert into public.areas (organization_id, name) values (_org, 'Fraude y Cumplimiento') returning id into a3;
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
    insert into public.events (risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (r, rc[2], _user, 'Ataque de prueba de tarjetas: 1,200 transacciones en 2 horas.', 9200, current_date - 6);
    r := public.seed_risk(_org, a3, p5, rc[2], _user, 'Verificación de identidad en la app', 'Cuentas abiertas con identidades sintéticas',
      'Verificación biométrica sin prueba de vida', 'Cuentas mula para lavado de dinero',
      3, array[3,5,4,2,2], 'borrador', '[{"d":"Validación de documento con proveedor externo","g":2,"e":2,"c":"25000"}]');
  end if;
end $$;

create or replace function public.create_organization(_name text, _template text default 'blank') returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); oid uuid; tpl text := case when _template in ('retail','fintech') then _template else 'blank' end;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if char_length(trim(coalesce(_name,''))) = 0 then raise exception 'name required'; end if;
  insert into public.organizations (name, template, created_by) values (left(trim(_name),120), tpl, uid) returning id into oid;
  insert into public.organization_members (organization_id, user_id, role) values (oid, uid, 'admin');
  update public.profiles set current_org_id = oid where id = uid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, uid);
  return oid;
end $$;

create or replace function public.reset_demo_data() returns void language plpgsql security definer set search_path = public as $$
declare oid uuid := public.current_org_id(); tpl text;
begin
  if oid is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  select template into tpl from public.organizations where id = oid;
  if tpl not in ('retail','fintech') then raise exception 'not a sample organization'; end if;
  delete from public.notifications where risk_id in (select id from public.risks where organization_id = oid);
  delete from public.risks where organization_id = oid;
  update public.organization_members set area_id = null where organization_id = oid;
  delete from public.processes where organization_id = oid;
  delete from public.areas where organization_id = oid;
  delete from public.impact_categories where organization_id = oid;
  delete from public.risk_categories where organization_id = oid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, auth.uid());
end $$;

create or replace function public.add_member_by_email(_email text, _role public.app_role, _area uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare oid uuid := public.current_org_id(); pid uuid;
begin
  if oid is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  if _area is not null and not exists (select 1 from public.areas where id = _area and organization_id = oid) then raise exception 'invalid area'; end if;
  select id into pid from public.profiles where lower(email) = lower(trim(_email));
  if pid is null then return false; end if;
  insert into public.organization_members (organization_id, user_id, role, area_id) values (oid, pid, _role, _area)
    on conflict (organization_id, user_id) do update set role = excluded.role, area_id = excluded.area_id;
  update public.profiles set current_org_id = oid where id = pid and current_org_id is null;
  return true;
end $$;

revoke execute on function public.seed_reference(uuid), public.seed_risk(uuid,uuid,uuid,uuid,uuid,text,text,text,text,int,int[],public.risk_status,jsonb), public.seed_demo(uuid,text,uuid) from public, anon, authenticated;
revoke execute on function public.create_organization(text,text), public.reset_demo_data(), public.add_member_by_email(text,public.app_role,uuid) from public, anon;
grant execute on function public.create_organization(text,text), public.reset_demo_data(), public.add_member_by_email(text,public.app_role,uuid) to authenticated;