alter table public.indicators add column if not exists rate_multiplier numeric(12,4) not null default 1;
update public.indicators set rate_multiplier=case
 when name ~* 'ต่อ\s*100\s*,\s*000|ต่อ\s*100000' then 100000
 when name ~* 'ต่อ\s*1\s*,\s*000|ต่อ\s*1000' then 1000
 when name ~* 'ต่อ\s*100' then 100
 else 1 end
where aggregation_kind='rate';
update public.indicator_mappings mp
set aggregation_method='sum_components',review_note='จับคู่สูตรตัวตั้ง/ตัวหารและตัวคูณได้ตรงกัน; รอตรวจสอบความหมายก่อนอนุมัติ'
from public.indicators ci,public.indicators si
where ci.id=mp.central_indicator_id and si.id=mp.source_indicator_id
 and mp.aggregation_method='latest' and ci.aggregation_kind in ('percentage','rate')
 and si.aggregation_kind=ci.aggregation_kind
 and ci.formula_numerator is not null and ci.formula_denominator is not null
 and si.formula_numerator is not null and si.formula_denominator is not null
 and ci.rate_multiplier=si.rate_multiplier;
create or replace function app_private.recalculate_central_period(p_central_indicator_id uuid,p_fiscal_year_id uuid,p_month_index smallint)
returns void language plpgsql security definer set search_path=pg_catalog,public,app_private
as $$
declare v_method text; v_method_count integer; v_expected integer; v_multiplier numeric;
begin
 delete from public.indicator_aggregates where central_indicator_id=p_central_indicator_id and fiscal_year_id=p_fiscal_year_id and month_index is not distinct from p_month_index;
 select count(distinct aggregation_method),min(aggregation_method),count(*) into v_method_count,v_method,v_expected
 from public.indicator_mappings where central_indicator_id=p_central_indicator_id and approved=true;
 if v_expected=0 then return; end if;
 if v_method_count<>1 or v_method='latest' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,source_count,calculation_status)
  values(p_central_indicator_id,p_fiscal_year_id,p_month_index,0,'review'); return;
 end if;
 select case when aggregation_kind='percentage' then 100 else coalesce(rate_multiplier,1) end into v_multiplier
 from public.indicators where id=p_central_indicator_id;
 if v_method='sum_components' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,numerator,denominator,value_numeric,source_count,calculation_status)
  select p_central_indicator_id,p_fiscal_year_id,p_month_index,sum(e.numerator),sum(e.denominator),
   case when count(e.id)=v_expected and count(e.numerator)=v_expected and count(e.denominator)=v_expected and sum(e.denominator)>0
    then round(sum(e.numerator)/sum(e.denominator)*v_multiplier,4) else null end,
   count(e.id),case when count(e.id)=v_expected and count(e.numerator)=v_expected and count(e.denominator)=v_expected and sum(e.denominator)>0
    then 'auto' else 'incomplete' end
  from public.indicator_mappings mp left join public.indicator_entries e
   on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
   and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
  where mp.central_indicator_id=p_central_indicator_id and mp.approved=true and mp.aggregation_method='sum_components' having count(*)>0;
 elsif v_method='sum_values' then
  insert into public.indicator_aggregates(central_indicator_id,fiscal_year_id,month_index,value_numeric,source_count,calculation_status)
  select p_central_indicator_id,p_fiscal_year_id,p_month_index,
   case when count(e.id)=v_expected and count(e.value_numeric)=v_expected then sum(e.value_numeric) else null end,
   count(e.id),case when count(e.id)=v_expected and count(e.value_numeric)=v_expected then 'auto' else 'incomplete' end
  from public.indicator_mappings mp left join public.indicator_entries e
   on e.department_id=mp.source_department_id and e.indicator_id=mp.source_indicator_id
   and e.fiscal_year_id=p_fiscal_year_id and e.month_index is not distinct from p_month_index and e.entry_status='entered'
  where mp.central_indicator_id=p_central_indicator_id and mp.approved=true and mp.aggregation_method='sum_values' having count(*)>0;
 end if;
end;
$$;