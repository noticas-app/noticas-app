// «Nuestra playlist»: dedicatorias (RLS, pausa, topes, borrado en cascada, exportar) y
// qué canciones de noticas salen en space_playlist() para cada persona.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actors, freshDatabase, inHours, migrationFiles } from './helpers.mjs';

const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const SP = 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl';
const PAUSED = /en pausa/;
// Los mismos casos los prueba tests/unit/app.test.mjs con lib/playlist.ts: la base y la vista previa deben coincidir.
const MESSAGE_CASES = JSON.parse(readFileSync(new URL('./fixtures/playlist-messages.json', import.meta.url), 'utf8'));
let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_dedications_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

const dedicate = (user, space, url = YT, message = null) =>
  t.call(user, `insert into public.dedications (space_id, author_id, music_url, message) values ($1,$2,$3,$4) returning *`, [space, user, url, message])
    .then((rows) => rows[0]);
const playlist = (user, space, limit) => t.call(user, `select * from public.space_playlist($1, $2)`, [space, limit ?? 100]);
const ids = (rows) => rows.map((r) => r.id);
const affected = (user, sql, params) => t.as(user, async (c) => (await c.query(sql, params)).rowCount, { commit: true });
const open = (user, note) => t.call(user, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, user]);
const count = async (space) => (await t.admin(`select count(*)::int as n from public.dedications where space_id = $1`, [space]))[0].n;

/** Filas viejas sin pasar por los triggers (para llenar topes sin esperar una hora). */
async function bulk(space, author, total, hoursAgo = 3) {
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(
      `insert into public.dedications (space_id, author_id, music_url, created_at)
       select $1, $2, $3, now() - make_interval(hours => $4) - make_interval(secs => g) from generate_series(1, $5::int) g`,
      [space, author, YT, hoursAgo, total]);
    await c.query('commit');
  } finally {
    c.release();
  }
}

/** Una notica entregada hace `days` días (sin pasar por los triggers que fijan la fecha de entrega). */
async function oldNote(author, space, recipient, days, extra = {}) {
  const note = await t.insertNote(author, space, recipient, { content: 'De hace tiempo', music_url: SP, ...extra });
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(`update public.notes set delivered_at = now() - make_interval(days => $2) where id = $1`, [note.id, days]);
    await c.query('commit');
  } finally {
    c.release();
  }
  return note;
}

// ---------------------------------------------------------------- RLS

test('dedicatorias: las dos personas del espacio las ven al instante; nadie más', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const outsider = await t.newUser();
  const d = await dedicate(a, space, YT, 'Para ti');

  for (const user of [a, b]) {
    const rows = await t.call(user, `select * from public.dedications where space_id = $1`, [space]);
    assert.deepEqual(ids(rows), [d.id]);
  }
  // Otro espacio, una cuenta sin espacio y alguien sin sesión no ven nada.
  assert.equal((await t.call(other.a, `select * from public.dedications`)).length, 0);
  assert.equal((await t.call(other.b, `select * from public.dedications where space_id = $1`, [space])).length, 0);
  assert.equal((await t.call(outsider, `select * from public.dedications`)).length, 0);
  assert.equal((await t.as(null, async (c) => (await c.query(`select * from public.dedications`)).rowCount, { role: 'authenticated' })), 0);
  // anon no tiene ningún permiso sobre la tabla ni sobre la función.
  await assert.rejects(t.as(null, (c) => c.query(`select * from public.dedications`), { role: 'anon' }), /permission denied/);
  await assert.rejects(t.as(null, (c) => c.query(`insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3)`, [space, a, YT]), { role: 'anon' }), /permission denied/);
  await assert.rejects(t.as(null, (c) => c.query(`select * from public.space_playlist($1)`, [space]), { role: 'anon' }), /permission denied/);
});

test('dedicatorias: solo un integrante del espacio crea, y solo a su nombre', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const outsider = await t.newUser();

  // Los triggers corren antes que la política: la fila se rechaza igual, con el mensaje del trigger o el de la RLS.
  const denied = /row-level security|Solo puedes dedicar canciones en un espacio tuyo/;
  await assert.rejects(dedicate(outsider, space), denied, 'sin espacio');
  await assert.rejects(dedicate(other.a, space), denied, 'de otro espacio');
  await assert.rejects(t.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3)`, [space, b, YT]), /row-level security/, 'a nombre de la otra persona');
  // Un integrante de dos espacios solo crea en uno que es suyo.
  assert.equal(await count(space), 0);
  assert.ok((await dedicate(b, space)).id);
  assert.equal(await count(space), 1);
});

test('dedicatorias: la fecha la pone la base y un id o una fecha enviados no cambian nada', async () => {
  const { a, space } = await t.pair();
  const row = (await t.call(a, `insert into public.dedications (id, space_id, author_id, music_url, created_at) values ($1,$2,$3,$4,'2000-01-01') returning *`,
    ['11111111-1111-4111-8111-111111111111', space, a, YT]))[0];
  assert.ok(Date.now() - row.created_at.getTime() < 60e3, 'created_at es de ahora');
});

test('dedicatorias: solo YouTube o Spotify, sin espacios y con mensaje de hasta 140', async () => {
  const { a, space } = await t.pair();
  const bad = [
    'https://www.tiktok.com/@alguien/video/7234567890123456789',
    'https://music.apple.com/co/album/algo/123',
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://evil.example/https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://youtube.com@evil.example/watch',
    `${YT} y más texto`,
    `${YT}\n`,
    `https://www.youtube.com/watch?v=${'a'.repeat(500)}`,
    '',
  ];
  for (const url of bad) await assert.rejects(dedicate(a, space, url), /dedications_music_url_check|row-level security|violates/, url.slice(0, 60));
  for (const url of [YT, SP, 'https://youtu.be/dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://open.spotify.com/intl-es/track/11dFghVXANMlKmJXsNCbNl']) {
    assert.ok((await dedicate(a, space, url)).id, url);
  }
  assert.equal((await dedicate(a, space, YT, 'x'.repeat(140))).message.length, 140);
  await assert.rejects(dedicate(a, space, YT, 'x'.repeat(141)), /dedications_message_check/);
  await assert.rejects(dedicate(a, space, YT, ''), /dedications_message_check/, 'vacío es null, no una cadena vacía');
});

test('dedicatorias: solo quien la dedicó la borra, y nadie la edita', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const d = await dedicate(a, space, YT, 'Mía');

  assert.equal(await affected(b, `delete from public.dedications where id = $1`, [d.id]), 0, 'la otra persona no la borra');
  assert.equal(await affected(other.a, `delete from public.dedications where id = $1`, [d.id]), 0, 'otro espacio, tampoco');
  for (const user of [a, b]) {
    await assert.rejects(t.call(user, `update public.dedications set message = 'otra cosa' where id = $1`, [d.id]), /permission denied/);
    await assert.rejects(t.call(user, `update public.dedications set music_url = $2 where id = $1`, [d.id, SP]), /permission denied/);
  }
  assert.equal(await count(space), 1);
  assert.equal(await affected(a, `delete from public.dedications where id = $1`, [d.id]), 1);
  assert.equal(await count(space), 0);
});

// ---------------------------------------------------------------- Pausa

test('dedicatorias: en un espacio en pausa no se crea ni se borra nada, y todo se sigue leyendo', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space, YT, 'Antes de la pausa');
  await t.call(b, `select public.pause_space($1)`, [space]);

  for (const user of [a, b]) await assert.rejects(dedicate(user, space, SP), PAUSED);
  assert.equal(await affected(a, `delete from public.dedications where id = $1`, [d.id]), 0);
  for (const user of [a, b]) assert.deepEqual(ids(await playlist(user, space)), [d.id]);

  await t.call(b, `select public.resume_space($1)`, [space]);
  await dedicate(b, space, SP);
  assert.equal(await affected(a, `delete from public.dedications where id = $1`, [d.id]), 1);
});

test('dedicatorias: con la cuenta de alguien por borrarse, el espacio también está en pausa', async () => {
  const { a, b, space } = await t.pair();
  await t.call(a, `select public.schedule_account_deletion()`);
  await assert.rejects(dedicate(b, space), PAUSED);
});

// ---------------------------------------------------------------- Topes

test('dedicatorias: 30 por hora por persona', async () => {
  const { a, b, space } = await t.pair();
  await bulk(space, a, 30, 0); // las más recientes: dentro de la última hora
  await assert.rejects(dedicate(a, space), /Demasiadas canciones seguidas/);
  assert.ok((await dedicate(b, space)).id, 'la otra persona tiene su propio cupo');
  // Lo de hace más de una hora ya no cuenta.
  await t.admin(`update public.dedications set created_at = now() - interval '2 hours' where author_id = $1`, [a]);
  assert.ok((await dedicate(a, space)).id);
});

test('dedicatorias: 500 por espacio, y quitando una se puede seguir', async () => {
  const { a, b, space } = await t.pair();
  await bulk(space, a, 500);
  assert.equal(await count(space), 500);
  await assert.rejects(dedicate(b, space), /máximo de 500 canciones/);
  // Otro espacio no se ve afectado.
  const other = await t.pair();
  assert.ok((await dedicate(other.a, other.space)).id);
  await t.call(a, `delete from public.dedications where id = (select id from public.dedications where space_id = $1 order by created_at limit 1)`, [space]);
  assert.ok((await dedicate(b, space)).id);
});

// ---------------------------------------------------------------- Borrado

test('borrar un espacio borra sus dedicatorias, sin filas huérfanas', async () => {
  const { a, b, space } = await t.pair();
  const keep = await t.pair();
  await dedicate(a, space); await dedicate(b, space, SP);
  await dedicate(keep.a, keep.space);
  assert.equal(await count(space), 2);

  await t.call(a, `select public.request_space_deletion($1)`, [space]);
  await t.call(b, `select public.approve_space_deletion($1)`, [space]);
  await t.admin(`update public.space_deletions set purge_after = now() - interval '1 second' where space_id = $1`, [space]);
  assert.equal((await t.service(`select public.purge_due_space($1) as done`, [space]))[0].done, true);

  assert.equal(await count(space), 0);
  assert.equal((await t.admin(`select count(*)::int as n from public.dedications d where not exists (select 1 from public.spaces s where s.id = d.space_id)`))[0].n, 0, 'sin huérfanas');
  assert.equal(await count(keep.space), 1, 'lo de otros espacios queda');
});

test('borrar una cuenta borra lo que dedicó; lo de la otra persona queda', async () => {
  const { a, b, space } = await t.pair();
  await dedicate(a, space, YT, 'De a'); const mine = await dedicate(b, space, SP, 'De b');
  await t.call(a, `select public.schedule_account_deletion()`);
  await t.admin(`update public.account_deletions set purge_after = now() - interval '1 second' where user_id = $1`, [a]);
  assert.equal((await t.service(`select public.purge_due_account($1) as done`, [a]))[0].done, true);

  assert.deepEqual(ids(await t.admin(`select id from public.dedications where space_id = $1`, [space])), [mine.id]);
  assert.equal((await t.admin(`select count(*)::int as n from public.dedications d where not exists (select 1 from public.profiles p where p.id = d.author_id)`))[0].n, 0);
  // Si queda sola, la playlist de b sigue ahí (el espacio sigue vivo).
  assert.deepEqual(ids(await playlist(b, space)), [mine.id]);
});

test('borrar una cuenta cuyo espacio queda vacío se lleva todo, sin que una clave foránea lo frene', async () => {
  const { a, b, space } = await t.pair();
  await dedicate(a, space); await dedicate(b, space);
  for (const user of [a, b]) await t.call(user, `select public.schedule_account_deletion()`);
  await t.admin(`update public.account_deletions set purge_after = now() - interval '1 second' where user_id in ($1, $2)`, [a, b]);
  for (const user of [a, b]) assert.equal((await t.service(`select public.purge_due_account($1) as done`, [user]))[0].done, true);
  assert.equal(await count(space), 0);
  assert.equal((await t.admin(`select count(*)::int as n from public.spaces where id = $1`, [space]))[0].n, 0);
});

// ---------------------------------------------------------------- Exportar

test('exportar: trae las dedicatorias propias del espacio; la redacción de lo sin abrir sigue igual', async () => {
  const { a, b, space } = await t.pair();
  const second = await t.createSpace(a);
  const mine = await dedicate(a, space, YT, 'Mía');
  await dedicate(b, space, SP, 'De la otra persona');
  await dedicate(a, second, SP, 'En el otro espacio');
  const note = await t.insertNote(a, space, b, { content: 'Secreto', music_url: YT });

  const here = (await t.call(a, `select public.export_my_data($1) as d`, [space]))[0].d;
  assert.deepEqual(here.dedications.map((d) => [d.id, d.message, d.music_url]), [[mine.id, 'Mía', YT]]);
  assert.equal(here.dedications[0].author_id, a);
  const all = (await t.call(a, `select public.export_my_data() as d`))[0].d;
  assert.equal(all.dedications.length, 2, 'sin espacio: todas las propias');
  assert.deepEqual((await t.call(b, `select public.export_my_data($1) as d`, [space]))[0].d.dedications.map((d) => d.message), ['De la otra persona']);

  // Lo recibido sin abrir sale sin texto, enlace ni firma; abierto, completo.
  const received = async () => (await t.call(b, `select public.export_my_data($1) as d`, [space]))[0].d.notes_received.find((n) => n.id === note.id);
  const closed = await received();
  for (const key of ['content', 'music_url', 'signature_path']) assert.equal(key in closed, false, key);
  await open(b, note);
  assert.deepEqual([(await received()).content, (await received()).music_url], ['Secreto', YT]);
});

// ---------------------------------------------------------------- La playlist

test('playlist: junta dedicatorias y canciones de noticas, la más nueva primero', async () => {
  const { a, b, space } = await t.pair();
  const first = await dedicate(a, space, YT, 'Primera');
  const note = await t.insertNote(a, space, b, { content: 'Con canción', music_url: SP });
  const last = await dedicate(b, space, SP, 'Última');
  await open(b, note);

  for (const user of [a, b]) {
    const rows = await playlist(user, space);
    assert.deepEqual(rows.map((r) => [r.source, r.id]), [['dedication', last.id], ['note', note.id], ['dedication', first.id]]);
  }
  const fromNote = (await playlist(b, space)).find((r) => r.source === 'note');
  assert.equal(fromNote.note_id, note.id);
  assert.equal(fromNote.author_id, a);
  assert.equal(fromNote.music_url, SP);
  assert.equal(fromNote.message, 'Con canción');
  assert.equal((await playlist(b, space)).find((r) => r.source === 'dedication').note_id, null);
});

test('playlist: una notica recibida sin abrir no adelanta su canción; quien la escribió sí la ve', async () => {
  const { a, b, space } = await t.pair();
  const note = await t.insertNote(a, space, b, { content: 'Sorpresa', music_url: YT });
  assert.deepEqual(ids(await playlist(a, space)), [note.id], 'el autor ve la de sus noticas entregadas');
  assert.deepEqual(await playlist(b, space), [], 'la otra persona, todavía no');
  await open(b, note);
  assert.deepEqual(ids(await playlist(b, space)), [note.id], 'abierta, sale');
  // La lectura es de cada quien: haber abierto una no abre la otra.
  const reply = await t.insertNote(b, space, a, { content: 'Respuesta', music_url: SP });
  assert.deepEqual(ids(await playlist(b, space)).sort(), [note.id, reply.id].sort(), 'b abrió la de a y escribió la suya');
  assert.deepEqual(ids(await playlist(a, space)), [note.id], 'a escribió la primera y todavía no abre la respuesta');
  await open(a, reply);
  assert.deepEqual(ids(await playlist(a, space)).sort(), [note.id, reply.id].sort());
});

test('playlist: el destinatario no ve una canción de una notica recibida sin abrir aunque el autor la haya editado', async () => {
  const { a, b, space } = await t.pair();
  const note = await t.insertNote(a, space, b, { content: 'Hola', music_url: YT });
  await t.call(a, `update public.notes set music_url = $2 where id = $1`, [note.id, SP]);
  assert.deepEqual(await playlist(b, space), []);
  assert.equal((await playlist(a, space))[0].music_url, SP);
});

test('playlist: ni programadas, ni borradores, ni lo que no es una canción de YouTube o Spotify', async () => {
  const { a, b, space } = await t.pair();
  const sealed = await t.insertNote(a, space, b, { content: 'Sellada', music_url: YT, scheduled_at: inHours(2) });
  const draft = await t.insertNote(a, space, b, { content: 'Borrador', music_url: YT, status: 'draft' });
  const tiktok = await t.insertNote(a, space, b, { content: 'TikTok', music_url: 'https://www.tiktok.com/@alguien/video/7234567890123456789' });
  const apple = await t.insertNote(a, space, b, { content: 'Apple', music_url: 'https://music.apple.com/co/album/algo/123' });
  const lookalike = await t.insertNote(a, space, b, { content: 'Parecido', music_url: 'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ' });
  const plain = await t.insertNote(a, space, b, { content: 'Sin enlace' });
  const ok = await t.insertNote(a, space, b, { content: 'Esta sí', music_url: YT });
  for (const n of [tiktok, apple, lookalike, plain, ok]) await open(b, n);

  for (const user of [a, b]) assert.deepEqual(ids(await playlist(user, space)), [ok.id], 'solo la entregada con canción');
  assert.ok(sealed.id && draft.id);
});

test('playlist: la programada entra en la lista al llegar su hora, no antes', async () => {
  const { a, b, space } = await t.pair();
  const soon = await t.insertNote(a, space, b, { content: 'En un ratico', music_url: YT, scheduled_at: new Date(Date.now() + 1500).toISOString() });
  assert.deepEqual(await playlist(a, space), [], 'antes de su hora, ni para quien la escribió');
  await new Promise((r) => setTimeout(r, 1900));
  assert.deepEqual(ids(await playlist(a, space)), [soon.id]);
  assert.deepEqual(await playlist(b, space), [], 'la otra persona todavía no la abre');
  await open(b, soon);
  assert.deepEqual(ids(await playlist(b, space)), [soon.id]);
});

test('playlist: una notica borrada o sin su enlace deja de aparecer; las dedicatorias no dependen de ella', async () => {
  const { a, b, space } = await t.pair();
  const gone = await t.insertNote(a, space, b, { content: 'Borrada', music_url: YT });
  const edited = await t.insertNote(a, space, b, { content: 'Editada', music_url: SP });
  await open(b, gone); await open(b, edited);
  const d = await dedicate(a, space);
  assert.equal((await playlist(b, space)).length, 3);

  await t.call(a, `delete from public.notes where id = $1`, [gone.id]);
  await t.call(a, `update public.notes set music_url = null where id = $1`, [edited.id]);
  assert.deepEqual(ids(await playlist(b, space)), [d.id]);
});

test('playlist: lo de otro espacio no sale, ni pidiéndolo a mano; cada espacio muestra lo suyo', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const outsider = await t.newUser();
  const mine = await dedicate(a, space);
  const note = await t.insertNote(a, space, b, { content: 'Nuestra', music_url: SP });
  await open(b, note);
  const theirs = await dedicate(other.a, other.space, SP);

  assert.deepEqual(await playlist(other.a, space), [], 'otro espacio pidiendo el mío');
  assert.deepEqual(await playlist(outsider, space), [], 'una cuenta sin espacio');
  assert.deepEqual(await playlist(a, other.space), [], 'yo pidiendo el de otros');
  assert.deepEqual(ids(await playlist(other.a, other.space)), [theirs.id]);
  assert.deepEqual(ids(await playlist(a, space)).sort(), [mine.id, note.id].sort());

  // Quien está en dos espacios ve en cada uno solo lo de ese espacio.
  const second = await t.createSpace(a);
  const there = await dedicate(a, second, SP);
  assert.deepEqual(ids(await playlist(a, second)), [there.id]);
  assert.ok(!ids(await playlist(a, space)).includes(there.id));
});

test('playlist: el tope pedido va de 1 a 1000 y el orden es estable', async () => {
  const { a, space } = await t.pair();
  await bulk(space, a, 105);
  assert.equal((await playlist(a, space, 3)).length, 3);
  assert.equal((await playlist(a, space, 100)).length, 100);
  assert.equal((await playlist(a, space, 105)).length, 105);
  assert.equal((await playlist(a, space, 0)).length, 1, 'un tope inválido no deja la lista sin límite');
  assert.equal((await playlist(a, space, -4)).length, 1);
  assert.equal((await playlist(a, space, null)).length, 100, 'sin tope, 100');
  const rows = await playlist(a, space, 105);
  const times = rows.map((r) => r.created_at.getTime());
  assert.deepEqual(times, [...times].sort((x, y) => y - x));
  assert.deepEqual(ids(rows), ids(await playlist(a, space, 105)), 'dos cargas, el mismo orden');
});

test('playlist: con más de 100 canciones, una notica vieja ya abierta se alcanza pidiendo más', async () => {
  const { a, b, space } = await t.pair();
  await bulk(space, a, 130);
  const old = await oldNote(a, space, b, 60);
  const sealed = await oldNote(a, space, b, 90, { music_url: YT }); // vieja, pero b no la abre
  await open(b, old);

  for (const user of [a, b]) {
    const first = await playlist(user, space, 100);
    assert.equal(first.length, 100);
    assert.ok(!ids(first).includes(old.id), 'queda más allá de la primera página');
    const more = await playlist(user, space, 200);
    assert.equal(more.length, user === a ? 132 : 131, 'a ve las dos noticas que escribió; b solo la que abrió');
    assert.ok(ids(more).includes(old.id));
    assert.equal(more.find((r) => r.id === old.id).source, 'note');
    assert.deepEqual(ids(more).slice(0, 100), ids(first), 'la primera página es el inicio de la siguiente');
  }
  assert.ok(!ids(await playlist(b, space, 1000)).includes(sealed.id), 'sin abrir sigue sin salir, por mucho que se pida');
});

test('playlist: no devuelve más de 1000 filas por mucho que se pida', async () => {
  const { a, b, space } = await t.pair();
  await bulk(space, a, 500);
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(
      `insert into public.notes (space_id, author_id, recipient_id, content, status, delivered_at, music_url)
       select $1, $2, $3, 'x', 'sent', now() - make_interval(days => 1 + g), $4 from generate_series(1, 520) g`,
      [space, a, b, SP]);
    await c.query('commit');
  } finally {
    c.release();
  }
  assert.equal((await playlist(a, space, 5000)).length, 1000);
  assert.equal((await playlist(a, space, 1000)).length, 1000);
  assert.equal((await playlist(a, space, 999)).length, 999);
  // b no abrió ninguna: solo ve las 500 dedicatorias.
  assert.equal((await playlist(b, space, 5000)).length, 500);
});

test('playlist: a igual instante el orden es por id (el mismo desempate que lib/playlist.ts)', async () => {
  const { a, space } = await t.pair();
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query(
      `insert into public.dedications (space_id, author_id, music_url, created_at)
       select $1, $2, $3, '2026-01-01T00:00:00Z' from generate_series(1, 12)`,
      [space, a, YT]);
    await c.query('commit');
  } finally {
    c.release();
  }
  const rows = await playlist(a, space);
  assert.deepEqual(ids(rows), [...ids(rows)].sort(), 'id ascendente, comparado como texto igual que en JavaScript');
});

test('playlist: el mensaje de una notica es una sola línea de hasta 140 caracteres', async () => {
  const { a, b, space } = await t.pair();
  const short = await t.insertNote(a, space, b, { content: '  Hola\n\n   mundo \t  bonito  ', music_url: YT });
  const long = await t.insertNote(a, space, b, { content: `${'palabra '.repeat(40)}final`, music_url: SP });
  const bare = await t.insertNote(a, space, b, { content: '\n\n', music_url: YT });
  const rows = await playlist(a, space);
  const messageOf = (n) => rows.find((r) => r.id === n.id).message;
  assert.equal(messageOf(short), 'Hola mundo bonito');
  assert.ok(messageOf(long).length <= 140 && messageOf(long).endsWith('…'));
  assert.equal(messageOf(bare), null, 'sin texto no hay mensaje');
});

test('playlist: el recorte cuenta puntos de código, no unidades: un emoji vale uno y no se parte', async () => {
  const { a, b, space } = await t.pair();
  const notes = [];
  for (const c of MESSAGE_CASES) notes.push([c, await t.insertNote(a, space, b, { content: c.content, music_url: YT })]);
  const rows = await playlist(a, space);
  for (const [c, n] of notes) {
    const got = rows.find((r) => r.id === n.id).message;
    assert.equal(got, c.message, c.name);
    if (got !== null) assert.ok(Array.from(got).length <= 140, `${c.name}: hasta 140 puntos de código`);
    assert.equal(got === null ? 0 : (await t.admin(`select char_length($1::text) as n`, [got]))[0].n, got === null ? 0 : Array.from(got).length, `${c.name}: char_length y JavaScript cuentan igual`);
  }
});

test('dedicatorias: el mensaje de 140 se cuenta en puntos de código (140 emojis valen, 141 no)', async () => {
  const { a, space } = await t.pair();
  const ok = await dedicate(a, space, YT, '😀'.repeat(140));
  assert.equal(Array.from(ok.message).length, 140);
  await assert.rejects(dedicate(a, space, YT, '😀'.repeat(141)), /dedications_message_check/);
});

test('playlist: archivar una notica no la saca de la lista, y las repetidas siguen siendo repetidas', async () => {
  const { a, b, space } = await t.pair();
  const one = await t.insertNote(a, space, b, { content: 'Una', music_url: YT });
  const two = await t.insertNote(a, space, b, { content: 'Dos', music_url: YT });
  const dedication = await dedicate(b, space, YT, 'La misma');
  await t.call(a, `update public.notes set author_archived_at = now() where id = $1`, [one.id]);
  assert.ok((await t.admin(`select author_archived_at from public.notes where id = $1`, [one.id]))[0].author_archived_at, 'quedó archivada');
  await open(b, one); await open(b, two);
  for (const user of [a, b]) {
    const rows = await playlist(user, space);
    assert.deepEqual(ids(rows).sort(), [one.id, two.id, dedication.id].sort(), 'tres entradas con la misma canción: no se deduplica');
    assert.ok(rows.every((r) => r.music_url === YT));
  }
});

test('playlist: en un espacio en pausa se sigue leyendo', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  const note = await t.insertNote(a, space, b, { content: 'Con canción', music_url: SP });
  await open(b, note);
  await t.call(a, `select public.pause_space($1)`, [space]);
  for (const user of [a, b]) assert.deepEqual(ids(await playlist(user, space)).sort(), [d.id, note.id].sort());
});

// ---------------------------------------------------------------- Solo aditiva

test('la migración es solo aditiva: ninguna fila existente cambia', async () => {
  const fresh = await freshDatabase('noticas_dedications_additive_test');
  // Esta migración se busca por nombre: pueden venir otras después. Solo se aplican las anteriores y luego ella.
  const files = migrationFiles();
  const last = '20261221000000_dedicatorias.sql';
  const at = files.indexOf(last);
  assert.notEqual(at, -1, 'la migración existe');
  try {
    await fresh.apply(files.slice(0, at));
    const x = actors(fresh.db);
    const { a, b, space } = await x.pair();
    const note = await x.insertNote(a, space, b, { content: 'De antes', music_url: YT });
    await x.insertNote(b, space, a, { content: 'Sellada', scheduled_at: inHours(5) });
    await x.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, b]);
    await x.call(a, `insert into public.memories (space_id, created_by, title, song_url) values ($1,$2,'Un recuerdo',$3)`, [space, a, SP]);
    await x.call(a, `insert into public.vouchers (space_id, author_id, recipient_id, title) values ($1,$2,$3,'Café')`, [space, a, b]);
    await x.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Cine')`, [space, b]);

    const tables = ['notes', 'note_reads', 'note_attachments', 'note_reactions', 'favorites', 'memories', 'plans', 'vouchers', 'nudges', 'profiles', 'spaces', 'space_members', 'space_pauses', 'space_deletions', 'account_deletions', 'push_subscriptions', 'notification_preferences'];
    const snapshot = async () => {
      const out = {};
      for (const table of tables) out[table] = (await x.admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows from public.${table} t`))[0].rows;
      return out;
    };
    const columns = async () => (await x.admin(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> 'dedications' order by 1, ordinal_position`));
    const policies = async () => (await x.admin(`select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename <> 'dedications' order by 1, 2`));
    const before_ = { rows: await snapshot(), columns: await columns(), policies: await policies(), export: (await x.call(a, `select public.export_my_data() as d`))[0].d };

    await fresh.apply([last]);
    assert.deepEqual(await snapshot(), before_.rows, 'ni una fila cambió');
    assert.deepEqual(await columns(), before_.columns, 'ni una columna cambió');
    assert.deepEqual(await policies(), before_.policies, 'ni una política existente cambió');
    // Lo único que cambia de export_my_data es la clave nueva.
    const after_ = (await x.call(a, `select public.export_my_data() as d`))[0].d;
    const { dedications, ...rest } = after_;
    delete rest.exported_at;
    const was = { ...before_.export };
    delete was.exported_at;
    assert.deepEqual(dedications, []);
    assert.deepEqual(rest, was);
    assert.equal((await x.admin(`select count(*)::int as n from public.dedications`))[0].n, 0);
  } finally {
    await fresh.db.end();
  }
});
