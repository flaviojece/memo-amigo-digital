// Banco Postgres embutido (PGlite) com stubs mínimos do Supabase
// (auth, storage, cron, net, vault, realtime) para aplicar as migrações
// localmente e testar RLS sem Docker e sem tocar a produção.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(here, '..', 'migrations');

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    raw_user_meta_data jsonb default '{}'::jsonb,
    raw_app_meta_data jsonb default '{}'::jsonb,
    email_confirmed_at timestamptz,
    created_at timestamptz default now(),
    updated_at timestamptz default now()
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.role() returns text language sql stable as $$
    select auth.jwt() ->> 'role'
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets(id), name text, owner uuid,
    metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now()
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;

  create schema cron;
  create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint
  language sql as $$
    insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
    on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
    returning jobid
  $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$
    with d as (delete from cron.job where jobname = job_name returning 1) select exists(select 1 from d)
  $$;

  create schema net;
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint
  language sql as $$ select 1::bigint $$;

  create schema vault;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
  create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text default null,
    new_description text default '', new_key_id uuid default null) returns uuid
  language sql as $$ insert into vault.secrets (name, secret) values (new_name, new_secret) returning id $$;

  create publication supabase_realtime;

  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

function adaptMigration(sql) {
  return sql.replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '');
}

export function listMigrations() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

/** Cria um banco novo com as migrações aplicadas (todas, ou só as anteriores a `upTo`). */
export async function createDatabase({ upTo } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of listMigrations()) {
    if (upTo && file >= upTo) break;
    const sql = adaptMigration(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(`Falha ao aplicar ${file}: ${error.message}`);
    }
  }
  return db;
}

/** Cria um usuário em auth.users (dispara handle_new_user, se existir). */
export async function createUser(db, email, fullName = email.split('@')[0]) {
  const { rows } = await db.query(
    `insert into auth.users (email, raw_user_meta_data, email_confirmed_at)
     values ($1, jsonb_build_object('full_name', $2::text), now()) returning id`,
    [email, fullName],
  );
  return { id: rows[0].id, email };
}

/** Executa `fn` como a service role (o que as edge functions usam). */
export async function asService(db, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'service_role' })]);
    await tx.exec('set local role service_role');
    return fn(tx);
  });
}

/** Executa `fn` e devolve o erro do Postgres (ou null, se não houve erro). */
export async function errorOf(fn) {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
}

/** Executa `fn` como usuário autenticado (ou anônimo, com user = null), com RLS valendo. */
export async function asUser(db, user, fn) {
  return db.transaction(async (tx) => {
    const role = user ? 'authenticated' : 'anon';
    const claims = user
      ? JSON.stringify({ sub: user.id, email: user.email, role })
      : JSON.stringify({ role });
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user?.id ?? '']);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}
