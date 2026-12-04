drop policy if exists entries_insert_own on public.indicator_entries;
create policy entries_insert_own on public.indicator_entries for insert to anon,authenticated
with check(
 department_id=app_private.current_department_id()
 and exists(select 1 from public.department_indicators di join public.indicators i on i.id=di.indicator_id
  where di.department_id=indicator_entries.department_id and di.indicator_id=indicator_entries.indicator_id
   and di.is_enabled and i.is_active and i.review_status='approved')
);
drop policy if exists entries_update_own on public.indicator_entries;
create policy entries_update_own on public.indicator_entries for update to anon,authenticated
using(department_id=app_private.current_department_id())
with check(
 department_id=app_private.current_department_id()
 and exists(select 1 from public.department_indicators di join public.indicators i on i.id=di.indicator_id
  where di.department_id=indicator_entries.department_id and di.indicator_id=indicator_entries.indicator_id
   and di.is_enabled and i.is_active and i.review_status='approved')
);