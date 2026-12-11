// Pausar, ocultar, borrar un espacio y borrar una cuenta.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

let db; let t;
before(async () => {
  const fresh = await freshDatabase('noticas_pause_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

const PAUSED = /en pausa/;
const pause = (user, space) => t.call(user, `select public.pause_space($1)`, [space]);
const resume = async (user, space) => (await t.call(user, `select public.resume_space($1) as still`, [space]))[0].still;
const isPaused = async (space) => (await t.service(`select public.space_is_paused($1) as p`, [space]))[0].p;
const affected = (user, sql, params) => t.as(user, async (c) => (await c.query(sql, params)).rowCount, { commit: true });
const exists = async (table, space) => (await t.admin(`select count(*)::int as n from public.${table} where ${table === 'spaces' ? 'id' : 'space_id'} = $1`, [space]))[0].n;
const request = async (user, space) => (await t.call(user, `select public.request_space_deletion($1) as at`, [space]))[0].at;
const approve = async (user, space) => (await t.call(user, `select public.approve_space_deletion($1) as at`, [space]))[0].at;
const cancel = (user, space) => t.call(user, `select public.cancel_space_deletion($1)`, [space]);
const purgeSpace = async (space) => (await t.service(`select public.purge_due_space($1) as done`, [space]))[0].done;
const overdue = (space) => t.admin(`update public.space_deletions set purge_after = now() - interval '1 second' where space_id = $1`, [space]);
const schedule = async (user) => (await t.call(user, `select public.schedule_account_deletion() as at`))[0].at;
const keepAccount = async (user) => (await t.call(user, `select public.cancel_account_deletion() as done`))[0].done;
const purgeAccount = async (user) => (await t.service(`select public.purge_due_account($1) as done`, [user]))[0].done;
const accountOverdue = (user) => t.admin(`update public.account_deletions set purge_after = now() - interval '1 second' where user_id = $1`, [user]);
/** ¿Faltan 7 días? Con un margen: el reloj de Node y el de Postgres no marcan igual. */
const aWeekAway = (date) => Math.abs((date.getTime() - Date.now()) / 86400e3 - 7) < 0.01;
const queued = async () => (await t.admin(`select prefix from public.storage_purges`)).map((r) => r.prefix);

/** Una pareja con un poco de todo. */
async function busyPair() {
  const p = await t.pair();
  const { a, b, space } = p;
  const note = await t.insertNote(a, space, b);
  const reply = await t.insertNote(b, space, a, { parent_note_id: note.id });
  const draft = await t.insertNote(a, space, b, { status: 'draft' });
  const photo = `memories/${space}/foto.jpg`;
  await t.upload(a, photo);
  const memory = (await t.call(a, `insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'Paseo',$3) returning id`, [space, a, photo]))[0];
  const plan = (await t.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Cine') returning id`, [space, b]))[0];
  const voucher = (await t.call(a, `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'Café') returning id`, [space, a, b]))[0];
  await t.call(b, `insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'beso')`, [note.id, b]);
  const attachment = `notes/${space}/${note.id}/dibujo.png`;
  await t.upload(a, attachment);
  await t.call(a, `insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'drawing')`, [note.id, attachment]);
  return { ...p, note, reply, draft, photo, memory, plan, voucher, attachment };
}

test('pausa: no se crea, envía, cambia ni borra nada; todo se sigue leyendo', async () => {
  const x = await busyPair();
  const { a, b, space } = x;
  await pause(b, space);

  for (const user of [a, b]) {
    const other = user === a ? b : a;
    await assert.rejects(t.insertNote(user, space, other), PAUSED);
    await assert.rejects(t.insertNote(user, space, other, { status: 'draft' }), PAUSED);
    await assert.rejects(t.call(user, `insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [space, user, other]), PAUSED);
    await assert.rejects(t.call(user, `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'x')`, [space, user, other]), PAUSED);
    await assert.rejects(t.call(user, `insert into public.memories (space_id, created_by, title) values ($1,$2,'x')`, [space, user]), PAUSED);
    await assert.rejects(t.call(user, `insert into public.plans (space_id, created_by, description) values ($1,$2,'x')`, [space, user]), PAUSED);
    await assert.rejects(t.upload(user, `memories/${space}/nueva-${user}.jpg`), /row-level security/);
  }
  await assert.rejects(t.call(a, `update public.notes set content = 'x' where id = $1`, [x.note.id]), PAUSED);
  await assert.rejects(t.call(a, `update public.notes set status = 'sent' where id = $1`, [x.draft.id]), PAUSED);
  await assert.rejects(t.call(b, `update public.note_reactions set reaction_type = 'abrazo' where note_id = $1`, [x.note.id]), PAUSED);
  await assert.rejects(t.call(a, `insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'beso')`, [x.reply.id, a]), PAUSED);
  await assert.rejects(t.call(b, `update public.vouchers set status = 'usado' where id = $1`, [x.voucher.id]), PAUSED);
  await assert.rejects(t.call(a, `update public.memories set title = 'x' where id = $1`, [x.memory.id]), PAUSED);
  await assert.rejects(t.call(a, `update public.plans set status = 'hecho' where id = $1`, [x.plan.id]), PAUSED);

  const kept = [
    [a, `delete from public.notes where id = $1`, [x.note.id]],
    [b, `delete from public.note_reactions where note_id = $1`, [x.note.id]],
    [a, `delete from public.memories where id = $1`, [x.memory.id]],
    [b, `delete from public.plans where id = $1`, [x.plan.id]],
    [a, `delete from public.vouchers where id = $1`, [x.voucher.id]],
    [a, `delete from public.note_attachments where note_id = $1`, [x.note.id]],
    [a, `delete from storage.objects where name = $1`, [x.photo]],
    [a, `delete from storage.objects where name = $1`, [x.attachment]],
    [a, `update public.spaces set name = 'x' where id = $1`, [space]],
  ];
  for (const [user, sql, params] of kept) assert.equal(await affected(user, sql, params), 0, sql);

  // Leer, marcar como leída y guardar en favoritas es privado y sigue funcionando.
  assert.equal((await t.call(b, `select 1 from public.notes where id = $1`, [x.note.id])).length, 1);
  assert.equal((await t.call(b, `select 1 from storage.objects where name = $1`, [x.photo])).length, 1);
  await t.call(b, `insert into public.favorites (note_id, user_id) values ($1,$2)`, [x.note.id, b]);
  await t.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [x.note.id, b]);
  assert.equal((await t.call(a, `select public.export_my_data($1) as d`, [space]))[0].d.memories.length, 1);
});

test('pausa: lo programado vuelve a borradores y no se entrega ni al volver', async () => {
  const { a, b, space } = await t.pair();
  const when = inHours(2);
  const note = await t.insertNote(a, space, b, { scheduled_at: when, content: 'Sorpresa' });
  await pause(b, space);

  const held = (await t.admin(`select status, delivered_at, scheduled_at from public.notes where id = $1`, [note.id]))[0];
  assert.equal(held.status, 'draft');
  assert.equal(held.delivered_at, null);
  assert.equal(held.scheduled_at.toISOString(), when, 'conserva la fecha elegida');
  assert.equal((await t.call(b, `select * from public.sealed_notes($1)`, [space])).length, 0);
  assert.equal((await t.call(b, `select 1 from public.notes where id = $1`, [note.id])).length, 0);
  assert.equal((await t.service(`select * from public.due_scheduled_notes(500)`)).filter((r) => r.space_id === space).length, 0);

  await resume(b, space);
  assert.equal((await t.call(b, `select 1 from public.notes where id = $1`, [note.id])).length, 0, 'nada sale solo');
  await t.call(a, `update public.notes set status = 'sent', scheduled_at = null where id = $1`, [note.id]);
  assert.equal((await t.call(b, `select 1 from public.notes where id = $1`, [note.id])).length, 1);
  // Fuera de la pausa, una enviada sigue sin poder volver a borrador.
  await assert.rejects(t.call(a, `update public.notes set status = 'draft' where id = $1`, [note.id]), /borrador/);
});

test('pausa: cada quien quita solo la suya', async () => {
  const { a, b, space } = await t.pair();
  const outsider = await t.newUser();
  await pause(a, space);
  assert.equal(await resume(b, space), true, 'la otra persona no la quita');
  assert.equal(await isPaused(space), true);
  await pause(b, space);
  await pause(b, space);
  assert.equal(await resume(a, space), true);
  assert.equal(await resume(b, space), false);
  await t.insertNote(a, space, b);

  await assert.rejects(pause(outsider, space), /No haces parte/);
  await pause(a, space);
  await assert.rejects(resume(outsider, space), /No haces parte/);
  for (const sql of [
    `delete from public.space_pauses`,
    `insert into public.space_pauses (space_id, user_id) values ('${space}','${b}')`,
    `update public.space_pauses set user_id = '${b}'`,
  ]) await assert.rejects(t.call(b, sql), /permission denied/);
  assert.equal((await t.call(outsider, `select * from public.space_pauses`)).length, 0);
  await assert.rejects(t.call(b, `select public.space_is_paused($1)`, [space]), /permission denied/);
});

test('pausa: una escritura simultánea espera y la ve', async () => {
  const { a, b, space } = await t.pair();
  const pausing = await t.open(b);
  const writing = await t.open(a);
  try {
    await pausing.query(`select public.pause_space($1)`, [space]);
    const pending = writing.query(
      `insert into public.notes (space_id, author_id, recipient_id, content, status) values ($1,$2,$3,'x','sent')`, [space, a, b],
    ).then(() => null, (e) => e);
    await wait(200);
    await pausing.query('commit');
    assert.match((await pending)?.message ?? 'sin error', PAUSED);
  } finally {
    await pausing.query('rollback').catch(() => {});
    await writing.query('rollback').catch(() => {});
    pausing.release(); writing.release();
  }
});

test('pausa: sin invitaciones nuevas ni altas con las que ya existían', async () => {
  const host = await t.newUser();
  const guest = await t.newUser();
  const space = await t.createSpace(host);
  const { code } = await t.invite(host, space);
  await pause(host, space);
  assert.equal((await t.preview(guest, code)).status, 'invalid');
  await assert.rejects(t.accept(guest, code), PAUSED);
  await assert.rejects(t.invite(host, space), PAUSED);
  await resume(host, space);
  await t.accept(guest, code);
});

test('ocultar: solo en pausa, solo para uno, y sin quitar la pausa', async () => {
  const { a, b, space } = await t.pair();
  const hidden = (user) => t.call(user, `select space_id from public.space_hidden`).then((r) => r.map((x) => x.space_id));
  await assert.rejects(t.call(a, `select public.hide_space($1)`, [space]), /Solo se puede ocultar/);
  await pause(a, space);
  await t.call(a, `select public.hide_space($1)`, [space]);
  assert.deepEqual(await hidden(a), [space]);
  assert.deepEqual(await hidden(b), []);
  assert.equal(await isPaused(space), true);
  await t.call(a, `select public.unhide_space($1)`, [space]);
  assert.deepEqual(await hidden(a), []);
  assert.equal(await isPaused(space), true);
  await t.call(b, `select public.hide_space($1)`, [space]);
  await resume(a, space);
  assert.deepEqual(await hidden(b), [], 'un espacio que vuelve reaparece');
});

test('borrar un espacio de dos: nadie solo; la otra persona aprueba y hay 7 días', async () => {
  const x = await busyPair();
  const { a, b, space } = x;
  assert.equal(await request(a, space), null);
  assert.equal(await request(a, space), null, 'pedirlo dos veces no aprueba nada');
  await assert.rejects(approve(a, space), /otra persona/);
  assert.equal(await purgeSpace(space), false);
  // Ni con una fecha vencida y sin aprobación.
  await overdue(space);
  assert.equal(await purgeSpace(space), false);
  assert.equal(await exists('spaces', space), 1);
  await t.admin(`update public.space_deletions set purge_after = null where space_id = $1`, [space]);

  const at = await approve(b, space);
  assert.ok(aWeekAway(at));
  assert.equal(await purgeSpace(space), false, 'antes de la fecha no se borra');
  assert.equal(await request(b, space).then((d) => d.getTime()), at.getTime(), 'la fecha no se mueve');
  await overdue(space);
  assert.equal(await purgeSpace(space), true);
  assert.equal(await purgeSpace(space), false, 'repetir no hace nada');
  for (const table of ['spaces', 'space_members', 'notes', 'memories', 'plans', 'vouchers', 'space_deletions']) {
    assert.equal(await exists(table, space), 0, table);
  }
  const prefixes = await queued();
  assert.ok(prefixes.includes(`notes/${space}`) && prefixes.includes(`memories/${space}`), 'los archivos quedan anotados');
});

test('borrar un espacio: cualquiera cancela y nadie de fuera interviene', async () => {
  const { a, b, space } = await t.pair();
  const outsider = await t.newUser();
  await assert.rejects(request(outsider, space), /No haces parte/);
  await request(a, space);
  await assert.rejects(approve(outsider, space), /No haces parte/);
  await assert.rejects(cancel(outsider, space), /No haces parte/);
  await approve(b, space);
  await cancel(a, space);
  assert.equal(await purgeSpace(space), false);
  await request(b, space);
  await approve(a, space);
  await cancel(a, space);
  await assert.rejects(cancel(a, space), /No hay ningún borrado/);
  for (const sql of [
    `insert into public.space_deletions (space_id, requested_by, approved_by, purge_after) values ('${space}','${a}','${a}', now())`,
    `update public.space_deletions set purge_after = now()`,
    `delete from public.space_deletions`,
    `select public.purge_due_space('${space}')`,
    `select public.purge_due_account('${b}')`,
    `select * from public.storage_purges`,
  ]) await assert.rejects(t.call(a, sql), /permission denied/, sql);
});

test('borrar un espacio de una persona: sola, con 7 días y sin que entre nadie', async () => {
  const host = await t.newUser();
  const guest = await t.newUser();
  const space = await t.createSpace(host);
  const { code } = await t.invite(host, space);
  const at = await request(host, space);
  assert.ok(aWeekAway(at));
  assert.equal((await t.preview(guest, code)).status, 'invalid');
  await assert.rejects(t.accept(guest, code), /ya no sirve|borrado pendiente/);
  await assert.rejects(t.invite(host, space), /borrado pendiente/);
  assert.equal(await purgeSpace(space), false);
  await overdue(space);
  assert.equal(await purgeSpace(space), true);
});

test('borrar un espacio: quien cancela y la purga no se pisan', async () => {
  for (const first of ['cancel', 'purge']) {
    const { a, b, space } = await t.pair();
    await request(a, space);
    await approve(b, space);
    await overdue(space);
    const user = await t.open(a);
    const server = await t.open(null, 'service_role');
    const run = {
      cancel: () => user.query(`select public.cancel_space_deletion($1)`, [space]),
      purge: () => server.query(`select public.purge_due_space($1) as done`, [space]),
    };
    try {
      const second = first === 'cancel' ? 'purge' : 'cancel';
      await run[first]();
      const pending = run[second]().then((r) => r, (e) => e);
      await wait(200);
      await (first === 'cancel' ? user : server).query('commit');
      const result = await pending;
      await (first === 'cancel' ? server : user).query(result instanceof Error ? 'rollback' : 'commit');
      if (first === 'cancel') {
        assert.equal(result.rows[0].done, false);
        assert.equal(await exists('spaces', space), 1);
      } else {
        assert.match(result.message, /No hay ningún borrado|No haces parte/);
        assert.equal(await exists('spaces', space), 0);
      }
    } finally {
      await user.query('rollback').catch(() => {});
      await server.query('rollback').catch(() => {});
      user.release(); server.release();
    }
  }
});

test('borrar la cuenta: 7 días, espacios en pausa y se puede cancelar', async () => {
  const { a, b, space } = await t.pair();
  const note = await t.insertNote(b, space, a, { scheduled_at: inHours(3) });
  const solo = await t.createSpace(a);
  const at = await schedule(a);
  assert.ok(aWeekAway(at));
  assert.equal((await schedule(a)).getTime(), at.getTime(), 'pedirlo otra vez no corre la fecha');
  assert.equal(await isPaused(space), true);
  assert.equal(await isPaused(solo), true);
  assert.equal((await t.admin(`select status from public.notes where id = $1`, [note.id]))[0].status, 'draft');
  await assert.rejects(t.insertNote(b, space, a), PAUSED);
  await assert.rejects(t.createSpace(a), /por borrarse/);
  const host = await t.newUser();
  const other = await t.createSpace(host);
  await assert.rejects(t.accept(a, (await t.invite(host, other)).code), /por borrarse/);
  assert.equal((await t.call(b, `select user_id from public.account_deletions`)).length, 1, 'la otra persona lo ve');
  assert.equal((await t.call(host, `select user_id from public.account_deletions`)).length, 0);
  assert.equal(await keepAccount(b), false, 'nadie cancela por otra persona');
  assert.equal(await purgeAccount(a), false, 'antes de la fecha no se borra');

  assert.equal(await keepAccount(a), true);
  assert.equal(await isPaused(space), false);
  await accountOverdue(a);
  assert.equal(await purgeAccount(a), false);
  await t.insertNote(b, space, a);
});

test('borrar la cuenta: al vencer se va lo suyo y las noticas que le escribieron; quedan recuerdos y planes', async () => {
  const x = await busyPair();
  const { a, b, space } = x;
  const solo = await t.createSpace(a);
  await schedule(a);
  await accountOverdue(a);
  assert.equal(await purgeAccount(a), true);
  assert.equal(await purgeAccount(a), false);

  assert.equal((await t.admin(`select 1 from auth.users where id = $1`, [a])).length, 0);
  assert.equal(await exists('notes', space), 0, 'también las que le escribió la otra persona');
  assert.equal(await exists('vouchers', space), 0);
  assert.equal(await exists('memories', space), 1);
  assert.equal(await exists('plans', space), 1);
  assert.equal(await exists('spaces', space), 1);
  assert.equal(await exists('spaces', solo), 0, 'un espacio sin nadie se borra');
  assert.equal(await isPaused(space), false);
  const prefixes = await queued();
  assert.ok(prefixes.includes(`notes/${space}/${x.note.id}`));
  assert.ok(prefixes.includes(`memories/${solo}`));
  assert.ok(!prefixes.includes(`memories/${space}`), 'las fotos de los recuerdos que quedan no se tocan');
  assert.equal((await t.call(b, `select 1 from storage.objects where name = $1`, [x.photo])).length, 1);
});

test('borrar la cuenta: cancelar a la vez que la purga gana si llega primero', async () => {
  const user = await t.newUser();
  await schedule(user);
  await accountOverdue(user);
  const own = await t.open(user);
  const server = await t.open(null, 'service_role');
  try {
    await own.query(`select public.cancel_account_deletion()`);
    const pending = server.query(`select public.purge_due_account($1) as done`, [user]);
    await wait(200);
    await own.query('commit');
    assert.equal((await pending).rows[0].done, false);
    await server.query('commit');
  } finally {
    await own.query('rollback').catch(() => {});
    await server.query('rollback').catch(() => {});
    own.release(); server.release();
  }
  assert.equal((await t.admin(`select 1 from auth.users where id = $1`, [user])).length, 1);
});

test('borrado aprobado: si quien lo pidió borra su cuenta, el consentimiento de la otra persona sigue', async () => {
  const { a, b, space } = await t.pair();
  await request(a, space);
  await approve(b, space);
  await schedule(a);
  await accountOverdue(a);
  await purgeAccount(a);
  await overdue(space);
  assert.equal(await purgeSpace(space), true);
});
