create unique index if not exists indicator_aggregates_period_identity_idx
on public.indicator_aggregates(central_indicator_id,fiscal_year_id,coalesce(month_index,0));