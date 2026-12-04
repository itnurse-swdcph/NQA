drop policy if exists department_indicators_manage_central on public.department_indicators;
create policy department_indicators_insert_central on public.department_indicators for insert to anon,authenticated
with check(app_private.is_central());
create policy department_indicators_update_central on public.department_indicators for update to anon,authenticated
using(app_private.is_central()) with check(app_private.is_central());
create policy department_indicators_delete_central on public.department_indicators for delete to anon,authenticated
using(app_private.is_central());

drop policy if exists mappings_manage_central on public.indicator_mappings;
create policy mappings_insert_central on public.indicator_mappings for insert to anon,authenticated
with check(app_private.is_central());
create policy mappings_update_central on public.indicator_mappings for update to anon,authenticated
using(app_private.is_central()) with check(app_private.is_central());
create policy mappings_delete_central on public.indicator_mappings for delete to anon,authenticated
using(app_private.is_central());

drop policy if exists indicators_manage_central on public.indicators;
create policy indicators_insert_central on public.indicators for insert to anon,authenticated
with check(app_private.is_central());
create policy indicators_update_central on public.indicators for update to anon,authenticated
using(app_private.is_central()) with check(app_private.is_central());
create policy indicators_delete_central on public.indicators for delete to anon,authenticated
using(app_private.is_central());

create index if not exists department_indicators_indicator_id_idx on public.department_indicators(indicator_id);
create index if not exists department_sessions_department_id_idx on public.department_sessions(department_id);
create index if not exists indicator_entries_fiscal_year_id_idx on public.indicator_entries(fiscal_year_id);
create index if not exists indicator_entries_updated_by_session_idx on public.indicator_entries(updated_by_session);
create index if not exists indicator_entry_audit_department_id_idx on public.indicator_entry_audit(department_id);
create index if not exists indicator_entry_audit_editor_department_id_idx on public.indicator_entry_audit(editor_department_id);
create index if not exists indicator_mappings_source_indicator_id_idx on public.indicator_mappings(source_indicator_id);
create index if not exists indicator_mappings_validated_by_department_id_idx on public.indicator_mappings(validated_by_department_id);

create or replace function app_private.recalculate_central_period(
 p_central_indicator_id uuid,p_fiscal_year_id uuid,p_month_index smallint
)
returns void language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
declare v_method text; v_method_count integer; v_expected integer;
begin
 delete from public.indicator_aggregates where central_indicator_id=p_central_indicator_id
  and fiscal_year_id=p_fiscal_year_id and month_index is not distinct from p_month_index;
 select count(distinct aggregation_method),min(aggregation_method),count(*)
 into v_method_count,v_method,v_expected from public.indicator_mappings
 where central_indicator_id=p_central_indicator_id and approved=true;
 if v_expected=0 then return; end if;
 if v_method_count<>1 or v_method='latest' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,source_count,calculation_status)
  values(p_central_indicator_id,p_fiscal_year_id,p_month_index,0,'review');
  return;
 end if;
 if v_method='sum_components' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,numerator,denominator,value_numeric,source_count,calculation_status)
  select p_central_indicator_id,p_fiscal_year_id,p_month_index,sum(e.numerator),sum(e.denominator),
   case when count(e.id)=v_expected and count(e.numerator)=v_expected and count(e.denominator)=v_expected and sum(e.denominator)>0
    then round(sum(e.numerator)/sum(e.denominator)*100,4) else null end,
   count(e.id),
   case when count(e.id)=v_expected and count(e.numerator)=v_expected and count(e.denominator)=v_expected and sum(e.denominator)>0
    then 'auto' else 'incomplete' end
  from public.indicator_mappings mp left join public.indicator_entries e
   on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
   and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
  where mp.central_indicator_id=p_central_indicator_id and mp.approved=true and mp.aggregation_method='sum_components'
  having count(*)>0;
 elsif v_method='sum_values' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,value_numeric,source_count,calculation_status)
  select p_central_indicator_id,p_fiscal_year_id,p_month_index,
   case when count(e.id)=v_expected and count(e.value_numeric)=v_expected then sum(e.value_numeric) else null end,
   count(e.id),case when count(e.id)=v_expected and count(e.value_numeric)=v_expected then 'auto' else 'incomplete' end
  from public.indicator_mappings mp left join public.indicator_entries e
   on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
   and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
  where mp.central_indicator_id=p_central_indicator_id and mp.approved=true and mp.aggregation_method='sum_values'
  having count(*)>0;
 end if;
end;
$$;

create or replace function app_private.recalculate_indicator_aggregate(
 p_source_department_id uuid,p_source_indicator_id uuid,p_fiscal_year_id uuid,p_month_index smallint
)
returns void language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
declare v_central_id uuid;
begin
 for v_central_id in select distinct central_indicator_id from public.indicator_mappings
  where source_department_id=p_source_department_id and source_indicator_id=p_source_indicator_id
 loop
  perform app_private.recalculate_central_period(v_central_id,p_fiscal_year_id,p_month_index);
 end loop;
end;
$$;

create or replace function app_private.trigger_recalculate_from_mapping()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,app_private
as $$
declare v_central_id uuid; v_period record;
begin
 if tg_op in ('UPDATE','DELETE') then
  v_central_id:=old.central_indicator_id;
  delete from public.indicator_aggregates where central_indicator_id=v_central_id;
  for v_period in select distinct e.fiscal_year_id,e.month_index
   from public.indicator_entries e join public.indicator_mappings mp
    on mp.source_department_id=e.department_id and mp.source_indicator_id=e.indicator_id
   where mp.central_indicator_id=v_central_id and mp.approved=true
  loop
   perform app_private.recalculate_central_period(v_central_id,v_period.fiscal_year_id,v_period.month_index);
  end loop;
 end if;
 if tg_op in ('INSERT','UPDATE') then
  v_central_id:=new.central_indicator_id;
  delete from public.indicator_aggregates where central_indicator_id=v_central_id;
  for v_period in select distinct e.fiscal_year_id,e.month_index
   from public.indicator_entries e join public.indicator_mappings mp
    on mp.source_department_id=e.department_id and mp.source_indicator_id=e.indicator_id
   where mp.central_indicator_id=v_central_id and mp.approved=true
  loop
   perform app_private.recalculate_central_period(v_central_id,v_period.fiscal_year_id,v_period.month_index);
  end loop;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
drop trigger if exists indicator_mapping_aggregate_trigger on public.indicator_mappings;
create trigger indicator_mapping_aggregate_trigger after insert or update or delete on public.indicator_mappings
for each row execute function app_private.trigger_recalculate_from_mapping();