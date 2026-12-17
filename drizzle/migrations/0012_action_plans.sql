-- Action plans for risks, with an append-only update log. All writes go through security-definer RPCs.
create table public.action_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  risk_id uuid not null references public.risks(id) on delete restrict,
  description text not null,
  control_id uuid references public.controls(id) on delete set null,
  control_text text,
  responsible_id uuid not null,
  responsible_name text,
  due_date date not null,
  status text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'completado', 'cancelado')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index action_plans_risk_idx on public.action_plans (risk_id);
create index action_plans_org_due_idx on public.action_plans (organization_id, due_date);
create index action_plans_responsible_idx on public.action_plans (responsible_id);
create index action_plans_control_idx on public.action_plans (control_id);

create table public.action_plan_updates (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.action_plans(id) on delete restrict,
  changed_by uuid not null,
  changed_by_name text,
  status text not null check (status in ('pendiente', 'en_curso', 'completado', 'cancelado')),
  due_date date not null,
  note text,
  created_at timestamptz not null default now()
);
create index action_plan_updates_plan_idx on public.action_plan_updates (plan_id, created_at);

-- Read only: nobody inserts, updates or deletes either table directly (also on a plain Supabase with broad default grants).
revoke all on public.action_plans, public.action_plan_updates from public, anon, authenticated;
grant select on public.action_plans, public.action_plan_updates to authenticated;
grant all on public.action_plans, public.action_plan_updates to service_role;
alter table public.action_plans enable row level security;
alter table public.action_plan_updates enable row level security;

create policy "read action plans" on public.action_plans for select to authenticated using (
  organization_id = (select public.current_org_id())
  and ((select public.is_org_admin()) or responsible_id = (select auth.uid()) or risk_id in (select id from public.risks))
);
create policy "read action plan updates" on public.action_plan_updates for select to authenticated using (
  plan_id in (select id from public.action_plans)
);

create or replace function public.create_action_plan(p_risk uuid, p_description text, p_control uuid default null, p_responsible uuid default null, p_due date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r public.risks; m public.organization_members; resp uuid; pid uuid; ctl text; actor text; resp_name text;
  descr text := left(nullif(trim(coalesce(p_description, '')), ''), 2000);
  note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into r from public.risks where id = p_risk;
  if not found then raise exception 'not allowed'; end if;
  select * into m from public.organization_members where organization_id = r.organization_id and user_id = uid;
  if not found then raise exception 'not allowed'; end if;
  if m.role = 'admin' then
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
          select x.user_id from public.organization_members x where x.organization_id = r.organization_id and x.role = 'admin') u
    where u.user_id <> uid;
  return pid;
end $$;
revoke execute on function public.create_action_plan(uuid, text, uuid, uuid, date, text) from public, anon;
grant execute on function public.create_action_plan(uuid, text, uuid, uuid, date, text) to authenticated, service_role;

create or replace function public.update_action_plan(p_plan uuid, p_status text, p_note text, p_due date default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.action_plans; is_admin boolean; actor text; new_status text; new_due date;
  note text := left(nullif(trim(coalesce(p_note, '')), ''), 2000);
begin
  if uid is null then raise exception 'not allowed'; end if;
  select * into p from public.action_plans where id = p_plan for update;
  if not found then raise exception 'not allowed'; end if;
  select (x.role = 'admin') into is_admin from public.organization_members x where x.organization_id = p.organization_id and x.user_id = uid;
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
            where x.organization_id = p.organization_id and x.role = 'admin'
              and new_status in ('completado', 'cancelado') and new_status <> p.status) u
    where u.user_id <> uid;
end $$;
revoke execute on function public.update_action_plan(uuid, text, text, date) from public, anon;
grant execute on function public.update_action_plan(uuid, text, text, date) to authenticated, service_role;

-- Sample data: one plan (and its log) on a sample risk found by its text.
create or replace function public.seed_plan(_org uuid, _user uuid, _risk text, _desc text, _control text, _due date, _status text, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare rid uuid; cid uuid; nm text; pid uuid;
begin
  select id into rid from public.risks where organization_id = _org and risk = _risk limit 1;
  if rid is null or _user is null then return; end if;
  if _control is not null then select id into cid from public.controls where risk_id = rid and description = _control limit 1; end if;
  select coalesce(nullif(trim(full_name), ''), email) into nm from public.profiles where id = _user;
  insert into public.action_plans (organization_id, risk_id, description, control_id, control_text, responsible_id, responsible_name, due_date, status, created_by, created_at)
    values (_org, rid, _desc, cid, case when cid is not null then _control end, _user, nm, _due, _status, _user, now() - interval '20 days') returning id into pid;
  insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, created_at)
    values (pid, _user, nm, 'pendiente', _due, now() - interval '20 days');
  if _status <> 'pendiente' then
    insert into public.action_plan_updates (plan_id, changed_by, changed_by_name, status, due_date, note, created_at)
      values (pid, _user, nm, _status, _due, _note, now() - interval '8 days');
  end if;
end $$;
revoke execute on function public.seed_plan(uuid, uuid, text, text, text, date, text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.seed_demo(_org uuid, _template text, _user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    insert into public.events (organization_id, risk_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, r, rc[2], _user, 'Ataque de prueba de tarjetas: 1,200 transacciones en 2 horas.', 9200, current_date - 6);
    r := public.seed_risk(_org, a3, p5, rc[2], _user, 'Verificación de identidad en la app', 'Cuentas abiertas con identidades sintéticas',
      'Verificación biométrica sin prueba de vida', 'Cuentas mula para lavado de dinero',
      3, array[3,5,4,2,2], 'borrador', '[{"d":"Validación de documento con proveedor externo","g":2,"e":2,"c":"25000"}]');
    insert into public.events (organization_id, area_id, category_id, reported_by, description, loss_amount, occurred_on) values (_org, a1, rc[4], _user, 'Soporte envió por error el estado de cuenta de un cliente al correo de otra persona.', 0, current_date - 1);
    perform public.seed_plan(_org, _user, 'Fuga de datos por API con autorización deficiente', 'Agregar pruebas de autorización por recurso a las pruebas automáticas de cada despliegue.', 'Pruebas automáticas de seguridad en cada despliegue', current_date + 30, 'en_curso', 'Se inició con las APIs de socios.');
    perform public.seed_plan(_org, _user, 'El banco patrocinador suspende la relación', 'Cerrar los hallazgos de cumplimiento abiertos y acordar un calendario de revisión con el banco patrocinador.', null, current_date - 7, 'pendiente', null);
  end if;
end $function$;

create or replace function public.reset_demo_data()
returns void language plpgsql security definer set search_path = public as $$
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
  delete from public.processes where organization_id = oid;
  delete from public.areas where organization_id = oid;
  delete from public.impact_categories where organization_id = oid;
  delete from public.risk_categories where organization_id = oid;
  perform public.seed_reference(oid);
  perform public.seed_demo(oid, tpl, auth.uid());
end $$;
