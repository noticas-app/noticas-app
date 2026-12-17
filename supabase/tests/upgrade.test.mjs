// Actualización de una base en uso: las tres primeras migraciones (las que ya
// están en producción), datos de una pareja, y después las nuevas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, inHours, migrationFiles } from './helpers.mjs';

const IN_PRODUCTION = ['20261210000000_noticas.sql', '20261211000000_papeleria.sql', '20261212000000_permisos_api.sql'];
const ONE = '00000000-0000-4000-8000-0000000000f1';
const TWO = '00000000-0000-4000-8000-0000000000f2';
let db; let t; let apply; let space; let note; let sealed;
let before_;

const counts = async () => (await t.admin(`select
  (select count(*) from public.notes)::int as notes, (select count(*) from public.memories)::int as memories,
  (select count(*) from public.space_members)::int as members, (select count(*) from storage.objects)::int as files,
  (select count(*) from public.push_subscriptions)::int as subscriptions, (select count(*) from public.plans)::int as plans`))[0];

before(async () => {
  const fresh = await freshDatabase('noticas_upgrade_test');
  ({ db, apply } = fresh);
  assert.deepEqual(migrationFiles().slice(0, 3), IN_PRODUCTION);
  await apply(IN_PRODUCTION);
  t = actors(db);

  await t.admin(`insert into auth.users (id, email, raw_user_meta_data) values
    ($1,'uno@example.test','{"display_name":"Uno"}'), ($2,'dos@example.test','{"display_name":"Dos"}')`, [ONE, TWO]);
  space = (await t.admin(`insert into public.spaces (created_by) values ($1) returning id`, [ONE]))[0].id;
  await t.admin(`insert into public.space_members (space_id, user_id) values ($1,$2),($1,$3)`, [space, ONE, TWO]);
  note = await t.insertNote(ONE, space, TWO, { content: 'De antes' });
  sealed = await t.insertNote(TWO, space, ONE, { content: 'Programada de antes', scheduled_at: inHours(24) });
  const photo = `memories/${space}/antigua.jpg`;
  await t.upload(ONE, photo);
  await t.call(ONE, `insert into public.memories (space_id, created_by, note_id, title, photo_path) values ($1,$2,$3,'Con foto',$4)`, [space, ONE, note.id, photo]);
  await t.call(TWO, `insert into public.plans (space_id, created_by, description) values ($1,$2,'De antes')`, [space, TWO]);
  // Una suscripción que la regla nueva ya no aceptaría.
  await t.call(ONE, `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,'https://push.example.test/vieja','k','a')`, [ONE]);

  // Una lectura hecha antes de que existiera el visto.
  await t.call(TWO, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, TWO]);

  before_ = await counts();
  await apply(migrationFiles().slice(3));
});
after(async () => { await db?.end(); });

test('actualización: los perfiles comparten lecturas, nada figura editado y las lecturas viejas quedan compartidas', async () => {
  const profiles = await t.admin(`select id, share_reads from public.profiles order by id`);
  assert.equal(profiles.length, 2);
  assert.ok(profiles.every((p) => p.share_reads === true), 'por defecto se comparte');
  assert.equal((await t.admin(`select count(*)::int as n from public.notes where edited_at is not null`))[0].n, 0);
  assert.equal((await t.admin(`select count(*)::int as n from public.notes where opening_effect <> 'ninguno'`))[0].n, 0, 'lo de antes no gana efectos');
  const reads = await t.admin(`select shared from public.note_reads`);
  assert.deepEqual(reads, [{ shared: true }], 'las lecturas anteriores quedan marcadas como compartidas');
  // Con eso, quien escribió la notica ya ve que la abrieron.
  assert.deepEqual((await t.call(ONE, `select note_id from public.note_read_status($1::uuid[])`, [[note.id]])).map((r) => r.note_id), [note.id]);
});

test('actualización: no se pierde nada y la pareja queda marcada como pareja', async () => {
  assert.deepEqual(await counts(), before_);
  const row = (await t.admin(`select kind, paired_at from public.spaces where id = $1`, [space]))[0];
  assert.equal(row.kind, 'pareja');
  assert.ok(row.paired_at);
});

test('actualización: cada quien sigue viendo lo suyo, con las llamadas de la app anterior', async () => {
  assert.deepEqual((await t.call(TWO, `select content from public.notes where id = $1`, [note.id])).map((r) => r.content), ['De antes']);
  assert.equal((await t.call(ONE, `select * from public.notes where id = $1`, [sealed.id])).length, 0, 'sigue sellada');
  assert.equal((await t.call(ONE, `select * from public.sealed_notes()`)).length, 1);
  assert.equal((await t.call(TWO, `select name from storage.objects where name = $1`, [`memories/${space}/antigua.jpg`])).length, 1);
  assert.equal((await t.call(ONE, `select public.export_my_data() as d`))[0].d.notes_written.length, 1);
  await t.insertNote(TWO, space, ONE, { content: 'De después' });
  await assert.rejects(t.call(ONE, `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,'https://push.example.test/nueva','k','a')`, [ONE]), /check constraint/);
});

test('un espacio que ya fue de dos y quedó con una persona no admite a nadie, ni forzando la invitación', async () => {
  const guest = await t.newUser();
  await t.admin(`delete from auth.users where id = $1`, [TWO]);
  assert.equal((await t.admin(`select count(*)::int as n from public.space_members where space_id = $1`, [space]))[0].n, 1);
  await assert.rejects(t.invite(ONE, space), /ya no admite/);
  await t.admin(`insert into public.space_invitations (space_id, created_by, code_hash, expires_at)
    values ($1,$2, sha256(convert_to('ABCDEFGHJKLM','UTF8')), now() + interval '1 day')`, [space, ONE]);
  assert.equal((await t.preview(guest, 'ABCDEFGHJKLM')).status, 'invalid');
  await assert.rejects(t.accept(guest, 'ABCDEFGHJKLM'), /ya no sirve/);
});
