-- Indicators with no reporting schedule default to monthly (months 1-12).
update public.indicators
   set schedule_type = 'monthly',
       schedule_months = array[1,2,3,4,5,6,7,8,9,10,11,12],
       updated_at = now()
 where coalesce(array_length(schedule_months,1),0) = 0;
