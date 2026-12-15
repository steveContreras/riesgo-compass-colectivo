alter table public.risks add column change_reason text, add column archived_at timestamptz;
comment on column public.risks.change_reason is 'Write-only input: reason for this update. Consumed and cleared by the log_risk_change trigger.';

create or replace function public.log_risk_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare uid uuid := auth.uid(); parts text[] := '{}'; reason text := nullif(trim(coalesce(new.change_reason, '')), ''); adm boolean;
begin
  new.change_reason := null;
  if tg_op = 'INSERT' then
    new.archived_at := null;
    return new;
  end if;
  if uid is null then return new; end if;
  new.created_by := old.created_by;
  new.code := old.code;
  if new.area_id is distinct from old.area_id then parts := parts || 'Área'::text; end if;
  if new.process_id is distinct from old.process_id then parts := parts || 'Proceso'::text; end if;
  if new.category_id is distinct from old.category_id then parts := parts || 'Categoría'::text; end if;
  if new.activity is distinct from old.activity then parts := parts || 'Actividad'::text; end if;
  if new.risk is distinct from old.risk then parts := parts || 'Riesgo'::text; end if;
  if new.cause is distinct from old.cause then parts := parts || 'Causa'::text; end if;
  if new.consequence is distinct from old.consequence then parts := parts || 'Consecuencia'::text; end if;
  if new.probability is distinct from old.probability then parts := parts || ('Probabilidad: ' || old.probability || ' → ' || new.probability); end if;
  if new.impacts is distinct from old.impacts then parts := parts || 'Impacto'::text; end if;
  if new.status is distinct from old.status then parts := parts || ('Estado: ' || old.status || ' → ' || new.status); end if;
  if new.archived_at is distinct from old.archived_at then
    parts := parts || (case when new.archived_at is null then 'Restaurado' else 'Archivado' end)::text;
  end if;
  adm := public.is_org_admin();
  if new.archived_at is distinct from old.archived_at and not adm then
    raise exception 'only administrators can archive risks';
  end if;
  if adm and (old.status <> 'borrador' or old.created_by <> uid) then
    if cardinality(parts) > 0 and reason is null then
      raise exception 'change reason required';
    end if;
    if reason is not null then
      insert into public.risk_changes (risk_id, changed_by, reason, summary)
        values (old.id, uid, left(reason, 1000), array_to_string(parts, ', '));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.log_risk_change() from public, anon, authenticated;

create trigger risks_log_change before insert or update on public.risks
  for each row execute function public.log_risk_change();

create or replace function public.guard_risk_delete()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.status <> 'borrador' and auth.uid() is not null
     and coalesce(current_setting('app.allow_risk_delete', true), '') <> '1' then
    raise exception 'risks that are not drafts cannot be deleted; archive them instead';
  end if;
  return old;
end $$;
revoke execute on function public.guard_risk_delete() from public, anon, authenticated;

create trigger risks_guard_delete before delete on public.risks
  for each row execute function public.guard_risk_delete();

-- History and events are append-only for app users.
drop policy if exists "admin insert changes" on public.risk_changes;
revoke insert, update, delete, truncate on public.risk_changes from anon, authenticated;
revoke update, delete, truncate on public.events from anon, authenticated;

alter table public.risk_changes drop constraint risk_changes_risk_id_fkey,
  add constraint risk_changes_risk_id_fkey foreign key (risk_id) references public.risks(id) on delete restrict;
alter table public.events drop constraint events_risk_id_fkey,
  add constraint events_risk_id_fkey foreign key (risk_id) references public.risks(id) on delete restrict;

drop policy if exists "delete risks" on public.risks;
create policy "delete risks" on public.risks for delete to authenticated
  using (organization_id = (select public.current_org_id()) and status = 'borrador'
    and ((select public.is_org_admin()) or area_id = (select public.user_area_id())));

create index if not exists risks_archived_at_idx on public.risks (organization_id) where archived_at is not null;

-- Sample-org reset is the one sanctioned way to clear risks with history.
create or replace function public.reset_demo_data()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare oid uuid := public.current_org_id(); tpl text;
begin
  if oid is null or not public.is_org_admin() then raise exception 'not allowed'; end if;
  select template into tpl from public.organizations where id = oid;
  if tpl not in ('retail','fintech') then raise exception 'not a sample organization'; end if;
  perform set_config('app.allow_risk_delete', '1', true);
  delete from public.notifications where risk_id in (select id from public.risks where organization_id = oid);
  delete from public.risk_changes where risk_id in (select id from public.risks where organization_id = oid);
  delete from public.events where risk_id in (select id from public.risks where organization_id = oid);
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