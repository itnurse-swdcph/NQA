insert into public.department_indicators (department_id, indicator_id, is_enabled)
select d.id, i.id, true
  from public.departments d
  join public.indicators i on i.scope = 'central'
 where d.department_type = 'central'
on conflict (department_id, indicator_id) do update set is_enabled = true;
