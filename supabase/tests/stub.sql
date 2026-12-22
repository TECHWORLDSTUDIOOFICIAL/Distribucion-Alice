-- Imita lo mínimo de Supabase para probar en un Postgres local.
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;

create schema extensions; create extension pgcrypto schema extensions; grant usage on schema extensions to public;
create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid);
