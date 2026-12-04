create or replace function app_private.trigger_recalculate_on_indicator_review_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,app_private
as $$
declare v_central_id uuid; v_period record;
begin
 if old.review_status is not distinct from new.review_status and old.is_active is not distinct from new.is_active then return new; end if;
 for v_central_id in select distinct central_indicator_id from public.indicator_mappings
  where source_indicator_id=new.id or central_indicator_id=new.id
 loop
  delete from public.indicator_aggregates where central_indicator_id=v_central_id;
  for v_period in
   select distinct e.fiscal_year_id,e.month_index from public.indicator_entries e
   join public.indicator_mappings mp on mp.source_department_id=e.department_id and mp.source_indicator_id=e.indicator_id
   where mp.central_indicator_id=v_central_id and mp.approved=true and mp.review_status='approved'
  loop
   perform app_private.recalculate_central_period(v_central_id,v_period.fiscal_year_id,v_period.month_index);
  end loop;
 end loop;
 return new;
end;
$$;
drop trigger if exists indicator_review_aggregate_trigger on public.indicators;
create trigger indicator_review_aggregate_trigger after update of review_status,is_active on public.indicators
for each row execute function app_private.trigger_recalculate_on_indicator_review_change();