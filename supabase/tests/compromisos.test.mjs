// «Compromisos» contra PostgreSQL: nadie cambia ni borra lo firmado, la firma la
// pone el servidor sobre el texto que se leyó y los ciclos de vida siguen
// funcionando.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

const COMPROMISOS = '20261224000000_compromisos.sql';
const NOSOTROS = '20261224000001_nosotros.sql';
const SEALED = /ya está firmado: no se puede cambiar ni borrar/;
const PAUSED = /Este espacio está en pausa/;
const DENIED = /permission denied/;

let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_commitments_test');
  ({ db } = fresh);
  await fresh.apply(migrationFiles());
  t = actors(db);
});
after(async () => { await db?.end(); });

const propose = async (user, space, title = 'Hablar antes de dormir', detail = null) =>
  (await t.call(user, `select public.propose_commitment($1,$2,$3) as id`, [space, title, detail]))[0].id;
/** `seen`: la versión y el último pedido de cambio que tenía a la vista quien edita. */
const edit = (user, id, title, seen = {}) =>
  t.call(user, `select public.edit_commitment($1,$2,$3,$4) as revision`, [id, seen.revision ?? 1, seen.request ?? 0, title]);
const withdraw = (user, id) => t.call(user, `select public.withdraw_commitment($1)`, [id]);
const ask = (user, id, revision, message = 'Cambiemos la hora') => t.call(user, `select public.request_commitment_change($1,$2,$3)`, [id, revision, message]);
const sign = (user, id, revision = 1) => t.call(user, `select public.sign_commitment($1,$2) as at`, [id, revision]);
const row = async (id) => (await t.admin(`select * from public.commitments where id = $1`, [id]))[0];
const read = (user, space) => t.call(user, `select * from public.commitments where space_id = $1 order by created_at`, [space]);

/** Pareja con un compromiso firmado (de a, firmado por b) y uno pendiente de cada quien. */
async function withData() {
  const p = await t.pair();
  const sealed = await propose(p.a, p.space, 'Decirnos la verdad');
  await sign(p.b, sealed);
  const pendingA = await propose(p.a, p.space, 'Pendiente de A');
  const pendingB = await propose(p.b, p.space, 'Pendiente de B');
  return { ...p, sealed, pendingA, pendingB };
}

const purgeSpace = async (a, b, space) => {
  await t.call(a, `select public.request_space_deletion($1)`, [space]);
  await t.call(b, `select public.approve_space_deletion($1)`, [space]);
  await t.admin(`update public.space_deletions set purge_after = now() - interval '1 minute' where space_id = $1`, [space]);
  return (await t.service(`select public.purge_due_space($1) as done`, [space]))[0].done;
};
const purgeAccount = async (user) => {
  await t.call(user, `select public.schedule_account_deletion()`);
  await t.admin(`update public.account_deletions set purge_after = now() - interval '1 minute' where user_id = $1`, [user]);
  return (await t.service(`select public.purge_due_account($1) as done`, [user]))[0].done;
};

// ---------------------------------------------------------------- Quién ve y quién escribe

test('se proponen y las dos personas los leen; nadie de fuera, y anon no tiene nada', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const id = await propose(a, space, '  Cenar sin celulares  ', '  Los domingos.  ');
  for (const who of [a, b]) {
    const [c] = await read(who, space);
    assert.equal(c.id, id);
    assert.equal(c.title, 'Cenar sin celulares');
    assert.equal(c.detail, 'Los domingos.');
    assert.equal(c.proposed_by, a);
    assert.equal(c.revision, 1);
    assert.equal(c.signed_at, null);
    assert.equal(c.signed_by, null);
  }
  assert.deepEqual(await read(other.a, space), []);
  const anon = (sql, params) => t.as(null, async (c) => (await c.query(sql, params)).rows, { role: 'anon' });
  for (const sql of [
    `select * from public.commitments`,
    `select public.propose_commitment('${space}','x')`,
    `select public.sign_commitment('${id}',1)`,
    `select public.edit_commitment('${id}',1,0,'x')`,
    `select public.withdraw_commitment('${id}')`,
    `select public.request_commitment_change('${id}',1,'x')`,
  ]) await assert.rejects(anon(sql), DENIED, sql);
});

test('nadie escribe la tabla directo: ni proponer, ni firmar, ni fechar, ni borrar', async () => {
  const { a, b, space } = await t.pair();
  const outsider = (await t.pair()).a;
  const id = await propose(a, space);
  for (const who of [a, b, outsider]) {
    for (const [sql, params] of [
      [`insert into public.commitments (space_id, proposed_by, signed_by, title, signed_at, proposer_name, signer_name)
        values ($1,$2,$3,'Falso', now() - interval '1 year','A','B')`, [space, a, b]],
      [`update public.commitments set signed_by = $2, signed_at = now(), proposer_name = 'A', signer_name = 'B' where id = $1`, [id, b]],
      [`update public.commitments set title = 'Otro' where id = $1`, [id]],
      [`delete from public.commitments where id = $1`, [id]],
    ]) await assert.rejects(t.call(who, sql, params), DENIED, sql);
  }
  for (const sql of [
    `select public.commitment_space_open('${space}', false)`,
    `select public.lock_commitment('${id}', false)`,
  ]) await assert.rejects(t.call(a, sql), DENIED, sql);
  assert.equal((await row(id)).signed_at, null);
});

test('alguien de otro espacio no puede proponer aquí ni tocar nada', async () => {
  const { a, space } = await t.pair();
  const outsider = (await t.pair()).a;
  const id = await propose(a, space);
  await assert.rejects(propose(outsider, space), /No haces parte/);
  await assert.rejects(sign(outsider, id), /ya no existe/);
  await assert.rejects(edit(outsider, id, 'Mío'), /ya no existe/);
  await assert.rejects(withdraw(outsider, id), /ya no existe/);
  await assert.rejects(ask(outsider, id, 1), /ya no existe/);
});

test('mientras está pendiente: solo quien propuso edita o retira; solo la otra persona firma o pide cambios', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space);
  await assert.rejects(edit(b, id, 'Cambiado por B'), /Solo quien lo propuso/);
  await assert.rejects(withdraw(b, id), /Solo quien lo propuso/);
  await assert.rejects(sign(a, id), /La firma es de la otra persona/);
  await assert.rejects(ask(a, id, 1), /El cambio lo pide la otra persona/);

  await ask(b, id, 1, '  ¿Antes de las diez?  ');
  assert.equal((await read(a, space))[0].change_request, '¿Antes de las diez?');
  assert.equal((await row(id)).revision, 1, 'un pedido no cambia el texto: se puede firmar el mismo');
  assert.equal((await edit(a, id, 'Hablar antes de las diez', { request: 1 }))[0].revision, 2);
  const changed = await row(id);
  assert.equal(changed.change_request, null, 'al editar se atiende el pedido');
  assert.equal(changed.title, 'Hablar antes de las diez');

  await withdraw(a, id);
  assert.equal(await row(id), undefined);
  await assert.rejects(sign(b, id), /ya no existe/);
});

test('editar exige haber visto el texto actual y el último pedido de cambio', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space, 'Original');

  // La pareja pide un cambio con el formulario de quien propuso ya abierto.
  await ask(b, id, 1, 'Sin celulares');
  await assert.rejects(edit(a, id, 'Guardado a ciegas'), /Te pidieron un cambio mientras editabas/);
  assert.deepEqual([(await row(id)).title, (await row(id)).change_request], ['Original', 'Sin celulares']);

  // Un segundo pedido también cuenta.
  await ask(b, id, 1, 'Mejor sin televisor');
  await assert.rejects(edit(a, id, 'Guardado a ciegas', { request: 1 }), /Te pidieron un cambio/);
  await edit(a, id, 'Sin pantallas', { request: 2 });

  // Desde otro teléfono con el texto viejo.
  await assert.rejects(edit(a, id, 'Encima de lo nuevo', { request: 2 }), /El texto cambió mientras lo editabas/);
  assert.equal((await row(id)).title, 'Sin pantallas');
});

test('un pedido de cambio y una edición a la vez: gana el pedido y la edición no lo borra', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space);
  const asking = await t.open(b);
  const editing = await t.open(a);
  try {
    await asking.query(`select public.request_commitment_change($1,1,'Espera')`, [id]);
    const pending = editing.query(`select public.edit_commitment($1,1,0,'Tarde')`, [id]).then(() => null, (e) => e);
    await wait(200);
    await asking.query('commit');
    assert.match((await pending)?.message ?? 'sin error', /Te pidieron un cambio/);
  } finally {
    await editing.query('rollback'); editing.release(); asking.release();
  }
  assert.equal((await row(id)).change_request, 'Espera');
});

// ---------------------------------------------------------------- Firma y sello

test('firmar exige el texto que se leyó y la fecha la pone el servidor', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space, 'Versión leída');
  await edit(a, id, 'Versión que B no ha visto');
  await assert.rejects(sign(b, id, 1), /El texto cambió/);
  await assert.rejects(ask(b, id, 1), /El texto cambió/);
  assert.equal((await row(id)).signed_at, null);

  await ask(b, id, 2);
  const start = Date.now();
  const [{ at }] = await sign(b, id, 2);
  assert.ok(Math.abs(at.getTime() - start) < 10_000, 'fecha del servidor');
  const sealed = await row(id);
  assert.equal(sealed.signed_by, b);
  assert.equal(sealed.proposed_by, a);
  assert.ok(sealed.proposer_name && sealed.signer_name);
  assert.equal(sealed.change_request, null);
  // Un doble toque de quien firmó no cambia nada.
  const [{ at: again }] = await sign(b, id, 2);
  assert.equal(again.getTime(), at.getTime());
  await assert.rejects(sign(b, id, 1), SEALED);
});

test('lo firmado no lo cambia ni lo borra nadie: ni las dos personas, ni el service role, ni una orden directa', async () => {
  const { a, b, sealed } = await withData();
  const before_ = await row(sealed);
  for (const who of [a, b]) {
    await assert.rejects(edit(who, sealed, 'Otra cosa'), SEALED);
    await assert.rejects(withdraw(who, sealed), SEALED);
    await assert.rejects(ask(who, sealed, 1), SEALED);
  }
  await assert.rejects(sign(a, sealed), SEALED);
  for (const sql of [
    `delete from public.commitments where id = $1`,
    `update public.commitments set title = 'x' where id = $1`,
    `update public.commitments set detail = 'x' where id = $1`,
    `update public.commitments set signed_at = now() - interval '1 year' where id = $1`,
    `update public.commitments set signed_by = proposed_by, proposed_by = signed_by where id = $1`,
    `update public.commitments set proposed_by = null where id = $1`,
    `update public.commitments set signer_name = 'Otra' where id = $1`,
    `update public.commitments set space_id = gen_random_uuid() where id = $1`,
  ]) {
    await assert.rejects(t.service(sql, [sealed]), SEALED, `service role: ${sql}`);
    await assert.rejects(t.admin(sql, [sealed]), SEALED, `admin: ${sql}`);
  }
  assert.deepEqual(await row(sealed), before_);
});

test('la tabla no se puede vaciar: ni el service role, ni quien la administra, ni en cascada', async () => {
  const { sealed } = await withData();
  await assert.rejects(t.service(`truncate public.commitments`), DENIED);
  await assert.rejects(t.service(`truncate public.profile_cards`), DENIED);
  for (const sql of [`truncate public.commitments`, `truncate public.spaces cascade`]) {
    await assert.rejects(t.admin(sql), /Los compromisos no se pueden vaciar/, sql);
  }
  const held = await t.admin(`select table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('commitments','profile_cards') and grantee in ('anon','authenticated','service_role')
      and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')`);
  assert.deepEqual(held, []);
  assert.ok(await row(sealed));
});

test('una edición y una firma a la vez: gana la edición y la firma falla', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space);
  const editing = await t.open(a);
  const signing = await t.open(b);
  try {
    await editing.query(`select public.edit_commitment($1,1,0,'Texto nuevo')`, [id]);
    const pending = signing.query(`select public.sign_commitment($1,1)`, [id]).then(() => null, (e) => e);
    await wait(200);
    await editing.query('commit');
    assert.match((await pending)?.message ?? 'sin error', /El texto cambió/);
  } finally {
    await signing.query('rollback'); signing.release(); editing.release();
  }
  assert.equal((await row(id)).signed_at, null);
});

test('una firma y una edición a la vez: gana la firma y ya no se puede cambiar', async () => {
  const { a, b, space } = await t.pair();
  const id = await propose(a, space, 'Lo que se firmó');
  const signing = await t.open(b);
  const editing = await t.open(a);
  try {
    await signing.query(`select public.sign_commitment($1,1)`, [id]);
    const pending = editing.query(`select public.edit_commitment($1,1,0,'Tarde')`, [id]).then(() => null, (e) => e);
    await wait(200);
    await signing.query('commit');
    assert.match((await pending)?.message ?? 'sin error', SEALED);
  } finally {
    await editing.query('rollback'); editing.release(); signing.release();
  }
  assert.equal((await row(id)).title, 'Lo que se firmó');
});

test('textos con medida', async () => {
  const { a, b, space } = await t.pair();
  await assert.rejects(propose(a, space, '   '), /commitments_title_check/);
  await assert.rejects(propose(a, space, 'x'.repeat(81)), /commitments_title_check/);
  await assert.rejects(propose(a, space, 'Ok', 'x'.repeat(1001)), /commitments_detail_check/);
  const id = await propose(a, space, '💛'.repeat(80), 'x'.repeat(1000));
  await assert.rejects(ask(b, id, 1, '   '), /commitments_change_request_check/);
  await assert.rejects(ask(b, id, 1, 'x'.repeat(281)), /commitments_change_request_check/);
  await assert.rejects(edit(a, id, ''), /commitments_title_check/);
});

test('topes: 30 por hora por persona y 500 por espacio', async () => {
  const { a, b, space } = await t.pair();
  for (let i = 0; i < 30; i += 1) await propose(a, space, `Compromiso ${i}`);
  await assert.rejects(propose(a, space), /Demasiados compromisos/);
  await propose(b, space);
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(`insert into public.commitments (space_id, title, created_at)
      select $1, 'relleno', now() - interval '2 days' from generate_series(1, 469)`, [space]);
    await c.query('commit');
  } finally { c.release(); }
  await assert.rejects(propose(b, space), /máximo de 500/);
});

test('hace falta la otra persona', async () => {
  const solo = await t.newUser();
  const space = await t.createSpace(solo);
  await assert.rejects(propose(solo, space), /hace falta que la otra persona/);
});

// ---------------------------------------------------------------- Pausa y ciclos de vida

test('en pausa se leen pero no se propone, cambia, firma ni retira', async () => {
  const { a, b, space, sealed, pendingA, pendingB } = await withData();
  await t.call(b, `select public.pause_space($1)`, [space]);
  await assert.rejects(propose(a, space), PAUSED);
  await assert.rejects(edit(a, pendingA, 'x'), PAUSED);
  await assert.rejects(withdraw(a, pendingA), PAUSED);
  await assert.rejects(sign(a, pendingB), PAUSED);
  await assert.rejects(ask(a, pendingB, 1), PAUSED);
  assert.equal((await read(a, space)).length, 3);
  assert.ok((await row(sealed)).signed_at);
  await t.call(b, `select public.resume_space($1)`, [space]);
  await sign(a, pendingB);
});

test('con una cuenta por borrarse el espacio está en pausa también para los compromisos', async () => {
  const { a, b, pendingB } = await withData();
  await t.call(b, `select public.schedule_account_deletion()`);
  await assert.rejects(sign(a, pendingB), PAUSED);
  await t.call(b, `select public.cancel_account_deletion()`);
  await sign(a, pendingB);
});

test('borrar el espacio entre los dos se lleva también lo firmado', async () => {
  const { a, b, space, sealed } = await withData();
  assert.equal(await purgeSpace(a, b, space), true);
  assert.equal(await row(sealed), undefined);
  assert.equal((await t.admin(`select count(*)::int as n from public.commitments where space_id = $1`, [space]))[0].n, 0);
});

test('borrar la cuenta de quien propuso: lo firmado se queda con los nombres; su pendiente se va', async () => {
  const { a, b, space, sealed, pendingA, pendingB } = await withData();
  const before_ = await row(sealed);
  assert.equal(await purgeAccount(a), true);
  const kept = await row(sealed);
  assert.equal(kept.proposed_by, null);
  assert.equal(kept.signed_by, b);
  assert.equal(kept.proposer_name, before_.proposer_name);
  assert.equal(kept.signer_name, before_.signer_name);
  assert.deepEqual(kept.signed_at, before_.signed_at);
  assert.equal(await row(pendingA), undefined, 'el pendiente de quien se fue no queda');
  assert.ok(await row(pendingB), 'el propio sigue');
  // Sin pareja: se puede retirar el propio, pero no cambiarlo ni proponer otro.
  await assert.rejects(edit(b, pendingB, 'x'), /hace falta que la otra persona/);
  await assert.rejects(propose(b, space), /hace falta que la otra persona/);
  await withdraw(b, pendingB);
  await assert.rejects(t.service(`delete from public.commitments where id = $1`, [sealed]), SEALED);

  // La última persona borra su cuenta: el espacio queda sin nadie y se va todo.
  assert.equal(await purgeAccount(b), true);
  assert.equal(await row(sealed), undefined);
  assert.equal((await t.admin(`select count(*)::int as n from public.spaces where id = $1`, [space]))[0].n, 0);
});

test('borrar la cuenta de quien firmó también conserva lo firmado', async () => {
  const { a, b, sealed, pendingA, pendingB } = await withData();
  assert.equal(await purgeAccount(b), true);
  const kept = await row(sealed);
  assert.equal(kept.signed_by, null);
  assert.equal(kept.proposed_by, a);
  assert.ok(kept.signed_at && kept.signer_name);
  assert.ok(await row(pendingA));
  assert.equal(await row(pendingB), undefined);
});

test('borrar la cuenta con la pareja en pausa sigue funcionando', async () => {
  const { a, b, space, sealed } = await withData();
  await t.call(b, `select public.pause_space($1)`, [space]);
  assert.equal(await purgeAccount(a), true);
  assert.ok(await row(sealed));
});

// ---------------------------------------------------------------- Descargar mis datos

test('«Descargar mis datos» trae lo que propuse o firmé, del espacio pedido', async () => {
  const { a, b, space, sealed, pendingA, pendingB } = await withData();
  const exportOf = async (user, p = null) => (await t.call(user, `select public.export_my_data($1) as d`, [p]))[0].d.commitments.map((c) => c.id).sort();
  assert.deepEqual(await exportOf(a), [sealed, pendingA].sort());
  assert.deepEqual(await exportOf(b), [sealed, pendingB].sort());
  assert.deepEqual(await exportOf(a, space), [sealed, pendingA].sort());
  assert.deepEqual(await exportOf(a, (await t.pair()).space), []);
  assert.deepEqual(await exportOf((await t.pair()).a), []);
});

// ---------------------------------------------------------------- Solo aditivas

test('cada migración nueva va en una transacción: si algo falla, no queda nada a medias', async () => {
  const files = migrationFiles();
  const at = files.indexOf(COMPROMISOS);
  for (const file of files.slice(at)) {
    const text = readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8').replace(/\r/g, '');
    assert.match(text, /\nbegin;\n/, file);
    assert.match(text, /\ncommit;\n$/, file);
  }
  // «Nosotros» sin «Compromisos» falla a mitad de camino (la descarga usa su tabla).
  const fresh = await freshDatabase('noticas_commitments_atomic_test');
  try {
    await fresh.apply(files.slice(0, at));
    await assert.rejects(fresh.apply([NOSOTROS]), /commitments/);
    const [{ left }] = (await fresh.db.query(`select to_regclass('public.profile_cards') as left`)).rows;
    assert.equal(left, null);
    await fresh.apply(files.slice(at));
  } finally {
    await fresh.db.end();
  }
});

test('las dos migraciones son solo aditivas, una por una, y lo que ya se usaba sigue igual', async () => {
  const fresh = await freshDatabase('noticas_commitments_additive_test');
  const files = migrationFiles();
  const at = files.indexOf(COMPROMISOS);
  assert.notEqual(at, -1);
  assert.equal(files[at + 1], NOSOTROS);
  try {
    await fresh.apply(files.slice(0, at));
    const x = actors(fresh.db);
    const { a, b, space } = await x.pair();
    const note = await x.insertNote(a, space, b, { content: 'De antes' });
    await x.insertNote(b, space, a, { content: 'Sellada', scheduled_at: inHours(5) });
    await x.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, b]);
    await x.call(a, `insert into public.memories (space_id, created_by, title) values ($1,$2,'Un recuerdo')`, [space, a]);
    await x.call(a, `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'Café')`, [space, a, b]);
    await x.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Cine')`, [space, b]);
    await x.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,'https://youtu.be/dQw4w9WgXcQ')`, [space, a]);

    const NEW = `('commitments','profile_cards')`;
    const tables = (await x.admin(`select tablename from pg_tables where schemaname = 'public' order by 1`)).map((r) => r.tablename);
    const snapshot = async () => {
      const out = {};
      for (const table of tables) out[table] = (await x.admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows from public.${table} t`))[0].rows;
      return out;
    };
    const shape = async () => ({
      columns: await x.admin(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name not in ${NEW} order by 1, ordinal_position`),
      policies: await x.admin(`select tablename, policyname, cmd, qual, with_check from pg_policies where tablename not in ${NEW} order by 1, 2`),
      grants: await x.admin(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name not in ${NEW} order by 1, 2, 3`),
      triggers: await x.admin(`select c.relname, g.tgname from pg_trigger g join pg_class c on c.oid = g.tgrelid where not g.tgisinternal and c.relname not in ${NEW} order by 1, 2`),
    });
    const functions = async () => (await x.admin(`select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as def, p.proacl::text as acl
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`));
    const exportData = async () => { const d = (await x.call(a, `select public.export_my_data() as d`))[0].d; delete d.exported_at; return d; };

    const before_ = { rows: await snapshot(), shape: await shape(), functions: await functions(), export: await exportData() };
    const added = { [COMPROMISOS]: ['commitments'], [NOSOTROS]: ['commitments', 'profile_cards'] };
    for (const file of [COMPROMISOS, NOSOTROS]) {
      await fresh.apply([file]);
      assert.deepEqual(await snapshot(), before_.rows, `${file}: ni una fila cambió`);
      assert.deepEqual(await shape(), before_.shape, `${file}: tablas, políticas, permisos y triggers existentes intactos`);
      const now = new Map((await functions()).map((f) => [f.name, f]));
      for (const old of before_.functions) {
        if (old.name.startsWith('export_my_data(')) assert.equal(now.get(old.name).acl, old.acl);
        else assert.deepEqual(now.get(old.name), old, `${file}: ${old.name}`);
      }
      const data = await exportData();
      for (const key of added[file]) {
        assert.deepEqual(data[key], [], `${file}: ${key}`);
        delete data[key];
      }
      assert.deepEqual(data, before_.export, `${file}: la descarga conserva todo`);
    }
    // Lo de la versión publicada sigue funcionando.
    await x.insertNote(b, space, a, { content: 'De después' });
    await x.call(a, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Después')`, [space, a]);
  } finally {
    await fresh.db.end();
  }
});
