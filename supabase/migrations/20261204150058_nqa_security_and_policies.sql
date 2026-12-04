create or replace function app_private.current_session_id()
returns uuid language plpgsql stable security definer
set search_path=pg_catalog,public,app_private,extensions
as $$
declare v_token text;
begin
 begin
  v_token := current_setting('request.headers',true)::jsonb ->> 'x-nqa-session';
 exception when others then return null;
 end;
 if v_token is null or length(v_token)<32 then return null; end if;
 return (
  select s.id from public.department_sessions s
  where s.token_hash=encode(extensions.digest(v_token,'sha256'),'hex')
    and s.expires_at>now() limit 1
 );
end;
$$;
create or replace function app_private.current_department_id()
returns uuid language sql stable security definer
set search_path=pg_catalog,public,app_private
as $$
 select s.department_id from public.department_sessions s
 where s.id=app_private.current_session_id() and s.expires_at>now()
$$;
create or replace function app_private.is_central()
returns boolean language sql stable security definer
set search_path=pg_catalog,public,app_private
as $$
 select exists(select 1 from public.departments d
  where d.id=app_private.current_department_id() and d.department_type='central')
$$;
create or replace function public.nqa_verify_department_password(p_department_id uuid,p_password text)
returns table(department_id uuid,department_name text,department_type text,force_password_change boolean)
language plpgsql security definer
set search_path=pg_catalog,public,extensions
as $$
declare v_failures integer; v_id uuid; v_name text; v_type text; v_force boolean;
begin
 select count(*) into v_failures from public.department_login_attempts a
 where a.department_id=p_department_id and a.succeeded=false
  and a.attempted_at>now()-interval '15 minutes';
 if v_failures>=10 then
  insert into public.department_login_attempts(department_id,succeeded) values(p_department_id,false);
  return;
 end if;
 select d.id,d.name,d.department_type,c.force_password_change
 into v_id,v_name,v_type,v_force
 from public.departments d join public.department_credentials c on c.department_id=d.id
 where d.id=p_department_id and d.is_active
  and c.password_hash=extensions.crypt(p_password,c.password_hash);
 insert into public.department_login_attempts(department_id,succeeded)
 values(p_department_id,v_id is not null);
 if v_id is not null then
  department_id:=v_id; department_name:=v_name; department_type:=v_type;
  force_password_change:=v_force; return next;
 end if;
end;
$$;
create or replace function public.nqa_change_department_password(p_token_hash text,p_new_password text)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public,extensions
as $$
declare v_department_id uuid;
begin
 if p_new_password is null or length(p_new_password)<8 then
  raise exception 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร';
 end if;
 select s.department_id into v_department_id from public.department_sessions s
 where s.token_hash=p_token_hash and s.expires_at>now();
 if v_department_id is null then raise exception 'Session expired'; end if;
 update public.department_credentials
 set password_hash=extensions.crypt(p_new_password,extensions.gen_salt('bf',12)),
  force_password_change=false,updated_at=now()
 where department_id=v_department_id;
 return found;
end;
$$;
create or replace function app_private.write_indicator_entry_audit()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
declare v_id uuid; v_dept uuid; v_reason text;
begin
 if tg_op='DELETE' then v_id:=old.id; v_dept:=old.department_id;
 else v_id:=new.id; v_dept:=new.department_id; v_reason:=new.note; end if;
 insert into public.indicator_entry_audit(entry_id,department_id,editor_department_id,action,before_data,after_data,change_reason)
 values(v_id,v_dept,app_private.current_department_id(),tg_op,
  case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end,
  case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end,v_reason);
 if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
create trigger indicator_entry_audit_trigger after insert or update or delete on public.indicator_entries
for each row execute function app_private.write_indicator_entry_audit();
create or replace function app_private.recalculate_indicator_aggregate(
 p_source_department_id uuid,p_source_indicator_id uuid,p_fiscal_year_id uuid,p_month_index smallint
)
returns void language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
declare m record;
begin
 for m in select distinct central_indicator_id,aggregation_method from public.indicator_mappings
  where source_department_id=p_source_department_id and source_indicator_id=p_source_indicator_id and approved=true
 loop
  delete from public.indicator_aggregates where central_indicator_id=m.central_indicator_id
   and fiscal_year_id=p_fiscal_year_id and month_index is not distinct from p_month_index;
  if m.aggregation_method='sum_components' then
   insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,numerator,denominator,value_numeric,source_count,calculation_status)
   select m.central_indicator_id,p_fiscal_year_id,p_month_index,sum(e.numerator),sum(e.denominator),
    case when sum(e.denominator)>0 then round(sum(e.numerator)/sum(e.denominator)*100,4) else null end,
    count(*),case when count(*)>0 and count(e.numerator)=count(*) and count(e.denominator)=count(*) and sum(e.denominator)>0 then 'auto' else 'incomplete' end
   from public.indicator_mappings mp join public.indicator_entries e
    on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
    and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
   where mp.central_indicator_id=m.central_indicator_id and mp.aggregation_method='sum_components' and mp.approved=true
   having count(*)>0;
  elsif m.aggregation_method='sum_values' then
   insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,value_numeric,source_count,calculation_status)
   select m.central_indicator_id,p_fiscal_year_id,p_month_index,sum(e.value_numeric),count(*),
    case when count(e.value_numeric)=count(*) then 'auto' else 'incomplete' end
   from public.indicator_mappings mp join public.indicator_entries e
    on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
    and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
   where mp.central_indicator_id=m.central_indicator_id and mp.aggregation_method='sum_values' and mp.approved=true
   having count(*)>0;
  end if;
 end loop;
end;
$$;
create or replace function app_private.trigger_recalculate_indicator_aggregate()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
begin
 if tg_op in ('UPDATE','DELETE') then
  perform app_private.recalculate_indicator_aggregate(old.department_id,old.indicator_id,old.fiscal_year_id,old.month_index);
 end if;
 if tg_op in ('INSERT','UPDATE') then
  perform app_private.recalculate_indicator_aggregate(new.department_id,new.indicator_id,new.fiscal_year_id,new.month_index);
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
create trigger indicator_entry_aggregate_trigger after insert or update or delete on public.indicator_entries
for each row execute function app_private.trigger_recalculate_indicator_aggregate();

alter table public.departments enable row level security;
alter table public.fiscal_years enable row level security;
alter table public.department_credentials enable row level security;
alter table public.department_sessions enable row level security;
alter table public.department_login_attempts enable row level security;
alter table public.indicators enable row level security;
alter table public.department_indicators enable row level security;
alter table public.indicator_entries enable row level security;
alter table public.indicator_entry_audit enable row level security;
alter table public.indicator_mappings enable row level security;
alter table public.indicator_aggregates enable row level security;
create policy departments_select_active on public.departments for select to anon,authenticated using(is_active);
create policy fiscal_years_select_all on public.fiscal_years for select to anon,authenticated using(true);
create policy indicators_select_scope on public.indicators for select to anon,authenticated
using((app_private.is_central() and is_active) or exists(
 select 1 from public.department_indicators di where di.indicator_id=indicators.id
 and di.department_id=app_private.current_department_id() and di.is_enabled));
create policy department_indicators_select_scope on public.department_indicators for select to anon,authenticated
using(app_private.is_central() or department_id=app_private.current_department_id());
create policy entries_select_scope on public.indicator_entries for select to anon,authenticated
using(app_private.is_central() or department_id=app_private.current_department_id());
create policy entries_insert_own on public.indicator_entries for insert to anon,authenticated
with check(department_id=app_private.current_department_id() and exists(
 select 1 from public.department_indicators di where di.department_id=indicator_entries.department_id
 and di.indicator_id=indicator_entries.indicator_id and di.is_enabled));
create policy entries_update_own on public.indicator_entries for update to anon,authenticated
using(department_id=app_private.current_department_id())
with check(department_id=app_private.current_department_id() and exists(
 select 1 from public.department_indicators di where di.department_id=indicator_entries.department_id
 and di.indicator_id=indicator_entries.indicator_id and di.is_enabled));
create policy entries_delete_own on public.indicator_entries for delete to anon,authenticated
using(department_id=app_private.current_department_id());
create policy audit_select_scope on public.indicator_entry_audit for select to anon,authenticated
using(app_private.is_central() or department_id=app_private.current_department_id());
create policy mappings_select_central on public.indicator_mappings for select to anon,authenticated using(app_private.is_central());
create policy mappings_manage_central on public.indicator_mappings for all to anon,authenticated
using(app_private.is_central()) with check(app_private.is_central());
create policy aggregates_select_central on public.indicator_aggregates for select to anon,authenticated using(app_private.is_central());
create policy indicators_manage_central on public.indicators for all to anon,authenticated
using(app_private.is_central()) with check(app_private.is_central());
grant usage on schema public to anon,authenticated,service_role;
grant select on public.departments,public.fiscal_years,public.indicators,public.department_indicators,
 public.indicator_entries,public.indicator_entry_audit,public.indicator_mappings,public.indicator_aggregates to anon,authenticated;
grant insert,update,delete on public.indicator_entries to anon,authenticated;
grant insert,update,delete on public.indicator_mappings,public.indicators to anon,authenticated;
grant usage,select on sequence public.indicator_entry_audit_id_seq to anon,authenticated;
grant all on all tables in schema public to service_role;
grant usage on schema app_private to anon,authenticated,service_role;
grant execute on function app_private.current_session_id() to anon,authenticated,service_role;
grant execute on function app_private.current_department_id() to anon,authenticated,service_role;
grant execute on function app_private.is_central() to anon,authenticated,service_role;
revoke all on function public.nqa_verify_department_password(uuid,text) from public,anon,authenticated;
grant execute on function public.nqa_verify_department_password(uuid,text) to service_role;
revoke all on function public.nqa_change_department_password(text,text) from public,anon,authenticated;
grant execute on function public.nqa_change_department_password(text,text) to service_role;