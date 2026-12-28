// A sent note has text or at least one image: the rule under every write path,
// the access rules around image-only notes, and the upgrade of a base in use.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

const MIGRATION = '20261229000000_noticas_solo_imagen.sql';
const EMPTY = /necesita un texto o una imagen/;
let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_image_only_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

let files = 0;
const pathFor = (space, note) => `notes/${space}/${note.id}/${(files += 1)}.png`;
const attachRow = (user, note, path) =>
  t.call(user, `insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'drawing') returning id`, [note.id, path]).then((r) => r[0].id);
/** Uploads the file and attaches it, as the app does. */
const attach = async (user, note) => {
  const path = pathFor(note.space_id, note);
  await t.upload(user, path);
  return { path, id: await attachRow(user, note, path) };
};
const draft = (a, space, b, extra = {}) => t.insertNote(a, space, b, { content: '', status: 'draft', ...extra });
const send = (user, note) => t.call(user, `update public.notes set status = 'sent' where id = $1 returning id`, [note.id]);
const setText = (user, note, text) => t.call(user, `update public.notes set content = $2 where id = $1 returning id`, [note.id, text]);
const detach = (user, id) => t.call(user, `delete from public.note_attachments where id = $1 returning id`, [id]);
const imageOnly = async (a, space, b, extra = {}) => {
  const note = await draft(a, space, b, extra);
  const image = await attach(a, note);
  await send(a, note);
  return { note, image };
};
const stored = async (note) => (await t.admin(`select status, content from public.notes where id = $1`, [note.id]))[0];

test('sin texto ni imagen no se envía: ni directo, ni como borrador, ni con una fila sin archivo', async () => {
  const { a, b, space } = await t.pair();
  await assert.rejects(t.insertNote(a, space, b, { content: '' }), EMPTY);
  await assert.rejects(t.insertNote(a, space, b, { content: '    ' }), EMPTY);
  await assert.rejects(t.insertNote(a, space, b, { content: '', scheduled_at: inHours(24) }), EMPTY);

  const note = await draft(a, space, b);
  await assert.rejects(send(a, note), EMPTY);
  // A row that points to no file is not an image.
  await attachRow(a, note, pathFor(space, note));
  await assert.rejects(send(a, note), EMPTY);
  // Nor is the file of another note.
  const other = await draft(a, space, b);
  await attach(a, other);
  await assert.rejects(send(a, note), EMPTY);
  assert.equal((await stored(note)).status, 'draft');
  // The server (service_role) follows the same rule.
  await assert.rejects(t.service(`update public.notes set status = 'sent' where id = $1`, [note.id]), EMPTY);
});

test('solo imagen: se envía, llega a quien la recibe y a nadie más', async () => {
  const { a, b, space } = await t.pair();
  const outsider = await t.newUser();
  const { note, image } = await imageOnly(a, space, b);
  assert.deepEqual(await stored(note), { status: 'sent', content: '' });
  for (const user of [a, b]) {
    assert.equal((await t.call(user, `select id from public.note_attachments where note_id = $1`, [note.id])).length, 1);
    assert.equal((await t.call(user, `select name from storage.objects where name = $1`, [image.path])).length, 1);
  }
  assert.equal((await t.call(outsider, `select id from public.notes where id = $1`, [note.id])).length, 0);
  assert.equal((await t.call(outsider, `select id from public.note_attachments where note_id = $1`, [note.id])).length, 0);
  assert.equal((await t.call(outsider, `select name from storage.objects where name = $1`, [image.path])).length, 0);
  assert.equal((await detach(outsider, image.id)).length, 0);
  assert.equal((await detach(b, image.id)).length, 0, 'quien recibe no quita nada');
  // Neither the recipient nor anon can touch the text.
  assert.equal((await setText(b, note, 'x')).length, 0);
  await assert.rejects(t.as(null, (c) => c.query(`delete from public.note_attachments`), { role: 'anon' }), /permission denied/);
});

test('solo imagen programada: sellada y sin adjuntos a la vista hasta su hora', async () => {
  const { a, b, space } = await t.pair();
  const { note, image } = await imageOnly(a, space, b, { scheduled_at: inHours(24), note_kind: 'abre_cuando', envelope_title: 'llueva' });
  assert.equal((await t.call(b, `select id from public.notes where id = $1`, [note.id])).length, 0);
  assert.equal((await t.call(b, `select id from public.note_attachments where note_id = $1`, [note.id])).length, 0);
  assert.equal((await t.call(b, `select name from storage.objects where name = $1`, [image.path])).length, 0);
  assert.equal((await t.call(b, `select * from public.sealed_notes($1)`, [space])).length, 1);
});

// The app relies on this to take an image off a draft.
test('a su borrador le quita la imagen quien lo escribe, nadie más', async () => {
  const { a, b, space } = await t.pair();
  const note = await draft(a, space, b);
  const image = await attach(a, note);
  assert.equal((await detach(b, image.id)).length, 0);
  assert.equal((await detach(a, image.id)).length, 1);
  assert.equal((await stored(note)).status, 'draft');
});

test('después de enviada: no se puede quitar la última imagen ni dejarla sin nada', async () => {
  const { a, b, space } = await t.pair();
  const { note, image } = await imageOnly(a, space, b);
  await assert.rejects(detach(a, image.id), EMPTY);
  await assert.rejects(t.service(`delete from public.note_attachments where id = $1`, [image.id]), EMPTY);
  await assert.rejects(t.service(`update public.note_attachments set storage_path = 'notes/x' where id = $1`, [image.id]), EMPTY);
  await assert.rejects(t.call(a, `update public.note_attachments set storage_path = 'x' where id = $1`, [image.id]), /permission denied/);

  // With another real image one can go, but not both, and a fake row does not count.
  const second = await attach(a, note);
  assert.equal((await detach(a, image.id)).length, 1);
  await attachRow(a, note, pathFor(space, note));
  await assert.rejects(detach(a, second.id), EMPTY);
  await assert.rejects(t.call(a, `delete from public.note_attachments where note_id = $1`, [note.id]), EMPTY);

  // With words, the image can go; after that the words cannot.
  await setText(a, note, 'Ahora con palabras');
  assert.equal((await detach(a, second.id)).length, 1);
  await assert.rejects(setText(a, note, ''), EMPTY);
});

test('quitar el texto: solo si queda una imagen', async () => {
  const { a, b, space } = await t.pair();
  const plain = await t.insertNote(a, space, b, { content: 'Solo texto' });
  await assert.rejects(setText(a, plain, ''), EMPTY);
  assert.equal((await stored(plain)).content, 'Solo texto');

  const note = await draft(a, space, b, { content: 'Con foto' });
  await attach(a, note);
  await send(a, note);
  assert.equal((await setText(a, note, '')).length, 1);
  assert.ok((await t.admin(`select edited_at from public.notes where id = $1`, [note.id]))[0].edited_at, 'queda como editada');
});

test('en borrador se puede quitar la imagen; enviada y borrada entera, también', async () => {
  const { a, b, space } = await t.pair();
  const note = await draft(a, space, b);
  const image = await attach(a, note);
  assert.equal((await detach(a, image.id)).length, 1);

  const sent = await imageOnly(a, space, b);
  assert.equal((await t.call(a, `delete from public.notes where id = $1 returning id`, [sent.note.id])).length, 1);
  assert.equal((await t.admin(`select count(*)::int as n from public.note_attachments where note_id = $1`, [sent.note.id]))[0].n, 0);
});

test('borrar la cuenta o el espacio se lleva las noticas de solo imagen sin tropezar', async () => {
  const one = await t.pair();
  await imageOnly(one.a, one.space, one.b);
  await t.admin(`delete from auth.users where id = $1`, [one.a]);
  assert.equal((await t.admin(`select count(*)::int as n from public.notes where space_id = $1`, [one.space]))[0].n, 0);

  const two = await t.pair();
  await imageOnly(two.a, two.space, two.b);
  await t.admin(`delete from public.spaces where id = $1`, [two.space]);
  assert.equal((await t.admin(`select count(*)::int as n from public.notes where space_id = $1`, [two.space]))[0].n, 0);
});

test('en pausa no se envía ni se quita nada', async () => {
  const { a, b, space } = await t.pair();
  const sent = await imageOnly(a, space, b);
  const waiting = await draft(a, space, b);
  await attach(a, waiting);
  await t.call(b, `select public.pause_space($1)`, [space]);
  await assert.rejects(send(a, waiting), /en pausa/);
  assert.equal((await detach(a, sent.image.id)).length, 0);
  await assert.rejects(t.insertNote(a, space, b, { content: '' }), /en pausa/);
});

/** Two writes that each look harmless alone: the second one must be refused. */
async function race(user, first, second) {
  const one = await t.open(user);
  const two = await t.open(user);
  try {
    await one.query(first.sql, first.params);
    const pending = two.query(second.sql, second.params).then(() => 'done', (e) => e);
    await wait(150);
    await one.query('commit');
    const result = await pending;
    assert.match(result.message ?? result, EMPTY);
  } finally {
    await one.query('rollback').catch(() => {});
    await two.query('rollback').catch(() => {});
    one.release();
    two.release();
  }
}
const removal = (id) => ({ sql: `delete from public.note_attachments where id = $1`, params: [id] });
const clearing = (note) => ({ sql: `update public.notes set content = '' where id = $1`, params: [note.id] });

test('a la vez: dos imágenes quitadas juntas, o el texto y la imagen, no dejan la notica vacía', async () => {
  const { a, b, space } = await t.pair();
  const { note, image } = await imageOnly(a, space, b);
  const second = await attach(a, note);
  await race(a, removal(image.id), removal(second.id));

  for (const textFirst of [true, false]) {
    const both = await draft(a, space, b, { content: 'Texto' });
    const only = await attach(a, both);
    await send(a, both);
    const steps = [clearing(both), removal(only.id)];
    await race(a, ...(textFirst ? steps : steps.reverse()));
  }
});

test('actualización: nada cambia en lo guardado, la regla vieja se reemplaza y lo de antes sigue igual', async () => {
  const fresh = await freshDatabase('noticas_image_only_upgrade_test');
  try {
    const u = actors(fresh.db);
    await fresh.apply(migrationFiles().filter((f) => f < MIGRATION));
    const { a, b, space } = await u.pair();
    const text = await u.insertNote(a, space, b, { content: 'De antes' });
    await u.insertNote(b, space, a, { content: 'Programada', scheduled_at: inHours(24) });
    const withImage = await u.insertNote(a, space, b, { content: '', status: 'draft' });
    const path = `notes/${space}/${withImage.id}/antigua.png`;
    await u.upload(a, path);
    await u.call(a, `insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'drawing')`, [withImage.id, path]);

    const snapshot = async () => ({
      notes: await u.admin(`select * from public.notes order by id`),
      attachments: await u.admin(`select * from public.note_attachments order by id`),
      files: await u.admin(`select * from storage.objects order by id`),
      policies: await u.admin(`select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies order by 1,2,3`),
      grants: await u.admin(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' order by 1,2,3`),
      columns: await u.admin(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by 1,2`),
    });
    const constraints = async () => (await u.admin(`select conname from pg_constraint where conrelid = 'public.notes'::regclass order by 1`)).map((r) => r.conname);
    const before_ = await snapshot();
    const rules = await constraints();
    await assert.rejects(u.call(a, `update public.notes set status = 'sent' where id = $1`, [withImage.id]), /notes_sent_has_content/);

    await fresh.apply([MIGRATION]);

    assert.deepEqual(await snapshot(), before_);
    assert.deepEqual(await constraints(), rules.filter((name) => name !== 'notes_sent_has_content'));
    // The deployed app keeps working: text notes are written, edited and read as before.
    await u.insertNote(a, space, b, { content: 'De después' });
    await u.call(a, `update public.notes set content = 'Corregida' where id = $1`, [text.id]);
    assert.equal((await u.call(b, `select content from public.notes where id = $1`, [text.id]))[0].content, 'Corregida');
    await assert.rejects(u.insertNote(a, space, b, { content: '' }), EMPTY);
    assert.equal((await u.call(a, `update public.notes set status = 'sent' where id = $1 returning id`, [withImage.id])).length, 1);
  } finally {
    await fresh.db.end();
  }
});
