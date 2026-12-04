create or replace function app_private.current_session_id()
returns uuid language plpgsql stable security definer
set search_path=pg_catalog,public,app_private,extensions
as $$
declare v_header text; v_token text;
begin
 begin
  v_header := current_setting('request.headers',true)::jsonb ->> 'x-client-info';
  v_token := substring(v_header from 'nqa-session=([0-9a-f]{64})');
 exception when others then return null;
 end;
 if v_token is null then return null; end if;
 return (
  select s.id from public.department_sessions s
  where s.token_hash=encode(extensions.digest(v_token,'sha256'),'hex')
   and s.expires_at>now() limit 1
 );
end;
$$;