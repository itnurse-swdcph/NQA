create or replace function public.nqa_initialize_credentials(p_initial_password text)
returns integer language plpgsql security definer
set search_path=pg_catalog,public,extensions
as $$
declare v_count integer;
begin
 if p_initial_password is null or length(p_initial_password)<4 then
  raise exception 'Initial password must contain at least 4 characters';
 end if;
 if exists(select 1 from public.department_credentials) then
  raise exception 'Credentials have already been initialized';
 end if;
 insert into public.department_credentials(department_id,password_hash,force_password_change)
 select d.id,extensions.crypt(p_initial_password,extensions.gen_salt('bf',12)),false
 from public.departments d where d.is_active;
 get diagnostics v_count=row_count;
 return v_count;
end;
$$;