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

test('las fotos las borra quien las puso, esté o no en uso', async () => {
  const n = await newNote(IVAN, LAURA);
  const notePath = `notes/${SPACE}/${n.id}/borrar.jpg`;
  const memoryPath = `memories/${SPACE}/borrar.jpg`;
  await as(IVAN, async (c) => {
    // Storage guarda en owner_id a quien sube el archivo.
    await c.query(`insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $3), ('noticas', $2, $3)`, [notePath, memoryPath, IVAN]);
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
  assert.equal(await remove(LAURA, notePath), 0);
  assert.equal(await remove(LAURA, memoryPath), 0);
  assert.equal(await remove(IVAN, notePath), 1, 'quien subió limpia lo que ya nada usa');
  assert.equal(await remove(IVAN, memoryPath), 1);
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
  await as(LAURA, (c) => c.query(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,'https://fcm.googleapis.com/fcm/send/abc','k','a')`, [LAURA]), { commit: true });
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

// ---------------------------------------------------------------------
// Varios espacios, invitaciones y registro abierto
// ---------------------------------------------------------------------
// Personas propias de este bloque, para no depender de los datos de arriba:
// Ana comparte un espacio con Beto (AB) y otro con Carla (AC).
const ANA = '00000000-0000-4000-8000-0000000000a1';
const BETO = '00000000-0000-4000-8000-0000000000b1';
const CARLA = '00000000-0000-4000-8000-0000000000c1';
let AB; let AC;
let userSeq = 0;

async function newUser(meta = {}, email) {
  userSeq += 1;
  const id = `00000000-0000-4000-9000-${String(userSeq).padStart(12, '0')}`;
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1,$2,$3)`,
    [id, email === undefined ? `persona${userSeq}@example.test` : email, JSON.stringify(meta)]);
  return id;
}

const call = (user, sql, params) => as(user, async (c) => (await c.query(sql, params)).rows, { commit: true });
const createSpace = async (user) => (await call(user, `select public.create_space() as id`))[0].id;
const invite = async (user, space) => (await call(user, `select * from public.create_invitation($1)`, [space]))[0];
const preview = async (user, code) => (await call(user, `select * from public.preview_invitation($1)`, [code]))[0];
const accept = async (user, code) => (await call(user, `select public.accept_invitation($1) as id`, [code]))[0].id;
const members = async (space) => (await db.query(`select user_id from public.space_members where space_id = $1`, [space])).rows.length;
const insertNote = (author, space, recipient, extra = {}) => {
  const fields = { space_id: space, author_id: author, recipient_id: recipient, content: 'Hola', status: 'sent', ...extra };
  const keys = Object.keys(fields);
  return call(author, `insert into public.notes (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
    Object.values(fields)).then((r) => r[0]);
};
const upload = (user, name) => call(user, `insert into storage.objects (bucket_id, name, owner_id) values ('noticas', $1, $2)`, [name, user]);

test('registro: el nombre sale de Google cuando no viene el propio', async () => {
  const name = async (meta, email) => (await db.query(`select display_name from public.profiles where id = $1`, [await newUser(meta, email)])).rows[0].display_name;
  assert.equal(await name({ full_name: 'María Fernanda Ruiz', name: 'Mafe' }), 'María Fernanda Ruiz');
  assert.equal(await name({ name: 'Mafe' }), 'Mafe');
  assert.equal(await name({ display_name: 'Mía', full_name: 'Otra' }), 'Mía');
  assert.equal(await name({ full_name: '   ' }, 'solo.correo@example.test'), 'solo.correo');
  assert.equal(await name({ full_name: 'x'.repeat(39) + ' yz' }), 'x'.repeat(39));
  assert.equal((await name({ full_name: 'a'.repeat(120) })).length, 40);
  assert.equal(await name({ full_name: '\n\t' }, null), 'Sin nombre');
});

test('invitaciones: crear, ver y aceptar; solo se guarda el hash', async () => {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values
    ($1, 'ana@example.test', '{"full_name":"Ana"}'),
    ($2, 'beto@example.test', '{"full_name":"Beto"}'),
    ($3, 'carla@example.test', '{"full_name":"Carla"}')`, [ANA, BETO, CARLA]);

  AB = await createSpace(ANA);
  assert.equal(await members(AB), 1);
  const inv = await invite(ANA, AB);
  assert.match(inv.code, /^[2-9A-HJ-NP-Z]{12}$/, '12 símbolos de un alfabeto de 32: 60 bits');
  const days = (inv.expires_at.getTime() - Date.now()) / 86400e3;
  assert.ok(days > 6.9 && days <= 7, 'vence en 7 días');

  const stored = (await db.query(`select code_hash = sha256(convert_to($2,'UTF8')) as hashed, to_jsonb(i)::text as raw
    from public.space_invitations i where space_id = $1`, [AB, inv.code])).rows[0];
  assert.equal(stored.hashed, true);
  assert.ok(!stored.raw.includes(inv.code), 'el código en claro no se guarda');

  // Acepta mayúsculas, minúsculas, espacios y guiones.
  const typed = ` ${inv.code.slice(0, 4).toLowerCase()}-${inv.code.slice(4, 8)} ${inv.code.slice(8)} `;
  assert.deepEqual(await preview(BETO, typed), { status: 'ok', inviter_name: 'Ana', space_id: null });
  assert.equal(await members(AB), 1, 'ver la invitación no une a nadie');
  assert.equal(await accept(BETO, typed), AB);
  assert.equal(await members(AB), 2);

  AC = await createSpace(ANA);
  assert.equal(await accept(CARLA, (await invite(ANA, AC)).code), AC);
});

test('invitaciones: un solo uso, vencimiento, anulación, aceptarse a sí mismo y cupo', async () => {
  const host = await newUser({ name: 'Anfitriona' });
  const guest = await newUser();
  const late = await newUser();
  const space = await createSpace(host);

  const first = await invite(host, space);
  const second = await invite(host, space);
  assert.equal((await preview(guest, first.code)).status, 'invalid', 'la anterior queda anulada');
  await assert.rejects(accept(guest, first.code), /ya no sirve/);

  await assert.rejects(accept(host, second.code), /Ya haces parte/);
  assert.deepEqual(await preview(host, second.code), { status: 'member', inviter_name: null, space_id: space });

  await db.query(`update public.space_invitations set expires_at = now() - interval '1 second' where space_id = $1 and revoked_at is null`, [space]);
  assert.equal((await preview(guest, second.code)).status, 'invalid');
  await assert.rejects(accept(guest, second.code), /ya no sirve/);

  const third = await invite(host, space);
  await accept(guest, third.code);
  await assert.rejects(accept(late, third.code), /ya no sirve/);
  assert.equal((await preview(late, third.code)).status, 'invalid');
  await assert.rejects(accept(guest, third.code), /Ya haces parte/);
  assert.equal(await members(space), 2);

  // Espacio lleno: no se crean invitaciones, y una forzada tampoco entra.
  await assert.rejects(invite(host, space), /ya no admite/);
  await db.query(`insert into public.space_invitations (space_id, created_by, code_hash, expires_at)
    values ($1,$2, sha256(convert_to('ABCDEFGHJKLM','UTF8')), now() + interval '1 day')`, [space, host]);
  await assert.rejects(accept(late, 'ABCDEFGHJKLM'), /ya no sirve/);

  for (const bad of ['', 'ABC', 'ABCDEFGHJKL0', null, 'Z'.repeat(5000)]) {
    assert.equal((await preview(late, bad)).status, 'invalid');
    await assert.rejects(accept(late, bad), /ya no sirve/);
  }
  await assert.rejects(invite(late, space), /No haces parte/);
});

test('invitaciones: la tabla es inaccesible y anon no puede ejecutar nada', async () => {
  for (const sql of [
    `select * from public.space_invitations`,
    `insert into public.space_invitations (space_id, created_by, code_hash, expires_at) values ('${AB}','${ANA}','\\x00', now())`,
    `update public.space_invitations set accepted_at = null`,
    `delete from public.space_invitations`,
  ]) await assert.rejects(call(ANA, sql), /permission denied/);

  const anon = (sql) => as(null, (c) => c.query(sql), { role: 'anon' });
  for (const sql of [
    `select * from public.space_invitations`,
    `select public.create_space()`,
    `select * from public.create_invitation('${AB}')`,
    `select * from public.preview_invitation('ABCDEFGHJKLM')`,
    `select public.accept_invitation('ABCDEFGHJKLM')`,
    `select * from public.my_space_ids()`,
    `select public.shares_space_with('${ANA}')`,
    `select * from public.sealed_notes()`,
    `select public.export_my_data()`,
  ]) await assert.rejects(anon(sql), /permission denied/, sql);

  // Ningún usuario puede meterse a un espacio escribiendo la tabla.
  await assert.rejects(call(CARLA, `insert into public.space_members (space_id, user_id) values ($1,$2)`, [AB, CARLA]), /permission denied/);
  await assert.rejects(call(ANA, `update public.spaces set paired_at = null where id = $1`, [AB]), /permission denied/);
  await assert.rejects(call(CARLA, `select public.is_member($1,$2)`, [AB, BETO]), /permission denied/);
});

test('funciones: anon sin EXECUTE y toda SECURITY DEFINER fija su search_path', async () => {
  const fns = (await db.query(`
    select p.proname, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'execute') as anon
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`)).rows;
  assert.ok(fns.length > 10);
  assert.deepEqual(fns.filter((f) => f.anon).map((f) => f.proname), []);
  assert.deepEqual(fns.filter((f) => f.prosecdef && !f.proconfig?.some((c) => c.startsWith('search_path='))).map((f) => f.proname), []);
  assert.deepEqual(fns.filter((f) => ['my_space_id', 'my_partner_id'].includes(f.proname)), []);
});

test('invitaciones: dos personas a la vez con el mismo código; entra una sola', async () => {
  const [host, one, two] = [await newUser(), await newUser(), await newUser()];
  const space = await createSpace(host);
  const { code } = await invite(host, space);

  const open = async (user) => {
    const c = await db.connect();
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, role: 'authenticated' })]);
    return c;
  };
  const a = await open(one);
  const b = await open(two);
  try {
    await a.query(`select public.accept_invitation($1)`, [code]);
    // b queda esperando el bloqueo hasta que a confirme.
    const pending = b.query(`select public.accept_invitation($1)`, [code]).then(() => null, (e) => e);
    await new Promise((r) => setTimeout(r, 200));
    await a.query('commit');
    const error = await pending;
    assert.match(error?.message ?? 'sin error', /ya no sirve/);
  } finally {
    await a.query('rollback').catch(() => {});
    await b.query('rollback').catch(() => {});
    a.release(); b.release();
  }
  assert.equal(await members(space), 2);
});

test('cupo: dos altas simultáneas en el mismo espacio no lo desbordan', async () => {
  const [host, one, two] = [await newUser(), await newUser(), await newUser()];
  const space = await createSpace(host);
  const a = await db.connect();
  const b = await db.connect();
  try {
    await a.query('begin');
    await b.query('begin');
    await a.query(`insert into public.space_members (space_id, user_id) values ($1,$2)`, [space, one]);
    const pending = b.query(`insert into public.space_members (space_id, user_id) values ($1,$2)`, [space, two]).then(() => null, (e) => e);
    await new Promise((r) => setTimeout(r, 200));
    await a.query('commit');
    assert.match((await pending)?.message ?? 'sin error', /dos integrantes/);
  } finally {
    await b.query('rollback').catch(() => {});
    a.release(); b.release();
  }
  assert.equal(await members(space), 2);
});

test('scripts/setup-space.mjs: service_role crea el espacio y sus dos integrantes de una vez', async () => {
  const [one, two, three] = [await newUser(), await newUser(), await newUser()];
  const space = await asService(async (c) => {
    const { id } = (await c.query(`insert into public.spaces (created_by, name) values ($1,'Nuestro rinconcito') returning id`, [one])).rows[0];
    await c.query(`insert into public.space_members (space_id, user_id) values ($1,$2),($1,$3)`, [id, one, two]);
    return id;
  });
  const row = (await db.query(`select kind, paired_at from public.spaces where id = $1`, [space])).rows[0];
  assert.equal(row.kind, 'pareja');
  assert.ok(row.paired_at);
  await assert.rejects(asService((c) => c.query(`insert into public.space_members (space_id, user_id) values ($1,$2)`, [space, three])), /dos integrantes/);
});

test('espacios por persona: varios, con un tope de 10', async () => {
  const user = await newUser();
  for (let i = 0; i < 10; i++) await createSpace(user);
  await assert.rejects(createSpace(user), /máximo de 10/);
  const host = await newUser();
  const space = await createSpace(host);
  await assert.rejects(accept(user, (await invite(host, space)).code), /máximo de 10/);
  assert.equal(await members(space), 1);
});

test('dos espacios: cada pareja solo ve lo suyo', async () => {
  const seen = (user) => call(user, `select id from public.profiles`).then((r) => r.map((x) => x.id).sort());
  assert.deepEqual(await seen(ANA), [ANA, BETO, CARLA].sort());
  assert.deepEqual(await seen(BETO), [ANA, BETO].sort(), 'Beto no ve a Carla');
  assert.deepEqual((await call(BETO, `select id from public.spaces`)).map((r) => r.id), [AB]);
  assert.equal((await call(BETO, `select * from public.space_members where space_id = $1`, [AC])).length, 0);

  const toBeto = await insertNote(ANA, AB, BETO, { content: 'Solo para Beto' });
  await insertNote(ANA, AC, CARLA, { content: 'Solo para Carla' });
  await insertNote(ANA, AC, CARLA, { content: 'Sorpresa AC', scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  await insertNote(CARLA, AC, ANA, { content: 'Sellada de Carla', scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  await call(ANA, `insert into public.memories (space_id, created_by, title) values ($1,$2,'Recuerdo AC')`, [AC, ANA]);
  await call(ANA, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Plan AC')`, [AC, ANA]);
  await call(ANA, `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'Vale AC')`, [AC, ANA, CARLA]);
  await upload(ANA, `memories/${AC}/de-carla.jpg`);

  for (const table of ['notes', 'memories', 'plans', 'vouchers']) {
    assert.equal((await call(BETO, `select 1 from public.${table} where space_id = $1`, [AC])).length, 0, table);
  }
  assert.equal((await call(BETO, `select 1 from storage.objects where name like $1`, [`memories/${AC}/%`])).length, 0);

  const sealed = (space) => call(ANA, `select * from public.sealed_notes($1)`, [space]);
  assert.equal((await sealed(AB)).length, 0);
  assert.equal((await sealed(AC)).length, 1);
  assert.equal((await sealed(null)).length, 1);

  const data = (await call(ANA, `select public.export_my_data($1) as d`, [AB]))[0].d;
  assert.deepEqual(data.notes_written.map((n) => n.id), [toBeto.id]);
  assert.equal(data.notes_received.length, 0);
  assert.equal(data.memories.length + data.plans.length + data.vouchers.length, 0);
  assert.equal((await call(ANA, `select public.export_my_data() as d`))[0].d.notes_written.length, 3);
});

test('dos espacios: nada se enlaza ni se mueve de uno a otro', async () => {
  const inAB = await insertNote(ANA, AB, BETO, { content: 'Origen en AB' });
  const inAC = await insertNote(ANA, AC, CARLA, { content: 'Origen en AC' });
  const draft = await insertNote(ANA, AB, BETO, { status: 'draft' });
  const denied = /row-level security|permission denied|compartir el espacio|compartes este espacio|desde este espacio|persona de tu espacio|autor ni el espacio/;
  const rejects = (sql, params, label) => assert.rejects(call(ANA, sql, params), denied, label);

  // Notas
  await assert.rejects(insertNote(ANA, AB, CARLA), denied);
  await assert.rejects(insertNote(ANA, AC, CARLA, { parent_note_id: inAB.id }), denied);
  await rejects(`update public.notes set recipient_id = $2 where id = $1`, [draft.id, CARLA], 'destinatario de otro espacio');
  await rejects(`update public.notes set parent_note_id = $2 where id = $1`, [inAC.id, inAB.id], 'respuesta cruzada');
  await rejects(`update public.notes set space_id = $2 where id = $1`, [draft.id, AC], 'mover una notica');
  await assert.rejects(insertNote(BETO, AC, ANA), denied);

  // Recuerdos y planes
  await rejects(`insert into public.memories (space_id, created_by, note_id, title) values ($1,$2,$3,'x')`, [AC, ANA, inAB.id]);
  await upload(ANA, `memories/${AB}/de-beto.jpg`);
  await rejects(`insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'x',$3)`, [AC, ANA, `memories/${AB}/de-beto.jpg`]);
  const memory = (await call(ANA, `insert into public.memories (space_id, created_by, note_id, title) values ($1,$2,$3,'Bien') returning id`, [AC, ANA, inAC.id]))[0];
  await rejects(`update public.memories set note_id = $2 where id = $1`, [memory.id, inAB.id]);
  await rejects(`update public.memories set photo_path = $2 where id = $1`, [memory.id, `memories/${AB}/de-beto.jpg`]);
  await rejects(`update public.memories set space_id = $2 where id = $1`, [memory.id, AB]);
  await rejects(`update public.plans set space_id = $1 where space_id = $2`, [AB, AC]);

  // Vales y «Pensé en ti»
  await rejects(`insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'x')`, [AB, ANA, CARLA]);
  await rejects(`insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [AB, ANA, CARLA]);

  // Storage
  await assert.rejects(upload(ANA, `notes/${AC}/${inAB.id}/x.jpg`), denied);
  await assert.rejects(upload(ANA, `notes/${AB}/${inAC.id}/x.jpg`), denied);
  await assert.rejects(upload(CARLA, `memories/${AB}/intrusa.jpg`), denied);
  await rejects(`insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'photo')`, [inAB.id, `notes/${AC}/${inAB.id}/x.jpg`]);
  await rejects(`insert into public.note_attachments (note_id, storage_path, attachment_type) values ($1,$2,'photo')`, [inAB.id, `notes/${AB}/${inAC.id}/x.jpg`]);

  // Dentro del mismo espacio todo sigue funcionando.
  await insertNote(BETO, AB, ANA, { parent_note_id: inAB.id });
});

test('límites de uso: enviar created_at no los salta', async () => {
  const [one, two] = [await newUser(), await newUser()];
  const space = await createSpace(one);
  await accept(two, (await invite(one, space)).code);

  const old = '2000-01-01T00:00:00Z';
  const note = await insertNote(one, space, two, { created_at: old });
  assert.ok(Date.now() - note.created_at.getTime() < 60e3, 'la base fija created_at');
  await assert.rejects(as(one, async (c) => {
    for (let i = 0; i < 40; i++) {
      await c.query(`insert into public.notes (space_id, author_id, recipient_id, content, status, created_at) values ($1,$2,$3,'x','sent',$4)`, [space, one, two, old]);
    }
  }), /Demasiadas/);

  const nudge = () => call(one, `insert into public.nudges (space_id, from_user, to_user, created_at) values ($1,$2,$3,$4) returning created_at`, [space, one, two, old]);
  assert.ok(Date.now() - (await nudge())[0].created_at.getTime() < 60e3);
  await assert.rejects(nudge(), /ratico/);
  // El límite es por destinatario: a otra pareja sí se le puede avisar.
  await call(ANA, `insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [AB, ANA, BETO]);
  await call(ANA, `insert into public.nudges (space_id, from_user, to_user) values ($1,$2,$3)`, [AC, ANA, CARLA]);
});

test('fotos: no se puede apuntar a la foto de la otra persona para borrarla', async () => {
  const path = `memories/${AB}/de-ana.jpg`;
  await upload(ANA, path);
  await call(ANA, `insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'De Ana',$3)`, [AB, ANA, path]);
  const remove = (user) => as(user, async (c) => (await c.query(`delete from storage.objects where name = $1`, [path])).rowCount);

  await assert.rejects(call(BETO, `insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'Falso',$3)`, [AB, BETO, path]), /row-level security/);
  const own = (await call(BETO, `insert into public.memories (space_id, created_by, title) values ($1,$2,'De Beto') returning id`, [AB, BETO]))[0];
  await assert.rejects(call(BETO, `update public.memories set photo_path = $2 where id = $1`, [own.id, path]), /row-level security/);
  assert.equal(await remove(BETO), 0);

  // Tampoco con una fila falsa creada antes de esta migración.
  await db.query(`insert into public.memories (space_id, created_by, title, photo_path) values ($1,$2,'Previo',$3)`, [AB, BETO, path]);
  assert.equal(await remove(BETO), 0);
  assert.equal(await remove(ANA), 1);
});

test('cuenta borrada: la cascada termina y el espacio no admite a alguien nuevo', async () => {
  const [stays, leaves, next] = [await newUser(), await newUser(), await newUser()];
  const space = await createSpace(stays);
  await accept(leaves, (await invite(stays, space)).code);
  const first = await insertNote(leaves, space, stays);
  await insertNote(stays, space, leaves, { parent_note_id: first.id });
  await call(leaves, `insert into public.memories (space_id, created_by, note_id, title) values ($1,$2,$3,'x')`, [space, leaves, first.id]);

  await db.query(`delete from auth.users where id = $1`, [leaves]);
  assert.equal(await members(space), 1);
  await assert.rejects(invite(stays, space), /ya no admite/);
  assert.equal((await db.query(`select 1 from public.profiles where id = $1`, [next])).rows.length, 1);
});

// ---------------------------------------------------------------------
// Editar una notica entregada y ver si la otra persona la abrió
// ---------------------------------------------------------------------
async function pairOfUsers() {
  const [a, b] = [await newUser(), await newUser()];
  const space = await createSpace(a);
  await accept(b, (await invite(a, space)).code);
  return { a, b, space };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readOf = (user, note) => call(user, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note, user]);
const status = (user, ids) => call(user, `select * from public.note_read_status($1::uuid[])`, [ids]);
const edit = (user, id, set, params = []) => as(user, (c) => c.query(`update public.notes set ${set} where id = $1 returning *`, [id, ...params]), { commit: true });

test('editar: solo el autor cambia el texto y la canción, y la marca la pone la base', async () => {
  const { a, b, space } = await pairOfUsers();
  const note = await insertNote(a, space, b, { content: 'Primera versión' });
  assert.equal(note.edited_at, null);

  const first = (await edit(a, note.id, `content = 'Versión corregida', music_url = 'https://open.spotify.com/track/abc'`)).rows[0];
  assert.equal(first.content, 'Versión corregida');
  assert.equal(first.music_url, 'https://open.spotify.com/track/abc');
  assert.ok(first.edited_at, 'la base fija edited_at');
  assert.ok(Date.now() - first.edited_at.getTime() < 60e3);
  // La otra persona la ve editada.
  assert.ok((await call(b, `select edited_at from public.notes where id = $1`, [note.id]))[0].edited_at);

  // Quien recibe, una persona de fuera y el espacio ajeno no pueden editar.
  assert.equal((await edit(b, note.id, `content = 'Hackeada'`)).rowCount, 0);
  assert.equal((await edit(OUTSIDER, note.id, `content = 'Hackeada'`)).rowCount, 0);
  assert.equal((await db.query(`select content from public.notes where id = $1`, [note.id])).rows[0].content, 'Versión corregida');

  // El cliente no puede escribir ni falsear la marca.
  await assert.rejects(edit(a, note.id, `edited_at = null`), /permission denied/);
  await assert.rejects(edit(a, note.id, `edited_at = now() + interval '1 day'`), /permission denied/);
  const forged = await insertNote(a, space, b, { edited_at: '2000-01-01T00:00:00Z' });
  assert.equal(forged.edited_at, null, 'al crear, la base ignora lo que mande el cliente');

  // Guardar lo mismo no mueve la marca; cambiar de verdad, sí.
  const same = (await edit(a, note.id, `content = 'Versión corregida'`)).rows[0];
  assert.equal(same.edited_at.getTime(), first.edited_at.getTime());
  await wait(20);
  const again = (await edit(a, note.id, `content = 'Otra más'`)).rows[0];
  assert.ok(again.edited_at > first.edited_at);
  // Quitar la canción también cuenta como editar.
  assert.ok((await edit(a, note.id, `music_url = null`)).rows[0].edited_at > again.edited_at);

  // Un borrador y una programada (nadie las ha visto) no se marcan.
  const draft = await insertNote(a, space, b, { status: 'draft', content: 'a medias' });
  assert.equal((await edit(a, draft.id, `content = 'más a medias'`)).rows[0].edited_at, null);
  const scheduled = await insertNote(a, space, b, { scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal((await edit(a, scheduled.id, `content = 'sorpresa nueva'`)).rows[0].edited_at, null);

  // Respeta los límites de siempre.
  await assert.rejects(edit(a, note.id, `content = repeat('x', 4001)`), /check constraint|violates/);
  await assert.rejects(edit(a, note.id, `content = '   '`), /necesita un texto o una imagen/);
  await assert.rejects(edit(a, note.id, `music_url = 'http://inseguro.test/x'`), /check constraint|violates/);
});

test('editar: una notica entregada no cambia de papel, tinta, tipo ni respuesta; archivar sigue siendo posible', async () => {
  const { a, b, space } = await pairOfUsers();
  const parent = await insertNote(b, space, a);
  const note = await insertNote(a, space, b, { content: 'Tal como llegó', paper_color: 'rosa' });
  const locked = /solo permite cambiar su texto y su canción/;
  for (const set of [
    `paper_color = 'azul'`, `paper_style = 'carta'`, `ink = 'sepia'`, `stamp = 'luna'`, `signed = false`,
    `note_kind = 'del_dia'`, `envelope_title = 'Cuando quieras'`,
  ]) await assert.rejects(edit(a, note.id, set), locked, set);
  await assert.rejects(edit(a, note.id, `parent_note_id = $2`, [parent.id]), locked);
  await assert.rejects(edit(a, note.id, `content = 'ok', paper_color = 'azul'`), locked, 'ni mezclado con un cambio de texto');
  const row = (await db.query(`select content, paper_color, edited_at from public.notes where id = $1`, [note.id])).rows[0];
  assert.deepEqual([row.content, row.paper_color, row.edited_at], ['Tal como llegó', 'rosa', null]);

  // Archivarla no es editarla.
  const archived = (await edit(a, note.id, `author_archived_at = now()`)).rows[0];
  assert.ok(archived.author_archived_at);
  assert.equal(archived.edited_at, null);

  // Antes de llegar, el autor sí puede cambiar todo (es el editor completo).
  const scheduled = await insertNote(a, space, b, { scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal((await edit(a, scheduled.id, `paper_color = 'azul', ink = 'bosque'`)).rows[0].paper_color, 'azul');
});

test('editar: en un espacio en pausa no se edita; al volver, sí', async () => {
  const { a, b, space } = await pairOfUsers();
  const note = await insertNote(a, space, b);
  await call(b, `select public.pause_space($1)`, [space]);
  await assert.rejects(edit(a, note.id, `content = 'durante la pausa'`), /en pausa/);
  await call(b, `select public.resume_space($1)`, [space]);
  assert.ok((await edit(a, note.id, `content = 'después de la pausa'`)).rows[0].edited_at);
});

test('lecturas: el remitente ve cuándo abrió la otra persona; nadie más ve nada', async () => {
  const { a, b, space } = await pairOfUsers();
  const sent = await insertNote(a, space, b);
  const unread = await insertNote(a, space, b);
  const received = await insertNote(b, space, a);
  assert.deepEqual(await status(a, [sent.id, unread.id]), [], 'todavía sin abrir');

  await readOf(b, sent.id);
  await readOf(a, received.id);
  const seen = await status(a, [sent.id, unread.id, received.id]);
  assert.deepEqual(seen.map((r) => r.note_id), [sent.id], 'solo lo que la otra persona abrió de lo que escribí');
  assert.ok(Date.now() - seen[0].read_at.getTime() < 60e3);

  // Las lecturas propias no se devuelven: ni las de Iván sobre lo suyo (forzadas desde fuera) ni las que hizo sobre lo de la otra persona.
  await db.query(`insert into public.note_reads (note_id, user_id) values ($1,$2)`, [unread.id, a]);
  assert.deepEqual((await status(a, [unread.id, received.id])), []);
  // Quien leyó no ve que lo vieron ni consulta lo que escribió el otro; cada quien ve solo lo que abrieron de lo suyo.
  assert.deepEqual(await status(b, [sent.id, unread.id]), []);
  assert.deepEqual((await status(b, [received.id])).map((r) => r.note_id), [received.id]);
  assert.deepEqual(await status(a, [received.id]), []);
  assert.deepEqual((await status(OUTSIDER, [sent.id, received.id, unread.id])), [], 'una persona de fuera no consulta noticas ajenas');
  assert.deepEqual(await status(a, null), []);

  // La tabla sigue sin ser legible por el remitente.
  assert.equal((await call(a, `select 1 from public.note_reads where note_id = $1 and user_id = $2`, [sent.id, b])).length, 0);
});

test('lecturas: nada de borradores ni programadas, y un espacio que ya no es tuyo no responde', async () => {
  const { a, b, space } = await pairOfUsers();
  const scheduled = await insertNote(a, space, b, { scheduled_at: new Date(Date.now() + 3600e3).toISOString() });
  const draft = await insertNote(a, space, b, { status: 'draft' });
  // La política no deja leer lo programado; se fuerza desde fuera para comprobar que la función tampoco lo cuenta.
  await db.query(`insert into public.note_reads (note_id, user_id) values ($1,$3),($2,$3)`, [scheduled.id, draft.id, b]);
  assert.deepEqual(await status(a, [scheduled.id, draft.id]), []);

  const sent = await insertNote(a, space, b);
  await readOf(b, sent.id);
  assert.equal((await status(a, [sent.id])).length, 1);
  await db.query(`delete from public.space_members where space_id = $1 and user_id = $2`, [space, a]);
  assert.deepEqual(await status(a, [sent.id]), [], 'quien salió del espacio ya no ve nada de él');
});

test('lecturas: cada quien decide si comparte, y es de dos vías', async () => {
  const { a, b, space } = await pairOfUsers();
  const toB = await insertNote(a, space, b);
  const toA = await insertNote(b, space, a);
  await readOf(b, toB.id);
  await readOf(a, toA.id);
  const share = (user, value) => call(user, `update public.profiles set share_reads = $2 where id = $1 returning share_reads`, [user, value]);
  assert.equal((await db.query(`select share_reads from public.profiles where id = $1`, [a])).rows[0].share_reads, true, 'por defecto se comparte');
  assert.equal((await status(a, [toB.id])).length, 1);
  assert.equal((await status(b, [toA.id])).length, 1);

  // Quien lee lo apaga: el remitente deja de ver, y quien lo apagó tampoco ve las suyas.
  await share(b, false);
  assert.deepEqual(await status(a, [toB.id]), [], 'b no comparte: a ve solo «enviada»');
  assert.deepEqual(await status(b, [toA.id]), [], 'b no comparte: tampoco ve lo de a');
  // Se aplica a lo ya leído y se puede volver atrás.
  await share(b, true);
  assert.equal((await status(a, [toB.id])).length, 1);

  // Cada quien cambia solo lo suyo.
  assert.equal((await as(a, (c) => c.query(`update public.profiles set share_reads = false where id = $1`, [b]), { commit: true })).rowCount, 0);
  assert.equal((await db.query(`select share_reads from public.profiles where id = $1`, [b])).rows[0].share_reads, true);
  await share(a, false);
  assert.deepEqual(await status(a, [toB.id]), []);
  assert.deepEqual(await status(b, [toA.id]), []);
});

test('lecturas: la base fija la hora y si se compartía al leer; el cliente no puede falsearlo ni cambiarlo', async () => {
  const { a, b, space } = await pairOfUsers();
  const share = (user, value) => call(user, `update public.profiles set share_reads = $2 where id = $1`, [user, value]);
  const readRow = async (note, user) => (await db.query(`select read_at, shared from public.note_reads where note_id = $1 and user_id = $2`, [note, user])).rows[0];
  const [n1, n2, n3, n4] = [await insertNote(a, space, b), await insertNote(a, space, b), await insertNote(a, space, b), await insertNote(a, space, b)];

  // Leer compartiendo: la hora la pone la base aunque el cliente mande otra, y shared sale true aunque diga false.
  await call(b, `insert into public.note_reads (note_id, user_id, read_at, shared) values ($1,$2,'2000-01-01T00:00:00Z', false)`, [n1.id, b]);
  const first = await readRow(n1.id, b);
  assert.ok(Date.now() - first.read_at.getTime() < 60e3, 'read_at = now(), no lo que envió el cliente');
  assert.equal(first.shared, true, 'shared sale del interruptor de quien lee, no de lo que envía');
  assert.equal((await status(a, [n1.id])).length, 1);

  // Leer con el interruptor apagado: shared queda en false aunque el cliente diga true.
  await share(b, false);
  await call(b, `insert into public.note_reads (note_id, user_id, shared) values ($1,$2,true)`, [n2.id, b]);
  assert.equal((await readRow(n2.id, b)).shared, false);
  assert.deepEqual(await status(a, [n2.id]), []);

  // Volver a encenderlo NO destapa lo leído mientras estaba apagado; lo anterior compartido vuelve a verse.
  await share(b, true);
  assert.deepEqual(await status(a, [n2.id]), [], 'lo leído con el interruptor apagado sigue oculto');
  assert.deepEqual((await status(a, [n1.id, n2.id])).map((r) => r.note_id), [n1.id]);
  // Lo que se lea desde ahora, compartiendo, sí se ve.
  await readOf(b, n3.id);
  assert.equal((await readRow(n3.id, b)).shared, true);
  assert.deepEqual((await status(a, [n1.id, n2.id, n3.id])).map((r) => r.note_id).sort(), [n1.id, n3.id].sort());

  // Un UPDATE del cliente no cambia ni la hora ni el permiso (ni destapa n2).
  const before = await readRow(n2.id, b);
  await call(b, `update public.note_reads set read_at = '2000-01-01T00:00:00Z', shared = true where note_id = $1 and user_id = $2`, [n2.id, b]);
  assert.deepEqual(await readRow(n2.id, b), before);
  assert.deepEqual(await status(a, [n2.id]), []);
  // El upsert que hace la app al abrir (ON CONFLICT DO NOTHING) tampoco mueve nada.
  const kept = await readRow(n3.id, b);
  await wait(20);
  await call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2) on conflict (note_id, user_id) do nothing`, [n3.id, b]);
  assert.deepEqual(await readRow(n3.id, b), kept);

  // Quien apaga el interruptor oculta también lo que se compartía antes; las tareas del servidor no pasan por el trigger.
  await asService((c) => c.query(`insert into public.note_reads (note_id, user_id, read_at, shared) values ($1,$2,'2020-05-05T10:00:00Z', false)`, [n4.id, b]));
  const svc = await readRow(n4.id, b);
  assert.equal(svc.shared, false);
  assert.equal(svc.read_at.toISOString(), '2020-05-05T10:00:00.000Z');
  assert.deepEqual(await status(a, [n4.id]), []);
});

test('lecturas: las funciones nuevas no se pueden llamar desde la API', async () => {
  const { b } = await pairOfUsers();
  const priv = (await db.query(`select
    has_function_privilege('authenticated', 'public.note_reads_before_write()', 'execute') as auth,
    has_function_privilege('anon', 'public.note_reads_before_write()', 'execute') as anon,
    has_function_privilege('public', 'public.note_reads_before_write()', 'execute') as pub`)).rows[0];
  assert.deepEqual(priv, { auth: false, anon: false, pub: false });
  await assert.rejects(call(b, `select public.note_reads_before_write()`), /permission denied/);
});

test('lecturas y edición: permisos explícitos y anon sin acceso', async () => {
  const { a, b, space } = await pairOfUsers();
  const note = await insertNote(a, space, b);
  await assert.rejects(as(null, (c) => c.query(`select * from public.note_read_status($1::uuid[])`, [[note.id]]), { role: 'anon' }), /permission denied/);
  const priv = (await db.query(`select
    has_function_privilege('authenticated', 'public.note_read_status(uuid[])', 'execute') as auth,
    has_function_privilege('service_role', 'public.note_read_status(uuid[])', 'execute') as service,
    has_function_privilege('anon', 'public.note_read_status(uuid[])', 'execute') as anon,
    has_function_privilege('public', 'public.note_read_status(uuid[])', 'execute') as pub,
    has_column_privilege('authenticated', 'public.profiles', 'share_reads', 'update') as share,
    has_column_privilege('authenticated', 'public.notes', 'edited_at', 'update') as edited,
    has_column_privilege('anon', 'public.profiles', 'share_reads', 'select') as anon_share`)).rows[0];
  assert.deepEqual(priv, { auth: true, service: true, anon: false, pub: false, share: true, edited: false, anon_share: false });
  const fn = (await db.query(`select prosecdef, proconfig from pg_proc where proname = 'note_read_status'`)).rows[0];
  assert.equal(fn.prosecdef, true);
  assert.ok(fn.proconfig.some((c) => c.startsWith('search_path=')));
});
