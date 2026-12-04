create table public.fiscal_years (
 id uuid primary key default gen_random_uuid(), year_be integer not null unique,
 start_date date not null, end_date date not null, is_current boolean not null default false,
 check (end_date > start_date)
);
create table public.department_credentials (
 department_id uuid primary key references public.departments(id) on delete cascade,
 password_hash text not null, force_password_change boolean not null default true,
 updated_at timestamptz not null default now()
);
create table public.department_sessions (
 id uuid primary key default gen_random_uuid(),
 department_id uuid not null references public.departments(id) on delete cascade,
 token_hash text not null unique, expires_at timestamptz not null,
 created_at timestamptz not null default now(), last_seen_at timestamptz not null default now()
);
create index department_sessions_expiry_idx on public.department_sessions(expires_at);
create table public.department_login_attempts (
 id bigint generated always as identity primary key,
 department_id uuid not null references public.departments(id) on delete cascade,
 succeeded boolean not null default false, attempted_at timestamptz not null default now()
);
create index department_login_attempts_window_idx on public.department_login_attempts(department_id,attempted_at desc) where succeeded=false;
create table public.indicators (
 id uuid primary key default gen_random_uuid(),
 scope text not null check(scope in ('central','department')),
 source_sheet text not null, source_code text not null, name text not null,
 target_text text, frequency_label text,
 schedule_type text not null default 'unspecified' check(schedule_type in ('monthly','january_july','annual','custom','unspecified')),
 dimension_no smallint check(dimension_no between 1 and 6),
 formula_numerator text, formula_denominator text, unit_label text,
 aggregation_kind text not null default 'unknown' check(aggregation_kind in ('count','percentage','rate','latest','manual','unknown')),
 source_row integer, source_notes text,
 review_status text not null default 'pending_review' check(review_status in ('pending_review','approved','needs_revision','inactive')),
 is_active boolean not null default true, sort_order integer not null default 100,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(scope,source_sheet,source_code)
);
create index indicators_scope_dimension_idx on public.indicators(scope,dimension_no,sort_order);
create index indicators_source_sheet_idx on public.indicators(source_sheet);
create table public.department_indicators (
 id uuid primary key default gen_random_uuid(),
 department_id uuid not null references public.departments(id) on delete cascade,
 indicator_id uuid not null references public.indicators(id) on delete cascade,
 is_enabled boolean not null default true, schedule_override text,
 created_at timestamptz not null default now(), unique(department_id,indicator_id)
);
create index department_indicators_department_idx on public.department_indicators(department_id,is_enabled);
create table public.indicator_entries (
 id uuid primary key default gen_random_uuid(),
 department_id uuid not null references public.departments(id) on delete cascade,
 indicator_id uuid not null references public.indicators(id) on delete restrict,
 fiscal_year_id uuid not null references public.fiscal_years(id) on delete restrict,
 month_index smallint check(month_index between 1 and 12),
 value_numeric numeric(18,4), numerator numeric(18,4), denominator numeric(18,4), value_text text,
 entry_status text not null default 'entered' check(entry_status in ('entered','not_applicable','pending_review')),
 note text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 updated_by_session uuid references public.department_sessions(id) on delete set null,
 unique(department_id,indicator_id,fiscal_year_id,month_index),
 check(entry_status <> 'entered' or value_numeric is not null or (numerator is not null and denominator is not null) or value_text is not null)
);
create index indicator_entries_dept_year_month_idx on public.indicator_entries(department_id,fiscal_year_id,month_index);
create index indicator_entries_indicator_year_idx on public.indicator_entries(indicator_id,fiscal_year_id);
create table public.indicator_entry_audit (
 id bigint generated always as identity primary key, entry_id uuid,
 department_id uuid not null references public.departments(id) on delete restrict,
 editor_department_id uuid references public.departments(id) on delete set null,
 action text not null check(action in ('INSERT','UPDATE','DELETE')),
 before_data jsonb, after_data jsonb, change_reason text,
 changed_at timestamptz not null default now()
);
create index indicator_entry_audit_entry_idx on public.indicator_entry_audit(entry_id,changed_at desc);
create table public.indicator_mappings (
 id uuid primary key default gen_random_uuid(),
 source_department_id uuid not null references public.departments(id) on delete cascade,
 source_indicator_id uuid not null references public.indicators(id) on delete cascade,
 central_indicator_id uuid not null references public.indicators(id) on delete cascade,
 aggregation_method text not null check(aggregation_method in ('sum_values','sum_components','latest')),
 approved boolean not null default false, review_note text,
 validated_by_department_id uuid references public.departments(id) on delete set null,
 validated_at timestamptz, created_at timestamptz not null default now(),
 unique(source_department_id,source_indicator_id,central_indicator_id),
 check(source_indicator_id <> central_indicator_id)
);
create index indicator_mappings_central_idx on public.indicator_mappings(central_indicator_id,approved);
create table public.indicator_aggregates (
 id uuid primary key default gen_random_uuid(),
 central_indicator_id uuid not null references public.indicators(id) on delete cascade,
 fiscal_year_id uuid not null references public.fiscal_years(id) on delete cascade,
 month_index smallint check(month_index between 1 and 12),
 value_numeric numeric(18,4), numerator numeric(18,4), denominator numeric(18,4),
 source_count integer not null default 0,
 calculation_status text not null default 'review' check(calculation_status in ('auto','review','manual','incomplete')),
 calculated_at timestamptz not null default now(),
 unique(central_indicator_id,fiscal_year_id,month_index)
);
create index indicator_aggregates_fy_idx on public.indicator_aggregates(fiscal_year_id,month_index);