// Efecto al abrir y lo que «Descargar mis datos» no adelanta.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_opening_test');
  db = fresh.db;
  await fresh.apply(migrationFiles());
  t = actors(db);
});
after(async () => { await db?.end(); });

const edit = (user, id, set) => t.call(user, `update public.notes set ${set} where id = $1 returning *`, [id]).then((r) => r[0]);

test('efecto: «ninguno» por defecto, solo los de la lista', async () => {
  const { a, b, space } = await t.pair();
  assert.equal((await t.insertNote(a, space, b)).opening_effect, 'ninguno');
  for (const effect of ['confeti', 'escarcha', 'petalos']) {
    assert.equal((await t.insertNote(a, space, b, { opening_effect: effect })).opening_effect, effect);
  }
  await assert.rejects(t.insertNote(a, space, b, { opening_effect: 'fuegos' }), /notes_opening_effect_check/);
});

test('efecto: se cambia en un borrador o algo sellado; entregada ya no', async () => {
  const { a, b, space } = await t.pair();
  const draft = await t.insertNote(a, space, b, { status: 'draft' });
  assert.equal((await edit(a, draft.id, `opening_effect = 'confeti'`)).opening_effect, 'confeti');
  const scheduled = await t.insertNote(a, space, b, { scheduled_at: inHours(1) });
  assert.equal((await edit(a, scheduled.id, `opening_effect = 'petalos'`)).opening_effect, 'petalos');

  const delivered = await t.insertNote(a, space, b, { opening_effect: 'escarcha' });
  const locked = /solo permite cambiar su texto y su canción/;
  await assert.rejects(edit(a, delivered.id, `opening_effect = 'confeti'`), locked);
  await assert.rejects(edit(a, delivered.id, `content = 'ok', opening_effect = 'ninguno'`), locked, 'ni mezclado con un cambio de texto');
  assert.equal((await edit(a, delivered.id, `content = 'El texto sí'`)).opening_effect, 'escarcha');
  // Quien la recibe no puede tocarlo.
  assert.equal(await edit(b, delivered.id, `opening_effect = 'confeti'`), undefined);
});

test('sellada: llega sola a su hora y antes no existe para quien la recibe', async () => {
  const { a, b, space } = await t.pair();
  const soon = await t.insertNote(a, space, b, { scheduled_at: new Date(Date.now() + 1500).toISOString(), opening_effect: 'confeti' });
  assert.equal((await t.call(b, `select * from public.notes where id = $1`, [soon.id])).length, 0);
  await assert.rejects(t.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [soon.id, b]), /row-level security/);
  await wait(1800);
  assert.equal((await t.call(b, `select opening_effect from public.notes where id = $1`, [soon.id]))[0].opening_effect, 'confeti');
});

test('exportar: lo recibido sin abrir sale sin texto, enlace ni firma; abierto, completo', async () => {
  const { a, b, space } = await t.pair();
  await t.call(a, `update public.profiles set signature_path = 'M0 0 L 1 1' where id = $1`, [a]);
  const note = await t.insertNote(a, space, b, { content: 'Secreto', music_url: 'https://ejemplo.test/x' });
  const received = async () => (await t.call(b, `select public.export_my_data($1) as d`, [space]))[0].d.notes_received
    .find((n) => n.id === note.id);

  const closed = await received();
  assert.equal(closed.id, note.id);
  for (const key of ['content', 'music_url', 'signature_path']) assert.equal(key in closed, false, key);
  // Quien la escribió la descarga completa.
  const mine = (await t.call(a, `select public.export_my_data($1) as d`, [space]))[0].d.notes_written.find((n) => n.id === note.id);
  assert.equal(mine.content, 'Secreto');

  await t.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, b]);
  const opened = await received();
  assert.deepEqual([opened.content, opened.music_url, opened.signature_path], ['Secreto', 'https://ejemplo.test/x', 'M0 0 L 1 1']);
});

test('abrir: en un espacio en pausa la lectura sí se guarda', async () => {
  const { a, b, space } = await t.pair();
  const note = await t.insertNote(a, space, b);
  await t.call(a, `select public.pause_space($1)`, [space]);
  await t.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, b]);
  assert.equal((await t.call(b, `select 1 from public.note_reads where note_id = $1`, [note.id])).length, 1);
});
