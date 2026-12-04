create extension if not exists pgcrypto with schema extensions;
create schema if not exists app_private;
create table public.departments (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 name text not null,
 department_type text not null check (department_type in ('unit','central')),
 source_sheet text,
 is_ipd boolean not null default false,
 display_order integer not null default 100,
 is_active boolean not null default true,
 created_at timestamptz not null default now()
);