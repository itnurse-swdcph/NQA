update public.departments set source_sheet='NICU' where code='NICU';
insert into public.department_indicators(department_id,indicator_id,is_enabled)
select d.id,i.id,true from public.indicators i join public.departments d on d.code='NICU'
where i.scope='department' and i.source_sheet='NICU'
on conflict(department_id,indicator_id) do update set is_enabled=true;
insert into public.indicator_mappings(source_department_id,source_indicator_id,central_indicator_id,aggregation_method,approved,review_note)
select d.id,si.id,ci.id,
 case when ci.aggregation_kind='percentage' and ci.formula_numerator is not null and ci.formula_denominator is not null
  and si.formula_numerator is not null and si.formula_denominator is not null then 'sum_components'
 when ci.aggregation_kind='count' and si.aggregation_kind='count' then 'sum_values'
 else 'latest' end,
 false,'จับคู่จากชื่อตัวชี้วัดที่ตรงกันจาก Inventory; ต้องตรวจสอบนิยาม ตัวตั้ง ตัวหาร และหน่วยก่อนอนุมัติ'
from public.indicators ci join public.indicators si on si.scope='department'
 and regexp_replace(lower(trim(si.name)),'\s+','','g')=regexp_replace(lower(trim(ci.name)),'\s+','','g')
join public.departments d on d.code='NICU'
where ci.scope='central' and si.source_sheet='NICU'
on conflict(source_department_id,source_indicator_id,central_indicator_id) do nothing;