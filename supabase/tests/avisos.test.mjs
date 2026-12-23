// Avisos emergentes (`announcements`): cada quien ve y marca solo lo suyo, nadie
// los crea ni los borra desde la app, y se van con la cuenta.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, migrationFiles } from './helpers.mjs';

const MIGRATION = '20261221000001_avisos.sql';
const CONFIRM = '20261224000002_aviso_confirmacion.sql';
const DENIED = /permission denied/;
let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_announcements_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

/** Como lo haría quien administra el proyecto: con el rol de servicio. */
const announce = (user, extra = {}) => {
  const fields = { user_id: user, title: 'Aviso de prueba', body: 'Texto de ejemplo.', ...extra };
  const keys = Object.keys(fields);
  const marks = keys.map((_, i) => '$' + (i + 1)).join(',');
  return t.service(`insert into public.announcements (${keys.join(',')}) values (${marks}) returning *`, Object.values(fields))
    .then((rows) => rows[0]);
};
const mine = (user) => t.call(user, `select id from public.announcements order by created_at desc`).then((rows) => rows.map((r) => r.id));
const affected = (user, sql, params) => t.as(user, async (c) => (await c.query(sql, params)).rowCount, { commit: true });
const row = async (id) => (await t.admin(`select * from public.announcements where id = $1`, [id]))[0];
const anon = (sql, params) => t.as(null, (c) => c.query(sql, params), { role: 'anon' });

test('avisos: cada persona lee solo los suyos, ni siquiera su pareja los ve', async () => {
  const { a, b } = await t.pair();
  const outsider = await t.newUser();
  const forA = await announce(a);
  const forB = await announce(b);

  assert.deepEqual(await mine(a), [forA.id]);
  assert.deepEqual(await mine(b), [forB.id]);
  assert.deepEqual(await mine(outsider), []);
  assert.equal((await t.as(null, async (c) => (await c.query(`select * from public.announcements`)).rowCount, { role: 'authenticated' })), 0);
  await assert.rejects(anon(`select * from public.announcements`), DENIED);
});

test('avisos: solo se puede marcar como visto lo propio, y nada más que eso', async () => {
  const { a, b } = await t.pair();
  const note = await announce(a, { link_path: '/playlist', link_label: 'Ver' });

  // La pareja no lo alcanza.
  assert.equal(await affected(b, `update public.announcements set seen_at = now() where id = $1`, [note.id]), 0);
  assert.equal((await row(note.id)).seen_at, null);
  // Ninguna otra columna, ni siquiera de lo propio.
  const forbidden = [`title = 'x'`, `body = 'x'`, `link_path = '/inicio'`, `link_label = 'x'`, `user_id = '${b}'`,
    `created_at = now()`, `id = gen_random_uuid()`, `seen_at = now(), title = 'x'`];
  for (const set of forbidden) {
    await assert.rejects(affected(a, `update public.announcements set ${set} where id = $1`, [note.id]), DENIED, set);
  }
  await assert.rejects(anon(`update public.announcements set seen_at = now()`), DENIED);
  // Lo propio sí.
  assert.equal(await affected(a, `update public.announcements set seen_at = now() where id = $1`, [note.id]), 1);
  const seen = await row(note.id);
  assert.ok(seen.seen_at);
  assert.deepEqual([seen.title, seen.body, seen.user_id], ['Aviso de prueba', 'Texto de ejemplo.', a]);
});

test('avisos: desde la app no se crean ni se borran', async () => {
  const { a } = await t.pair();
  const note = await announce(a);
  await assert.rejects(t.call(a, `insert into public.announcements (user_id, title, body) values ($1,'x','y')`, [a]), DENIED);
  await assert.rejects(t.call(a, `delete from public.announcements where id = $1`, [note.id]), DENIED);
  await assert.rejects(anon(`insert into public.announcements (user_id, title, body) values ($1,'x','y')`, [a]), DENIED);
  await assert.rejects(anon(`delete from public.announcements`), DENIED);
  assert.ok(await row(note.id));
  // El rol de servicio sí puede todo.
  assert.equal((await t.service(`delete from public.announcements where id = $1 returning id`, [note.id])).length, 1);
});

test('avisos: el enlace es solo una ruta interna y los textos tienen tope', async () => {
  const { a } = await t.pair();
  for (const link_path of [null, '/', '/playlist', '/notica/abc-123', `/${'a'.repeat(60)}`]) {
    assert.ok(await announce(a, { link_path }), String(link_path));
  }
  const outside = ['//evil.example', '//', 'https://evil.example', 'javascript:alert(1)', 'playlist', '', '/Playlist',
    '/a?b=1', '/a#b', '/a b', '/a.b', '/\\evil', '/a\n', `/${'a'.repeat(61)}`];
  for (const link_path of outside) {
    await assert.rejects(announce(a, { link_path }), /announcements_link_path_check/, JSON.stringify(link_path));
  }
  assert.ok(await announce(a, { title: 't'.repeat(80), body: `${'b'.repeat(498)}\nc`, link_label: 'l'.repeat(40) }));
  for (const [field, value] of [['title', ''], ['title', 't'.repeat(81)], ['body', ''], ['body', 'b'.repeat(501)], ['link_label', ''], ['link_label', 'l'.repeat(41)]]) {
    await assert.rejects(announce(a, { [field]: value }), new RegExp(`announcements_${field}_check`), `${field} ${value.length}`);
  }
});

test('avisos: borrar la cuenta se lleva los suyos y no frena la purga', async () => {
  const { a, b } = await t.pair();
  await announce(a);
  const kept = await announce(b);
  await t.call(a, `select public.schedule_account_deletion()`);
  await t.admin(`update public.account_deletions set purge_after = now() - interval '1 second' where user_id = $1`, [a]);
  assert.equal((await t.service(`select public.purge_due_account($1) as done`, [a]))[0].done, true);
  assert.equal((await t.admin(`select count(*)::int as n from public.announcements where user_id = $1`, [a]))[0].n, 0);
  assert.ok(await row(kept.id));
});

test('avisos en dos pasos: textos con tope, y desde la app no se escriben', async () => {
  const { a } = await t.pair();
  const full = { confirm_question: 'q'.repeat(200), closing_title: 't'.repeat(80), closing_body: 'b'.repeat(500) };
  const note = await announce(a, full);
  for (const [field, value] of Object.entries(full)) {
    await assert.rejects(announce(a, { [field]: '' }), new RegExp(`announcements_${field}_check`), field);
    await assert.rejects(announce(a, { [field]: `${value}x` }), new RegExp(`announcements_${field}_check`), field);
    for (const set of [`${field} = 'x'`, `${field} = null`, `seen_at = now(), ${field} = null`]) {
      await assert.rejects(affected(a, `update public.announcements set ${set} where id = $1`, [note.id]), DENIED, set);
    }
  }
  const [seen] = await t.call(a, `select confirm_question, closing_title, closing_body from public.announcements where id = $1`, [note.id]);
  assert.deepEqual(seen, full);
  assert.equal(await affected(a, `update public.announcements set seen_at = now() where id = $1`, [note.id]), 1);
});

test('la migración de confirmación solo agrega columnas vacías: filas, permisos y políticas siguen igual', async () => {
  const fresh = await freshDatabase('noticas_announcements_confirm_test');
  const files = migrationFiles();
  const at = files.indexOf(CONFIRM);
  assert.notEqual(at, -1, 'la migración existe');
  try {
    await fresh.apply(files.slice(0, at));
    const x = actors(fresh.db);
    const { a } = await x.pair();
    await x.service(`insert into public.announcements (user_id, title, body, link_path, link_label) values ($1,'Antes','Texto','/playlist','Ver')`, [a]);
    const snapshot = async () => ({
      policies: await x.admin(`select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`),
      grants: await x.admin(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' order by 1, 2, 3`),
      updatable: await x.admin(`select grantee, column_name from information_schema.column_privileges where table_name = 'announcements' and privilege_type = 'UPDATE' and grantee in ('anon','authenticated') order by 1, 2`),
      functions: await x.admin(`select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1, 2`),
    });
    const rows = () => x.admin(`select * from public.announcements`);
    const earlier = { shape: await snapshot(), rows: await rows() };
    await fresh.apply([CONFIRM]);
    assert.deepEqual(await snapshot(), earlier.shape);
    assert.deepEqual(await rows(), earlier.rows.map((r) => ({ ...r, confirm_question: null, closing_title: null, closing_body: null })));
    assert.deepEqual(earlier.shape.updatable, [{ grantee: 'authenticated', column_name: 'seen_at' }]);
  } finally {
    await fresh.db.end();
  }
});

test('la migración de avisos es solo aditiva: nada existente cambia', async () => {
  const fresh = await freshDatabase('noticas_announcements_additive_test');
  // Se busca por nombre (pueden venir otras después): las anteriores y luego ella.
  const files = migrationFiles();
  const at = files.indexOf(MIGRATION);
  assert.notEqual(at, -1, 'la migración existe');
  try {
    await fresh.apply(files.slice(0, at));
    const x = actors(fresh.db);
    const { a, b, space } = await x.pair();
    await x.insertNote(a, space, b, { content: 'De antes' });
    await x.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,'https://youtu.be/dQw4w9WgXcQ')`, [space, a]);

    const snapshot = async () => ({
      columns: await x.admin(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> 'announcements' order by 1, ordinal_position`),
      policies: await x.admin(`select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename <> 'announcements' order by 1, 2`),
      grants: await x.admin(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name <> 'announcements' order by 1, 2, 3`),
      functions: await x.admin(`select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' order by 1, 2`),
      rows: await x.admin(`select (select jsonb_agg(to_jsonb(n)) from public.notes n) as notes, (select jsonb_agg(to_jsonb(d)) from public.dedications d) as dedications, (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p) as profiles`),
    });
    const earlier = await snapshot();
    await fresh.apply([MIGRATION]);
    assert.deepEqual(await snapshot(), earlier);
  } finally {
    await fresh.db.end();
  }
});
