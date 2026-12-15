
create type public.app_role as enum ('admin','owner');
create type public.risk_status as enum ('borrador','enviado','validado');

create table public.areas (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
create table public.processes (id uuid primary key default gen_random_uuid(), area_id uuid not null references public.areas(id) on delete cascade, name text not null, created_at timestamptz not null default now());
create index processes_area_id_idx on public.processes(area_id);
create table public.impact_categories (id uuid primary key default gen_random_uuid(), name jsonb not null, weight numeric not null default 1 check (weight >= 0), sort_order int not null default 0);
create table public.risk_categories (id uuid primary key default gen_random_uuid(), name jsonb not null, sort_order int not null default 0);

create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text, email text, area_id uuid references public.areas(id) on delete set null, created_at timestamptz not null default now());
create index profiles_area_id_idx on public.profiles(area_id);
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade not null, role public.app_role not null, unique (user_id, role));

create table public.risks (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.areas(id) on delete cascade,
  process_id uuid references public.processes(id) on delete set null,
  category_id uuid references public.risk_categories(id) on delete set null,
  created_by uuid not null,
  activity text not null default '',
  risk text not null default '',
  cause text not null default '',
  consequence text not null default '',
  probability int not null default 1 check (probability between 1 and 5),
  impacts jsonb not null default '{}'::jsonb,
  status public.risk_status not null default 'borrador',
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index risks_area_id_idx on public.risks(area_id);
create index risks_process_id_idx on public.risks(process_id);
create index risks_category_id_idx on public.risks(category_id);

create table public.controls (id uuid primary key default gen_random_uuid(), risk_id uuid not null references public.risks(id) on delete cascade, description text not null, design int not null default 1 check (design between 1 and 3), effectiveness int not null default 1 check (effectiveness between 1 and 3), annual_cost numeric, created_at timestamptz not null default now());
create index controls_risk_id_idx on public.controls(risk_id);

create table public.risk_changes (id uuid primary key default gen_random_uuid(), risk_id uuid not null references public.risks(id) on delete cascade, changed_by uuid not null, reason text not null, summary text not null default '', created_at timestamptz not null default now());
create index risk_changes_risk_id_idx on public.risk_changes(risk_id, created_at desc);

create table public.events (id uuid primary key default gen_random_uuid(), risk_id uuid not null references public.risks(id) on delete cascade, category_id uuid references public.risk_categories(id) on delete set null, reported_by uuid not null, description text not null, loss_amount numeric not null default 0, occurred_on date not null default current_date, created_at timestamptz not null default now());
create index events_risk_id_idx on public.events(risk_id, created_at desc);
create index events_category_id_idx on public.events(category_id);

create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, risk_id uuid references public.risks(id) on delete cascade, kind text not null, message text not null, read boolean not null default false, created_at timestamptz not null default now());
create index notifications_user_idx on public.notifications(user_id, created_at desc);
create index notifications_risk_id_idx on public.notifications(risk_id);

grant select on public.areas, public.processes, public.impact_categories, public.risk_categories to authenticated;
grant insert, update, delete on public.areas, public.processes, public.impact_categories, public.risk_categories to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.user_roles to authenticated;
grant insert, update, delete on public.user_roles to authenticated;
grant select, insert, update, delete on public.risks, public.controls to authenticated;
grant select, insert on public.risk_changes, public.events to authenticated;
grant select, update on public.notifications to authenticated;
grant all on public.areas, public.processes, public.impact_categories, public.risk_categories, public.profiles, public.user_roles, public.risks, public.controls, public.risk_changes, public.events, public.notifications to service_role;

alter table public.areas enable row level security;
alter table public.processes enable row level security;
alter table public.impact_categories enable row level security;
alter table public.risk_categories enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.risks enable row level security;
alter table public.controls enable row level security;
alter table public.risk_changes enable row level security;
alter table public.events enable row level security;
alter table public.notifications enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
create or replace function public.user_area_id() returns uuid language sql stable security definer set search_path = public as $$
  select area_id from public.profiles where id = auth.uid()
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
revoke execute on function public.user_area_id() from public, anon;
grant execute on function public.user_area_id() to authenticated, service_role;

-- reference tables
create policy "read areas" on public.areas for select to authenticated using (true);
create policy "admin insert areas" on public.areas for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')));
create policy "admin update areas" on public.areas for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "admin delete areas" on public.areas for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "read processes" on public.processes for select to authenticated using (true);
create policy "admin insert processes" on public.processes for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')));
create policy "admin update processes" on public.processes for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "admin delete processes" on public.processes for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "read impact cats" on public.impact_categories for select to authenticated using (true);
create policy "admin insert impact cats" on public.impact_categories for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')));
create policy "admin update impact cats" on public.impact_categories for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "admin delete impact cats" on public.impact_categories for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "read risk cats" on public.risk_categories for select to authenticated using (true);
create policy "admin insert risk cats" on public.risk_categories for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')));
create policy "admin update risk cats" on public.risk_categories for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "admin delete risk cats" on public.risk_categories for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')));

-- profiles & roles
create policy "read own or admin profiles" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.has_role((select auth.uid()),'admin')));
create policy "admin update profiles" on public.profiles for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "read own or admin roles" on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()),'admin')));
create policy "admin insert roles" on public.user_roles for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')));
create policy "admin update roles" on public.user_roles for update to authenticated using ((select public.has_role((select auth.uid()),'admin')));
create policy "admin delete roles" on public.user_roles for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')));

-- risks
create policy "read risks" on public.risks for select to authenticated using ((select public.has_role((select auth.uid()),'admin')) or area_id = (select public.user_area_id()));
create policy "insert risks" on public.risks for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')) or (area_id = (select public.user_area_id()) and created_by = (select auth.uid()) and status = 'borrador'));
create policy "update risks" on public.risks for update to authenticated
  using ((select public.has_role((select auth.uid()),'admin')) or (area_id = (select public.user_area_id()) and status = 'borrador'))
  with check ((select public.has_role((select auth.uid()),'admin')) or (area_id = (select public.user_area_id()) and status in ('borrador','enviado')));
create policy "delete risks" on public.risks for delete to authenticated using ((select public.has_role((select auth.uid()),'admin')) or (area_id = (select public.user_area_id()) and status = 'borrador'));

-- controls
create policy "read controls" on public.controls for select to authenticated using (risk_id in (select id from public.risks));
create policy "insert controls" on public.controls for insert to authenticated with check (risk_id in (select id from public.risks r where (select public.has_role((select auth.uid()),'admin')) or r.status = 'borrador'));
create policy "update controls" on public.controls for update to authenticated using (risk_id in (select id from public.risks r where (select public.has_role((select auth.uid()),'admin')) or r.status = 'borrador'));
create policy "delete controls" on public.controls for delete to authenticated using (risk_id in (select id from public.risks r where (select public.has_role((select auth.uid()),'admin')) or r.status = 'borrador'));

-- changes, events, notifications
create policy "read changes" on public.risk_changes for select to authenticated using (risk_id in (select id from public.risks));
create policy "admin insert changes" on public.risk_changes for insert to authenticated with check ((select public.has_role((select auth.uid()),'admin')) and changed_by = (select auth.uid()));
create policy "read events" on public.events for select to authenticated using (risk_id in (select id from public.risks));
create policy "insert events" on public.events for insert to authenticated with check (reported_by = (select auth.uid()) and risk_id in (select id from public.risks));
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "update own notifications" on public.notifications for update to authenticated using (user_id = (select auth.uid()));

-- triggers
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email);
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin');
  else
    insert into public.user_roles (user_id, role) values (new.id, 'owner');
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.touch_risk() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
create trigger risks_touch before update on public.risks for each row execute function public.touch_risk();

create or replace function public.on_event_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.risks set needs_review = true where id = new.risk_id;
  insert into public.notifications (user_id, risk_id, kind, message)
    select ur.user_id, new.risk_id, 'event', new.description from public.user_roles ur where ur.role = 'admin';
  return new;
end $$;
create trigger events_after_insert after insert on public.events for each row execute function public.on_event_created();

create or replace function public.on_change_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, risk_id, kind, message)
    select r.created_by, new.risk_id, 'change', new.reason from public.risks r where r.id = new.risk_id and r.created_by <> new.changed_by;
  return new;
end $$;
create trigger changes_after_insert after insert on public.risk_changes for each row execute function public.on_change_created();

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.on_event_created() from public, anon, authenticated;
revoke execute on function public.on_change_created() from public, anon, authenticated;

-- seed
insert into public.impact_categories (name, weight, sort_order) values
 ('{"es":"Financiero","en":"Financial"}', 30, 1),
 ('{"es":"Legal / Regulatorio","en":"Legal / Regulatory"}', 25, 2),
 ('{"es":"Reputacional","en":"Reputational"}', 20, 3),
 ('{"es":"Operativo / Continuidad","en":"Operational / Continuity"}', 15, 4),
 ('{"es":"Clientes","en":"Customers"}', 10, 5);
insert into public.risk_categories (name, sort_order) values
 ('{"es":"Fraude interno","en":"Internal fraud"}',1),
 ('{"es":"Fraude externo","en":"External fraud"}',2),
 ('{"es":"Relaciones laborales y seguridad en el puesto","en":"Employment practices and workplace safety"}',3),
 ('{"es":"Clientes, productos y prácticas de negocio","en":"Clients, products and business practices"}',4),
 ('{"es":"Daños a activos físicos","en":"Damage to physical assets"}',5),
 ('{"es":"Interrupción del negocio y fallas en sistemas","en":"Business disruption and system failures"}',6),
 ('{"es":"Ejecución, entrega y gestión de procesos","en":"Execution, delivery and process management"}',7);
insert into public.areas (id, name) values
 ('00000000-0000-0000-0000-0000000000a1','Operaciones'),
 ('00000000-0000-0000-0000-0000000000a2','Crédito'),
 ('00000000-0000-0000-0000-0000000000a3','Tecnología'),
 ('00000000-0000-0000-0000-0000000000a4','Tesorería');
insert into public.processes (area_id, name) values
 ('00000000-0000-0000-0000-0000000000a1','Apertura de cuentas'),
 ('00000000-0000-0000-0000-0000000000a1','Transferencias'),
 ('00000000-0000-0000-0000-0000000000a2','Originación de créditos'),
 ('00000000-0000-0000-0000-0000000000a2','Cobranza'),
 ('00000000-0000-0000-0000-0000000000a3','Gestión de accesos'),
 ('00000000-0000-0000-0000-0000000000a3','Respaldo y recuperación'),
 ('00000000-0000-0000-0000-0000000000a4','Liquidación de operaciones');
