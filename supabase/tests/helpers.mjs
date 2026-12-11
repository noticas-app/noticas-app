// Base desechable y atajos para actuar como cada rol. Requiere un Postgres con
// superusuario en DATABASE_ADMIN_URL.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_URL = process.env.DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const MIGRATIONS = path.join(here, '../migrations');

export const migrationFiles = () => readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();

/** Crea una base limpia con el shim; las migraciones se aplican con apply(). */
export async function freshDatabase(name) {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(ADMIN_URL); url.pathname = `/${name}`;
  const db = new pg.Pool({ connectionString: url.toString(), max: 4 });
  await db.query(readFileSync(path.join(here, '../local-shim/00_supabase_shim.sql'), 'utf8'));
  const apply = async (files) => {
    for (const f of files) await db.query(readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  };
  return { db, apply };
}

export function actors(db) {
  /** Conexión abierta en una transacción como esa persona; hay que cerrarla. */
  const open = async (userId, role = 'authenticated') => {
    const c = await db.connect();
    await c.query('begin');
    await c.query(`set local role ${role}`);
    const claims = userId ? { sub: userId, role } : { role };
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    return c;
  };
  const as = async (userId, fn, { role = 'authenticated', commit = false } = {}) => {
    const c = await open(userId, role);
    try {
      const r = await fn(c);
      await c.query(commit ? 'commit' : 'rollback');
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  };
  const call = (user, sql, params) => as(user, async (c) => (await c.query(sql, params)).rows, { commit: true });
  const service = (sql, params) => as(null, async (c) => (await c.query(sql, params)).rows, { role: 'service_role', commit: true });
  const admin = async (sql, params) => (await db.query(sql, params)).rows;

  let seq = 0;
  const newUser = async (name) => {
    seq += 1;
    const id = `00000000-0000-4000-a000-${String(seq).padStart(12, '0')}`;
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1,$2,$3)`,
      [id, `p${seq}@example.test`, JSON.stringify({ name: name ?? `Persona ${seq}` })]);
    return id;
  };
  const createSpace = async (user) => (await call(user, `select public.create_space() as id`))[0].id;
  const invite = async (user, space) => (await call(user, `select * from public.create_invitation($1)`, [space]))[0];
  const preview = async (user, code) => (await call(user, `select * from public.preview_invitation($1)`, [code]))[0];
  const accept = async (user, code) => (await call(user, `select public.accept_invitation($1) as id`, [code]))[0].id;
  const pair = async () => {
    const [a, b] = [await newUser(), await newUser()];
    const space = await createSpace(a);
    await accept(b, (await invite(a, space)).code);
    return { a, b, space };
  };
  const insertNote = (author, space, recipient, extra = {}) => {
    const fields = { space_id: space, author_id: author, recipient_id: recipient, content: 'Hola', status: 'sent', ...extra };
    const keys = Object.keys(fields);
    return call(author, `insert into public.notes (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
      Object.values(fields)).then((r) => r[0]);
  };
  const upload = (user, name) => call(user, `insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $2)`, [name, user]);

  return { open, as, call, service, admin, newUser, createSpace, invite, preview, accept, pair, insertNote, upload };
}

export const inHours = (n) => new Date(Date.now() + n * 3600e3).toISOString();
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
