-- Test-only compatibility schema for an ephemeral PostgreSQL CI container.
-- This is not a Supabase Auth implementation and must never be deployed.
create role anon nologin;
create role authenticator nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;

-- Storage catalog compatibility only: no file service or production storage.
create schema storage;
create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;

-- Storage RLS tests require the same object INSERT privilege as managed Supabase.
grant usage on schema storage to anon,authenticated;
grant insert on storage.objects to anon,authenticated;
