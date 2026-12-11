// Topes para cualquier cuenta nueva: avisos push, imágenes, recuerdos, planes y
// reparto de los avisos programados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

const endpoints = JSON.parse(readFileSync(new URL('../../tests/unit/push-endpoints.json', import.meta.url), 'utf8'));
let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_limits_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

const subscribe = (user, endpoint) => t.call(user,
  `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,$2,'k','a')
   on conflict (endpoint) do update set p256dh = excluded.p256dh`, [user, endpoint]);
const subscriptions = async (user) => (await t.admin(`select endpoint from public.push_subscriptions where user_id = $1`, [user])).map((r) => r.endpoint);

test('push: la base solo acepta servicios de push reales, por https y sin puerto', async () => {
  const user = await t.newUser();
  for (const endpoint of endpoints.accepted) await subscribe(user, endpoint);
  for (const endpoint of endpoints.rejected) {
    await assert.rejects(subscribe(user, endpoint), /check constraint/, endpoint);
  }
  assert.equal((await subscriptions(user)).length, endpoints.accepted.length);
  await assert.rejects(t.call(user, `update public.push_subscriptions set endpoint = 'https://evil.example/x'`), /check constraint/);
});

test('push: como mucho 10 dispositivos; renovar uno no expulsa a otro', async () => {
  const user = await t.newUser();
  const url = (i) => `https://fcm.googleapis.com/fcm/send/dispositivo-${i}`;
  for (let i = 1; i <= 12; i++) await subscribe(user, url(i));
  const kept = await subscriptions(user);
  assert.equal(kept.length, 10);
  assert.ok(!kept.includes(url(1)) && !kept.includes(url(2)), 'salen los más antiguos');
  await subscribe(user, url(5));
  assert.deepEqual((await subscriptions(user)).sort(), kept.sort());
  // No se puede usar el tope para borrar los avisos de otra persona.
  const other = await t.newUser();
  await assert.rejects(t.call(other, `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,$2,'k','a')`, [user, url(99)]), /row-level security/);
  assert.equal((await subscriptions(user)).length, 10);
});

const fill = (space, user, count) => t.admin(
  `insert into storage.objects (bucket_id, name, owner_id)
   select 'noticas', 'memories/' || $1::text || '/relleno-' || g || '.jpg', $2::text from generate_series(1, $3::int) g`,
  [space, user, count]);

test('imágenes: 300 por persona, también las que nada usa, y liberando se puede seguir', async () => {
  const { a, b, space } = await t.pair();
  await fill(space, a, 299);
  await t.upload(a, `memories/${space}/la-300.jpg`);
  await assert.rejects(t.upload(a, `memories/${space}/la-301.jpg`), /300 imágenes|row-level security/);
  await assert.rejects(
    t.call(a, `insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $2)`, [`memories/${space}/sin.jpg`, b]),
    /row-level security/, 'tampoco declarando como dueña a otra persona');
  // El tope firme vale aunque la política no se evalúe (así inserta el servicio de Storage).
  await assert.rejects(t.admin(`insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $2)`, [`memories/${space}/admin.jpg`, a]), /300 imágenes/);
  // La otra persona tiene su propio cupo.
  await t.upload(b, `memories/${space}/de-b.jpg`);
  await t.call(a, `delete from storage.objects where name = $1`, [`memories/${space}/la-300.jpg`]);
  await t.upload(a, `memories/${space}/otra.jpg`);
});

test('imágenes: dos subidas a la vez no pasan del tope', async () => {
  const { a, space } = await t.pair();
  await fill(space, a, 299);
  const sql = `insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $2)`;
  const one = await t.open(a);
  const two = await t.open(a);
  try {
    await one.query(sql, [`memories/${space}/uno.jpg`, a]);
    const pending = two.query(sql, [`memories/${space}/dos.jpg`, a]).then(() => null, (e) => e);
    await wait(200);
    await one.query('commit');
    assert.match((await pending)?.message ?? 'sin error', /300 imágenes/);
  } finally {
    await one.query('rollback').catch(() => {});
    await two.query('rollback').catch(() => {});
    one.release(); two.release();
  }
});

test('imágenes: quien sube borra lo que nada usa, nunca lo ajeno ni lo usado por otra persona', async () => {
  const { a, b, space } = await t.pair();
  const outsider = await t.newUser();
  const note = await t.insertNote(a, space, b);
  const remove = (user, name) => t.as(user, async (c) => (await c.query(`delete from storage.objects where name = $1`, [name])).rowCount);

  const orphan = `memories/${space}/huerfana.jpg`;
  await t.upload(a, orphan);
  assert.equal(await remove(b, orphan), 0);
  assert.equal(await remove(outsider, orphan), 0);
  assert.equal(await remove(a, orphan), 1);

  // Un adjunto cuya notica se borró sigue siendo de quien lo subió.
  const attached = `notes/${space}/${note.id}/foto.jpg`;
  await t.upload(a, attached);
  await t.call(a, `insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'photo')`, [note.id, attached]);
  assert.equal(await remove(b, attached), 0);
  await t.call(a, `delete from public.notes where id = $1`, [note.id]);
  assert.equal(await remove(b, attached), 0);
  assert.equal(await remove(a, attached), 1);

  // Una fila antigua de otra persona que apunta a la foto la protege del atajo de huérfanas.
  const used = `memories/${space}/usada.jpg`;
  await t.upload(a, used);
  await t.admin(`insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'Previo',$3)`, [space, b, used]);
  assert.equal(await remove(b, used), 0);
  assert.equal(await remove(a, used), 0);
});

test('recuerdos y planes: tope por espacio', async () => {
  const { a, b, space } = await t.pair();
  await t.admin(`insert into public.memories (space_id, created_by, title) select $1, $2, 'r' || g from generate_series(1, 500) g`, [space, a]);
  await t.admin(`insert into public.plans (space_id, created_by, description) select $1, $2, 'p' || g from generate_series(1, 200) g`, [space, a]);
  await assert.rejects(t.call(b, `insert into public.memories (space_id, created_by, title) values ($1,$2,'x')`, [space, b]), /500 recuerdos/);
  await assert.rejects(t.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'x')`, [space, b]), /200 planes/);
  await t.call(a, `delete from public.plans where space_id = $1 and description = 'p1'`, [space]);
  await t.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'x')`, [space, b]);
});

/** Simula que la fecha de entrega ya pasó, sin que los triggers la recalculen. */
async function passTime(id, hours, mins) {
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(`update public.notes set delivered_at = now() - make_interval(hours => $2, mins => $3) where id = $1`, [id, hours, mins]);
    await c.query('commit');
  } finally {
    c.release();
  }
}

test('avisos programados: una cuenta con muchas no deja sin turno a las demás', async () => {
  const heavy = await t.pair();
  const light = await t.pair();
  await t.admin(`update public.notes set notified_at = now()`);
  // Las de la cuenta pesada vencieron antes.
  for (const [p, count, hoursAgo] of [[heavy, 25, 5], [light, 2, 1]]) {
    for (let i = 0; i < count; i++) {
      const n = await t.insertNote(p.a, p.space, p.b, { scheduled_at: inHours(1) });
      await passTime(n.id, hoursAgo, count - i);
    }
  }
  const due = await t.service(`select * from public.due_scheduled_notes(4)`);
  assert.equal(due.length, 4);
  assert.deepEqual(due.map((r) => r.space_id), [heavy.space, light.space, heavy.space, light.space]);
  assert.equal((await t.service(`select * from public.due_scheduled_notes(200)`)).length, 27);
  await assert.rejects(t.call(heavy.a, `select * from public.due_scheduled_notes(10)`), /permission denied/);
});

test('reacciones: la marca de aviso solo la escribe el servidor', async () => {
  const { a, b, space } = await t.pair();
  const note = await t.insertNote(a, space, b, { reaction_notified_at: inHours(0) });
  assert.equal(note.reaction_notified_at, null);
  await assert.rejects(t.call(a, `update public.notes set reaction_notified_at = null where id = $1`, [note.id]), /permission denied/);
  const claim = () => t.service(`update public.notes set reaction_notified_at = now() where id = $1 and reaction_notified_at is null returning id`, [note.id]);
  assert.equal((await claim()).length, 1);
  await t.call(a, `update public.notes set content = 'Editada' where id = $1`, [note.id]);
  assert.equal((await claim()).length, 0, 'editar no la reinicia');
});
