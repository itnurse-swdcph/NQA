alter table public.indicators
  add column if not exists schedule_months smallint[] not null default '{}'::smallint[];

alter table public.indicators
  drop constraint if exists indicators_schedule_months_valid;

alter table public.indicators
  add constraint indicators_schedule_months_valid
  check (schedule_months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]);

update public.indicators
set schedule_months = case
  when schedule_type = 'monthly' then array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]
  when schedule_type = 'january_july' then array[4,10]::smallint[]
  when schedule_type = 'annual' then array[12]::smallint[]
  else '{}'::smallint[]
end
where schedule_months = '{}'::smallint[];
