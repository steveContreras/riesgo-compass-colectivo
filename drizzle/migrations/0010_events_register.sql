-- Events register: an event can be reported without a risk; Risk reviews it later (review_event).
alter table public.events alter column risk_id drop not null;
alter table public.events
  add column organization_id uuid references public.organizations(id) on delete cascade,
  add column area_id uuid references public.areas(id) on delete set null,
  add column reviewed_at timestamptz,
  add column reviewed_by uuid,
  add column review_note text,
  add column review_outcome text constraint events_review_outcome_check check (review_outcome in ('kept', 'linked', 'reassessed', 'new_risk'));

update public.events e set organization_id = r.organization_id, area_id = r.area_id from public.risks r where r.id = e.risk_id;
-- Events whose risk was already triaged before this register existed count as reviewed.
update public.events e set reviewed_at = now(), review_outcome = 'reassessed', review_note = 'Revisado antes de existir el registro de eventos.'
  from public.risks r where r.id = e.risk_id and not r.needs_review;

alter table public.events alter column organization_id set default public.current_org_id();
alter table public.events alter column organization_id set not null;
create index events_org_created_idx on public.events (organization_id, created_at desc);
create index if not exists events_risk_id_idx on public.events (risk_id);
create index events_area_id_idx on public.events (area_id);

alter table public.notifications add column event_id uuid references public.events(id) on delete cascade;
create index notifications_event_id_idx on public.notifications (event_id);

-- Access: admins read their org's events; owners read what they reported plus events on risks they can see.
drop policy if exists "read events" on public.events;
drop policy if exists "insert events" on public.events;
create policy "read events" on public.events for select to authenticated using (
  organization_id = (select public.current_org_id())
  and ((select public.is_org_admin()) or reported_by = (select auth.uid()) or risk_id in (select id from public.risks))
);
create policy "insert events" on public.events for insert to authenticated with check (
  reported_by = (select auth.uid())
  and organization_id = (select public.current_org_id())
  and (risk_id is null or risk_id in (select id from public.risks))
);
revoke update, delete, truncate on public.events from anon, authenticated;

-- A new event never arrives reviewed; a linked event takes its organization (and area, if none given) from the risk.
create or replace function public.prepare_event() returns trigger language plpgsql security definer set search_path = public as $$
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
  return new;
end $$;
revoke execute on function public.prepare_event() from public, anon, authenticated;
create trigger events_before_insert before insert on public.events for each row execute function public.prepare_event();

create or replace function public.on_event_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.risk_id is not null then
    update public.risks set needs_review = true where id = new.risk_id;
  end if;
  insert into public.notifications (user_id, risk_id, event_id, kind, message)
    select m.user_id, new.risk_id, new.id, 'event', new.description
    from public.organization_members m where m.organization_id = new.organization_id and m.role = 'admin';
  return new;
end $$;

-- Closing a risk's alert (needs_review true -> false) marks its pending events reviewed with the same note.
-- Must run before risks_log_change, which clears change_reason (BEFORE triggers fire in name order).
create or replace function public.close_risk_events() returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); note text := nullif(trim(coalesce(new.change_reason, '')), ''); outcome text;
begin
  if old.needs_review and not new.needs_review then
    if uid is not null and not public.is_org_admin() then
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
revoke execute on function public.close_risk_events() from public, anon, authenticated;
create trigger risks_close_events before update on public.risks for each row execute function public.close_risk_events();

-- The only way an event changes after it is reported.
create or replace function public.review_event(p_event uuid, p_outcome text, p_note text, p_risk uuid default null)
returns void language plpgsql security definer set search_path = public as $$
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
end $$;
revoke execute on function public.review_event(uuid, text, text, uuid) from public, anon;
grant execute on function public.review_event(uuid, text, text, uuid) to authenticated, service_role;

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
  end if;
end $function$;
