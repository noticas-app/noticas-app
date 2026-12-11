// Pruebas de autorización directamente contra PostgreSQL.
// Ejecuta la migración real sobre una base limpia (más un shim mínimo de
// Supabase) y verifica la RLS actuando como Iván, Laura, un usuario
// externo y anon. Uso: npm run test:db  (requiere DATABASE_URL de un
// Postgres desechable con superusuario).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_URL = process.env.DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const DB = 'noticas_rls_test';

const IVAN = '00000000-0000-4000-8000-000000000001';
const LAURA = '00000000-0000-4000-8000-000000000002';
const OUTSIDER = '00000000-0000-4000-8000-000000000003';
const OTHER = '00000000-0000-4000-8000-000000000004';
let SPACE; let OTHER_SPACE;

let db;

async function as(userId, fn, { role = 'authenticated', commit = false } = {}) {
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    const claims = userId ? { sub: userId, role } : { role };
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const r = await fn(c);
    await c.query(commit ? 'commit' : 'rollback');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
const asService = (fn) => as(null, fn, { role: 'service_role', commit: true });
const rows = async (c, sql, params) => (await c.query(sql, params)).rows;

async function newNote(author, recipient, extra = {}) {
  return as(author, async (c) => {
    const fields = { space_id: SPACE, author_id: author, recipient_id: recipient, content: 'Hola, pensé en ti', status: 'sent', ...extra };
    const keys = Object.keys(fields);
    const r = await c.query(
      `insert into public.notes (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
      Object.values(fields),
    );
    return r.rows[0];
  }, { commit: true });
}

before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(`create database ${DB}`);
  await admin.end();

  const url = new URL(ADMIN_URL); url.pathname = `/${DB}`;
  db = new pg.Pool({ connectionString: url.toString(), max: 4 });
  await db.query(readFileSync(path.join(here, '../local-shim/00_supabase_shim.sql'), 'utf8'));
  const migrations = path.join(here, '../migrations');
  for (const f of readdirSync(migrations).filter((name) => name.endsWith('.sql')).sort()) {
    await db.query(readFileSync(path.join(migrations, f), 'utf8'));
  }

  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values
    ($1, 'ivan@example.test', '{"display_name":"Iván"}'),
    ($2, 'laura@example.test', '{"display_name":"Laura"}'),
    ($3, 'extrano@example.test', '{"display_name":"Extraño"}'),
    ($4, 'otro@example.test', '{}')`, [IVAN, LAURA, OUTSIDER, OTHER]);
  SPACE = (await db.query(`insert into public.spaces (created_by) values ($1) returning id`, [IVAN])).rows[0].id;
  OTHER_SPACE = (await db.query(`insert into public.spaces (created_by) values ($1) returning id`, [OUTSIDER])).rows[0].id;
  await db.query(`insert into public.space_members (space_id, user_id) values ($1,$2),($1,$3),($4,$5),($4,$6)`,
    [SPACE, IVAN, LAURA, OTHER_SPACE, OUTSIDER, OTHER]);
});

after(async () => { await db?.end(); });

test('se crean perfiles y preferencias al aceptar la invitación', async () => {
  const p = await db.query(`select display_name from public.profiles where id = $1`, [IVAN]);
  assert.equal(p.rows[0].display_name, 'Iván');
  const np = await db.query(`select thinking_of_you from public.notification_preferences where user_id = $1`, [LAURA]);
  assert.equal(np.rows[0].thinking_of_you, false, '"Pensé en ti" es opt-in');
});

test('service_role puede crear un espacio (scripts/setup-space.mjs)', async () => {
  await asService(async (c) => {
    const { id } = (await c.query(`insert into public.spaces (created_by) values ($1) returning id`, [IVAN])).rows[0];
    await c.query(`select user_id from public.space_members where space_id = $1`, [id]);
    await c.query(`delete from public.spaces where id = $1`, [id]);
  });
});

test('máximo dos integrantes por espacio', async () => {
  await assert.rejects(db.query(`insert into public.space_members (space_id, user_id) values ($1, $2)`, [SPACE, OTHER]));
});

test('Iván y Laura se ven entre sí; nadie más', async () => {
  const seen = await as(IVAN, (c) => rows(c, `select id from public.profiles order by id`));
  assert.deepEqual(seen.map((r) => r.id).sort(), [IVAN, LAURA].sort());
  const outsiderSees = await as(OUTSIDER, (c) => rows(c, `select id from public.profiles where id in ($1,$2)`, [IVAN, LAURA]));
  assert.equal(outsiderSees.length, 0);
  const spaces = await as(OUTSIDER, (c) => rows(c, `select id from public.spaces where id = $1`, [SPACE]));
  assert.equal(spaces.length, 0);
});

test('anon no puede leer ninguna tabla', async () => {
  for (const t of ['profiles', 'notes', 'favorites', 'memories', 'spaces']) {
    await assert.rejects(as(null, (c) => c.query(`select 1 from public.${t}`), { role: 'anon' }), /permission denied/);
  }
});

test('crear una nota y que la reciba la otra persona', async () => {
  const n = await newNote(IVAN, LAURA, { paper_color: 'rosa' });
  assert.ok(n.delivered_at, 'el servidor fija delivered_at');
  const got = await as(LAURA, (c) => rows(c, `select content from public.notes where id = $1`, [n.id]));
  assert.equal(got[0].content, 'Hola, pensé en ti');
  const outsider = await as(OUTSIDER, (c) => rows(c, `select id from public.notes where id = $1`, [n.id]));
  assert.equal(outsider.length, 0, 'usuario externo no ve la nota');
});

test('usuarios externos no pueden escribir en el espacio', async () => {
  await assert.rejects(newNote(OUTSIDER, LAURA), /row-level security|compartir el espacio/);
  await assert.rejects(
    as(OUTSIDER, (c) => c.query(`insert into public.notes (space_id, author_id, recipient_id, content, status) values ($1,$2,$3,'x','sent')`, [OTHER_SPACE, OUTSIDER, LAURA]), { commit: true }),
    /compartir el espacio/,
  );
});

test('edición propia permitida, ajena rechazada', async () => {
  const n = await newNote(IVAN, LAURA);
  const mine = await as(IVAN, (c) => c.query(`update public.notes set content = 'Editada' where id = $1`, [n.id]), { commit: true });
  assert.equal(mine.rowCount, 1);
  const theirs = await as(LAURA, (c) => c.query(`update public.notes set content = 'Hackeada' where id = $1`, [n.id]));
  assert.equal(theirs.rowCount, 0);
  const del = await as(LAURA, (c) => c.query(`delete from public.notes where id = $1`, [n.id]));
  assert.equal(del.rowCount, 0);
  const outsider = await as(OUTSIDER, (c) => c.query(`update public.notes set content = 'x' where id = $1`, [n.id]));
  assert.equal(outsider.rowCount, 0);
});

test('campos controlados por el servidor no son editables', async () => {
  const n = await newNote(IVAN, LAURA);
  await assert.rejects(as(IVAN, (c) => c.query(`update public.notes set delivered_at = now() + interval '1 day' where id = $1`, [n.id])), /permission denied/);
  await assert.rejects(as(IVAN, (c) => c.query(`update public.notes set notified_at = now() where id = $1`, [n.id])), /permission denied/);
  await assert.rejects(as(IVAN, (c) => c.query(`update public.notes set author_id = $2 where id = $1`, [n.id, LAURA])), /permission denied/);
  await assert.rejects(as(IVAN, (c) => c.query(`update public.notes set status = 'draft' where id = $1`, [n.id])), /borrador/);
});

test('los borradores son solo de quien los escribe', async () => {
  const d = await newNote(IVAN, LAURA, { status: 'draft', content: 'todavía no' });
  assert.equal(d.delivered_at, null);
  const laura = await as(LAURA, (c) => rows(c, `select id from public.notes where id = $1`, [d.id]));
  assert.equal(laura.length, 0);
});

test('reacciones: solo quien recibe; ambos las ven; externos no', async () => {
  const n = await newNote(IVAN, LAURA);
  await as(LAURA, (c) => c.query(`insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'abrazo')`, [n.id, LAURA]), { commit: true });
  const ivanSees = await as(IVAN, (c) => rows(c, `select reaction_type from public.note_reactions where note_id = $1`, [n.id]));
  assert.equal(ivanSees[0].reaction_type, 'abrazo');
  await assert.rejects(as(IVAN, (c) => c.query(`insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'beso')`, [n.id, IVAN])), /row-level security/);
  await assert.rejects(as(LAURA, (c) => c.query(`insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'beso')`, [n.id, IVAN])), /row-level security/);
  const outsider = await as(OUTSIDER, (c) => rows(c, `select id from public.note_reactions where note_id = $1`, [n.id]));
  assert.equal(outsider.length, 0);
});

test('reacciones: la base permite crearlas y cambiar solo el tipo', async () => {
  const n = await newNote(IVAN, LAURA);
  const react = (type) => as(LAURA, async (c) => {
    await c.query(`insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,$3) on conflict (note_id, user_id) do nothing`, [n.id, LAURA, type]);
    await c.query(`update public.note_reactions set reaction_type = $3 where note_id = $1 and user_id = $2`, [n.id, LAURA, type]);
  }, { commit: true });
  await react('abrazo');
  await react('beso');
  const seen = await as(IVAN, (c) => rows(c, `select reaction_type from public.note_reactions where note_id = $1`, [n.id]));
  assert.deepEqual(seen.map((r) => r.reaction_type), ['beso']);
  await assert.rejects(as(LAURA, (c) => c.query(`update public.note_reactions set note_id = note_id where note_id = $1`, [n.id])), /permission denied/);
});

test('las fotos solo se pueden borrar mientras su nota o recuerdo existe', async () => {
  const n = await newNote(IVAN, LAURA);
  const notePath = `notes/${SPACE}/${n.id}/borrar.jpg`;
  const memoryPath = `memories/${SPACE}/borrar.jpg`;
  await as(IVAN, async (c) => {
    await c.query(`insert into storage.objects (bucket_id, name) values ('noticas', $1), ('noticas', $2)`, [notePath, memoryPath]);
    await c.query(`insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'Paseo',$3)`, [SPACE, IVAN, memoryPath]);
  }, { commit: true });
  const remove = (user, path) => as(user, async (c) => (await c.query(`delete from storage.objects where name = $1`, [path])).rowCount);

  assert.equal(await remove(IVAN, notePath), 1);
  assert.equal(await remove(IVAN, memoryPath), 1);
  assert.equal(await remove(LAURA, notePath), 0, 'quien recibe no borra el adjunto');
  assert.equal(await remove(LAURA, memoryPath), 0, 'solo borra la foto quien creó el recuerdo');

  await as(IVAN, async (c) => {
    await c.query(`delete from public.notes where id = $1`, [n.id]);
    await c.query(`delete from public.memories where photo_path = $1`, [memoryPath]);
  }, { commit: true });
  assert.equal(await remove(IVAN, notePath), 0, 'sin la nota, el archivo queda huérfano');
  assert.equal(await remove(IVAN, memoryPath), 0, 'sin el recuerdo, la foto queda huérfana');
  await db.query(`delete from storage.objects where name in ($1, $2)`, [notePath, memoryPath]);
});

test('favoritos privados y lecturas invisibles para el remitente', async () => {
  const n = await newNote(IVAN, LAURA);
  await as(LAURA, async (c) => {
    await c.query(`insert into public.favorites (note_id, user_id) values ($1,$2)`, [n.id, LAURA]);
    await c.query(`insert into public.note_reads (note_id, user_id) values ($1,$2)`, [n.id, LAURA]);
  }, { commit: true });
  const lauraFavs = await as(LAURA, (c) => rows(c, `select id from public.favorites where note_id = $1`, [n.id]));
  assert.equal(lauraFavs.length, 1);
  const ivanFavs = await as(IVAN, (c) => rows(c, `select id from public.favorites where note_id = $1`, [n.id]));
  assert.equal(ivanFavs.length, 0, 'Iván no ve los favoritos de Laura');
  const ivanReads = await as(IVAN, (c) => rows(c, `select * from public.note_reads where note_id = $1`, [n.id]));
  assert.equal(ivanReads.length, 0, 'sin confirmaciones de lectura para el remitente');
  await assert.rejects(as(IVAN, (c) => c.query(`insert into public.favorites (note_id, user_id) values ($1,$2)`, [n.id, LAURA])), /row-level security/);
});

test('notas programadas: selladas hasta su hora, también en el backend', async () => {
  const n = await newNote(IVAN, LAURA, { scheduled_at: new Date(Date.now() + 2 * 3600e3).toISOString(), content: 'Sorpresa de mañana' });
  assert.ok(new Date(n.delivered_at) > new Date());

  const direct = await as(LAURA, (c) => rows(c, `select content from public.notes where id = $1`, [n.id]));
  assert.equal(direct.length, 0, 'Laura no puede leerla antes de tiempo');
  const sealed = await as(LAURA, (c) => rows(c, `select * from public.sealed_notes()`));
  assert.equal(sealed.length, 1);
  assert.equal(sealed[0].id, n.id);
  assert.ok(!('content' in sealed[0]), 'el sobre no expone el contenido');
  await assert.rejects(as(LAURA, (c) => c.query(`insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,'corazon')`, [n.id, LAURA])), /row-level security/);
  await assert.rejects(as(LAURA, (c) => c.query(`insert into public.favorites (note_id, user_id) values ($1,$2)`, [n.id, LAURA])), /row-level security/);
  await assert.rejects(as(LAURA, (c) => c.query(`insert into public.note_reads (note_id, user_id) values ($1,$2)`, [n.id, LAURA])), /row-level security/);
  const outsiderSealed = await as(OUTSIDER, (c) => rows(c, `select * from public.sealed_notes()`));
  assert.equal(outsiderSealed.length, 0);

  // Simula que llegó la hora (el autor la adelanta a "ya").
  await as(IVAN, (c) => c.query(`update public.notes set scheduled_at = now() - interval '1 second' where id = $1`, [n.id]), { commit: true });
  const after = await as(LAURA, (c) => rows(c, `select content from public.notes where id = $1`, [n.id]));
  assert.equal(after[0].content, 'Sorpresa de mañana');
});

test('archivos adjuntos privados en storage', async () => {
  const sealedNote = await newNote(IVAN, LAURA, { scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  const n = await newNote(IVAN, LAURA);
  const okPath = `notes/${SPACE}/${n.id}/foto.jpg`;
  const sealedPath = `notes/${SPACE}/${sealedNote.id}/foto.jpg`;
  await as(IVAN, async (c) => {
    await c.query(`insert into storage.objects (bucket_id, name) values ('noticas', $1), ('noticas', $2)`, [okPath, sealedPath]);
    await c.query(`insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'photo')`, [n.id, okPath]);
  }, { commit: true });

  const laura = await as(LAURA, (c) => rows(c, `select name from storage.objects order by name`));
  assert.deepEqual(laura.map((r) => r.name), [okPath], 'Laura ve el adjunto entregado, no el sellado');
  const outsider = await as(OUTSIDER, (c) => rows(c, `select name from storage.objects`));
  assert.equal(outsider.length, 0);
  await assert.rejects(as(LAURA, (c) => c.query(`insert into storage.objects (bucket_id, name) values ('noticas', $1)`, [`notes/${SPACE}/${n.id}/intrusa.jpg`])), /row-level security/);
  await assert.rejects(as(OUTSIDER, (c) => c.query(`insert into storage.objects (bucket_id, name) values ('noticas', $1)`, [`memories/${SPACE}/x.jpg`])), /row-level security/);
  await assert.rejects(as(IVAN, (c) => c.query(`insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'photo')`, [n.id, `notes/${OTHER_SPACE}/${n.id}/x.jpg`])), /row-level security/);
  const bucket = await db.query(`select public from storage.buckets where id = 'noticas'`);
  assert.equal(bucket.rows[0].public, false);
});

test('"Pensé en ti": solo hacia la pareja y con calma', async () => {
  await as(IVAN, (c) => c.query(`insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [SPACE, IVAN, LAURA]), { commit: true });
  await assert.rejects(as(IVAN, (c) => c.query(`insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [SPACE, IVAN, LAURA])), /ratico/);
  await assert.rejects(as(OUTSIDER, (c) => c.query(`insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [SPACE, OUTSIDER, LAURA])), /row-level security|No compartes/);
  const laura = await as(LAURA, (c) => rows(c, `select from_user from public.nudges`));
  assert.equal(laura.length, 1);
});

test('recuerdos y planes compartidos solo dentro del espacio', async () => {
  await as(LAURA, async (c) => {
    await c.query(`insert into public.memories (space_id, created_by, title) values ($1,$2,'La tarde del café')`, [SPACE, LAURA]);
    await c.query(`insert into public.plans (space_id, created_by, description) values ($1,$2,'Ver una película')`, [SPACE, LAURA]);
  }, { commit: true });
  const ivan = await as(IVAN, (c) => rows(c, `select title from public.memories`));
  assert.equal(ivan.length, 1);
  const done = await as(IVAN, (c) => c.query(`update public.plans set status = 'hecho', done_at = now() where space_id = $1`, [SPACE]));
  assert.equal(done.rowCount, 1, 'ambos pueden marcar un plan');
  const outsider = await as(OUTSIDER, (c) => rows(c, `select id from public.memories union all select id from public.plans`));
  assert.equal(outsider.length, 0);
  await assert.rejects(as(OUTSIDER, (c) => c.query(`insert into public.memories (space_id, created_by, title) values ($1,$2,'x')`, [SPACE, OUTSIDER])), /row-level security/);
  const ivanEditsLaura = await as(IVAN, (c) => c.query(`update public.memories set title = 'x'`));
  assert.equal(ivanEditsLaura.rowCount, 0);
});

test('suscripciones push y preferencias son privadas', async () => {
  await as(LAURA, (c) => c.query(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,'https://push.example.test/abc','k','a')`, [LAURA]), { commit: true });
  const ivan = await as(IVAN, (c) => rows(c, `select id from public.push_subscriptions`));
  assert.equal(ivan.length, 0);
  const prefs = await as(IVAN, (c) => rows(c, `select user_id from public.notification_preferences`));
  assert.deepEqual(prefs.map((p) => p.user_id), [IVAN]);
});

test('exportación de datos solo incluye lo propio', async () => {
  const data = await as(LAURA, async (c) => (await c.query(`select public.export_my_data() as d`)).rows[0].d);
  assert.equal(data.profile.id, LAURA);
  assert.ok(data.notes_received.length > 0);
  assert.ok(data.notes_received.every((n) => n.recipient_id === LAURA));
  assert.ok(data.notes_received.every((n) => new Date(n.delivered_at) <= new Date()), 'no exporta notas selladas');
  assert.ok(!('notified_at' in (data.notes_received[0] ?? {})));
});

test('rate limiting de notas', async () => {
  await assert.rejects(as(IVAN, async (c) => {
    for (let i = 0; i < 40; i++) {
      await c.query(`insert into public.notes (space_id, author_id, recipient_id, content, status) values ($1,$2,$3,'x','sent')`, [SPACE, IVAN, LAURA]);
    }
  }), /Demasiadas/);
});

test('el service role puede marcar notificaciones enviadas', async () => {
  const n = await newNote(IVAN, LAURA);
  const r = await asService((c) => c.query(`update public.notes set notified_at = now() where id = $1`, [n.id]));
  assert.equal(r.rowCount, 1);
});

// ---------------------------------------------------------------------
// Fase 2: papelería y vales
// ---------------------------------------------------------------------
const SIG = 'M10 50 Q 40 10 70 50 L 120 60';

test('firma: solo trazos SVG válidos; la nota guarda una copia al enviarse', async () => {
  await as(IVAN, (c) => c.query(`update public.profiles set signature_path = $1 where id = $2`, [SIG, IVAN]), { commit: true });
  await assert.rejects(
    as(IVAN, (c) => c.query(`update public.profiles set signature_path = $1 where id = $2`, ['<script>alert(1)</script>', IVAN])),
    /check constraint|violates/);
  await assert.rejects(as(LAURA, async (c) => {
    const r = await c.query(`update public.profiles set signature_path = $1 where id = $2`, [SIG, IVAN]);
    if (r.rowCount === 0) throw new Error('row-level security: sin filas');
  }), /row-level security|sin filas/);

  // Lo que mande el cliente en signature_path se ignora.
  const n = await newNote(IVAN, LAURA, { ink: 'azul', stamp: 'luna', paper_style: 'cuaderno', signature_path: 'M0 0 L 1 1' });
  assert.equal(n.signature_path, SIG);
  assert.equal(n.ink, 'azul');
  assert.equal(n.paper_style, 'cuaderno');
  // Cambiar la firma después no altera la nota enviada.
  await as(IVAN, (c) => c.query(`update public.profiles set signature_path = $1 where id = $2`, ['M1 1 L 2 2', IVAN]), { commit: true });
  const again = await as(LAURA, (c) => rows(c, `select signature_path from public.notes where id = $1`, [n.id]));
  assert.equal(again[0].signature_path, SIG);
  // Sin firma si el autor lo pide; y no se puede escribir la columna directamente.
  const unsigned = await newNote(IVAN, LAURA, { signed: false });
  assert.equal(unsigned.signature_path, null);
  await assert.rejects(as(IVAN, (c) => c.query(`update public.notes set signature_path = 'M0 0' where id = $1`, [n.id])), /permission denied/);
});

test('vales: se regalan solo a la pareja; solo quien lo recibe lo usa, una vez', async () => {
  const v = await as(IVAN, async (c) => (await c.query(
    `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'Un café, yo invito') returning *`,
    [SPACE, IVAN, LAURA])).rows[0], { commit: true });
  assert.equal(v.status, 'guardado');

  // Externos no lo ven ni pueden regalar dentro del espacio.
  assert.equal((await as(OUTSIDER, (c) => rows(c, `select id from public.vouchers`))).length, 0);
  await assert.rejects(as(OUTSIDER, (c) => c.query(
    `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'x')`, [SPACE, OUTSIDER, LAURA])));
  // Nadie puede regalarse un vale a sí mismo ni a alguien de otro espacio.
  await assert.rejects(as(IVAN, (c) => c.query(
    `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'x')`, [SPACE, IVAN, OUTSIDER])));

  // Quien lo regaló no puede marcarlo como usado.
  const byAuthor = await as(IVAN, (c) => c.query(`update public.vouchers set status = 'usado' where id = $1`, [v.id]));
  assert.equal(byAuthor.rowCount, 0);
  // Quien lo recibe sí, y no puede cambiar el texto.
  await assert.rejects(as(LAURA, (c) => c.query(`update public.vouchers set title = 'otra cosa' where id = $1`, [v.id])), /permission denied/);
  const used = await as(LAURA, async (c) => (await c.query(`update public.vouchers set status = 'usado' where id = $1 returning *`, [v.id])).rows[0], { commit: true });
  assert.equal(used.status, 'usado');
  assert.ok(used.used_at);
  // Una vez usado no vuelve atrás, ni se puede retirar.
  await assert.rejects(as(LAURA, (c) => c.query(`update public.vouchers set status = 'guardado' where id = $1`, [v.id])), /ya se usó/);
  const del = await as(IVAN, (c) => c.query(`delete from public.vouchers where id = $1`, [v.id]));
  assert.equal(del.rowCount, 0);
  // anon no ve nada.
  await assert.rejects(as(null, (c) => c.query(`select * from public.vouchers`), { role: 'anon' }), /permission denied/);
});
