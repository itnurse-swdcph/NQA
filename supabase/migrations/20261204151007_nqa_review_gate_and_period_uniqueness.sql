drop policy if exists indicators_select_scope on public.indicators;
create policy indicators_select_scope on public.indicators for select to anon,authenticated
using (
 (app_private.is_central() and is_active)
 or (review_status='approved' and exists(
  select 1 from public.department_indicators di
  where di.indicator_id=indicators.id and di.department_id=app_private.current_department_id() and di.is_enabled
 ))
);
create unique index if not exists indicator_entries_period_identity_idx
on public.indicator_entries(department_id,indicator_id,fiscal_year_id,coalesce(month_index,0));