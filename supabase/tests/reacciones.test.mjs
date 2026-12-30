// «Nuestra playlist»: reactions, comments, heard signal and pending items.
// Who reads and writes what (RLS and functions), limits, pause, cascades,
// export, and that the migration is additive only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actors, freshDatabase, inHours, migrationFiles, wait } from './helpers.mjs';

const MIGRATION = '20261228000000_canciones_reacciones.sql';
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const SP = 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl';
const PAUSED = /en pausa/;
const GONE = /ya no está en la playlist/;
const NEW_TABLES = ['song_feedback', 'song_listens', 'playlist_visits', 'playlist_news_baseline'];
let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_song_responses_test');
  await fresh.apply(migrationFiles());
  db = fresh.db;
  t = actors(db);
});
after(async () => { await db?.end(); });

const dedicate = (user, space, url = YT) =>
  t.call(user, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3) returning *`, [space, user, url]).then((r) => r[0]);
const open = (user, note) => t.call(user, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, user]);
const react = (user, space, source, id, reaction) => t.call(user, `select public.set_song_reaction($1,$2,$3,$4)`, [space, source, id, reaction]);
const comment = (user, space, source, id, text) => t.call(user, `select public.set_song_comment($1,$2,$3,$4)`, [space, source, id, text]);
const listen = async (user, space, source, id) => (await t.call(user, `select public.mark_song_heard($1,$2,$3) as ok`, [space, source, id]))[0].ok;
const responses = async (user, space, ids) => (await t.call(user, `select public.song_responses($1,$2::uuid[]) as d`, [space, ids]))[0].d;
const news = async (user, space) => {
  const d = (await t.call(user, `select public.playlist_news($1) as d`, [space]))[0].d;
  return { songs: d.new_songs, replies: d.new_replies, checkedAt: d.checked_at };
};
const counts = async (user, space) => { const n = await news(user, space); return [n.songs, n.replies]; };
const visit = async (user, space, until) => t.call(user, `select public.mark_playlist_seen($1,$2)`, [space, until ?? (await news(user, space)).checkedAt]);
const rows = async (table, space) => (await t.admin(`select count(*)::int as n from public.${table} where space_id = $1`, [space]))[0].n;
const readable = (user, table) => t.call(user, `select * from public.${table}`);

/** A delivered note from `a` to `b` with a song; unopened. */
const songNote = (a, space, b, extra = {}) => t.insertNote(a, space, b, { content: 'Con canción', music_url: SP, ...extra });

// ---------------------------------------------------------------- Permissions

test('las dos personas reaccionan y comentan; nadie más ve ni escribe', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  const outsider = await t.newUser();
  const d = await dedicate(a, space);
  await react(a, space, 'dedication', d.id, 'corazon');
  await comment(b, space, 'dedication', d.id, 'Me encantó');

  for (const user of [a, b]) {
    assert.equal((await readable(user, 'song_feedback')).filter((f) => f.space_id === space).length, 2);
    assert.equal((await responses(user, space, [d.id])).feedback.length, 2);
  }
  for (const user of [other.a, outsider]) {
    assert.equal((await t.call(user, `select * from public.song_feedback where space_id = $1`, [space])).length, 0);
    assert.deepEqual(await responses(user, space, [d.id]), { feedback: [], heard: [] });
    await assert.rejects(react(user, space, 'dedication', d.id, 'beso'), GONE);
    await assert.rejects(comment(user, space, 'dedication', d.id, 'Hola'), GONE);
    assert.equal(await listen(user, space, 'dedication', d.id), false);
    await visit(user, space, new Date().toISOString());
  }
  // Nor with their own space and someone else's song.
  await assert.rejects(react(other.a, other.space, 'dedication', d.id, 'beso'), GONE);
  await assert.rejects(react(a, space, 'note', d.id, 'beso'), GONE, 'con el origen cambiado');
  await assert.rejects(react(a, space, 'otra', d.id, 'beso'), GONE);
  assert.equal(await rows('song_feedback', space), 2);
  assert.equal(await rows('song_listens', space), 0);
  assert.equal(await rows('playlist_visits', space), 0, 'nadie de fuera deja visita');
});

test('authenticated no escribe las tablas directamente y anon no tiene nada', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  await react(b, space, 'dedication', d.id, 'beso');
  const anon = (sql) => t.as(null, (c) => c.query(sql), { role: 'anon' });
  for (const sql of [
    `insert into public.song_feedback (space_id, user_id, dedication_id, music_url, reaction, reacted_at) values ('${space}', '${a}', '${d.id}', '${YT}', 'beso', now())`,
    `update public.song_feedback set comment = 'x', commented_at = now()`,
    `delete from public.song_feedback`,
    `insert into public.song_listens (space_id, user_id, dedication_id, music_url) values ('${space}', '${b}', '${d.id}', '${YT}')`,
    `delete from public.song_listens`,
    `insert into public.playlist_visits (space_id, user_id) values ('${space}', '${a}')`,
    `update public.playlist_news_baseline set since = now()`,
    `truncate public.song_feedback`,
  ]) await assert.rejects(t.call(a, sql), /permission denied/, sql);
  // Internal functions cannot be called from outside.
  await assert.rejects(t.call(a, `select public.write_song_feedback($1,'dedication',$2,'reaction','beso')`, [space, d.id]), /permission denied/);
  await assert.rejects(t.call(a, `select * from public.song_for_viewer($1,'dedication',$2)`, [space, d.id]), /permission denied/);
  for (const sql of [
    ...NEW_TABLES.map((name) => `select * from public.${name}`),
    `select public.set_song_reaction('${space}', 'dedication', '${d.id}', 'beso')`,
    `select public.set_song_comment('${space}', 'dedication', '${d.id}', 'x')`,
    `select public.mark_song_heard('${space}', 'dedication', '${d.id}')`,
    `select public.heard_songs('${space}', array['${d.id}']::uuid[])`,
    `select public.song_responses('${space}', array['${d.id}']::uuid[])`,
    `select public.playlist_news('${space}')`,
    `select public.mark_playlist_seen('${space}')`,
    `select * from public.my_song_feedback('${space}')`,
  ]) await assert.rejects(anon(sql), /permission denied/, sql);
});

// ---------------------------------------------------------------- Rules

test('una reacción y un comentario por persona y canción; cada cosa se quita sin tocar la otra', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  const mine = async () => (await t.admin(`select * from public.song_feedback where dedication_id = $1 and user_id = $2`, [d.id, b]))[0];

  await react(b, space, 'dedication', d.id, 'corazon');
  const first = await mine();
  assert.equal(first.reaction, 'corazon');
  await wait(20);
  await react(b, space, 'dedication', d.id, 'corazon');
  assert.equal((await mine()).reacted_at.getTime(), first.reacted_at.getTime(), 'repetir lo mismo no es una novedad');
  await react(b, space, 'dedication', d.id, 'abrazo');
  assert.ok((await mine()).reacted_at > first.reacted_at);

  await comment(b, space, 'dedication', d.id, '  \n Qué linda \t ');
  assert.deepEqual([(await mine()).comment, (await mine()).reaction], ['Qué linda', 'abrazo']);
  await comment(b, space, 'dedication', d.id, 'Editado');
  assert.equal((await mine()).comment, 'Editado');
  assert.equal(await rows('song_feedback', space), 1);

  await react(b, space, 'dedication', d.id, null);
  assert.deepEqual([(await mine()).comment, (await mine()).reaction, (await mine()).reacted_at], ['Editado', null, null]);
  await comment(b, space, 'dedication', d.id, '   ');
  assert.equal(await mine(), undefined, 'sin nada, la fila se borra');
  await react(b, space, 'dedication', d.id, null);
  assert.equal(await rows('song_feedback', space), 0, 'quitar lo que no hay no crea filas');
});

test('el comentario llega a 140 puntos de código y la reacción es un valor del tipo', async () => {
  const { a, space } = await t.pair();
  const d = await dedicate(a, space);
  await comment(a, space, 'dedication', d.id, '😀'.repeat(140));
  await assert.rejects(comment(a, space, 'dedication', d.id, '😀'.repeat(141)), /hasta 140/);
  await assert.rejects(react(a, space, 'dedication', d.id, 'enojo'), /invalid input value for enum/);
  for (const kind of ['corazon', 'abrazo', 'sonrisa', 'beso', 'ternura']) await react(a, space, 'dedication', d.id, kind);
  assert.equal(await rows('song_feedback', space), 1);
});

test('de una notica sin abrir, quien la recibe no lee, no escribe, no escucha ni tiene pendientes', async () => {
  const { a, b, space } = await t.pair();
  const note = await songNote(a, space, b);
  await comment(a, space, 'note', note.id, 'Escúchala de noche');
  await react(a, space, 'note', note.id, 'beso');

  assert.equal((await readable(b, 'song_feedback')).length, 0);
  assert.deepEqual(await responses(b, space, [note.id]), { feedback: [], heard: [] });
  await assert.rejects(react(b, space, 'note', note.id, 'beso'), GONE);
  await assert.rejects(comment(b, space, 'note', note.id, 'x'), GONE);
  assert.equal(await listen(b, space, 'note', note.id), false);
  assert.deepEqual(await counts(b, space), [0, 0]);

  await open(b, note);
  assert.equal((await responses(b, space, [note.id])).feedback[0].comment, 'Escúchala de noche');
  await react(b, space, 'note', note.id, 'ternura');
  assert.equal(await listen(b, space, 'note', note.id), true);
  assert.deepEqual(await counts(b, space), [0, 0], 'una respuesta del autor a su propia canción no es de «mis canciones»');
  assert.deepEqual(await counts(a, space), [0, 1]);
});

test('programadas, borradores y enlaces que no son canciones no admiten nada', async () => {
  const { a, b, space } = await t.pair();
  const sealed = await songNote(a, space, b, { scheduled_at: inHours(2) });
  const draft = await songNote(a, space, b, { status: 'draft' });
  const tiktok = await songNote(a, space, b, { music_url: 'https://www.tiktok.com/@alguien/video/7234567890123456789' });
  await open(b, tiktok);
  for (const note of [sealed, draft, tiktok]) {
    for (const user of [a, b]) {
      await assert.rejects(react(user, space, 'note', note.id, 'beso'), GONE);
      assert.equal(await listen(user, space, 'note', note.id), false);
    }
  }
  assert.equal(await rows('song_feedback', space), 0);
});

test('si la notica cambia de canción, lo dicho sobre la anterior no pasa a la nueva', async () => {
  const { a, b, space } = await t.pair();
  const note = await songNote(a, space, b);
  await open(b, note);
  await react(b, space, 'note', note.id, 'beso');
  await comment(b, space, 'note', note.id, 'Sobre la primera');
  await listen(b, space, 'note', note.id);

  await t.call(a, `update public.notes set music_url = $2 where id = $1`, [note.id, YT]);
  for (const user of [a, b]) assert.deepEqual(await responses(user, space, [note.id]), { feedback: [], heard: [] });
  assert.deepEqual(await counts(a, space), [0, 0]);
  assert.equal((await readable(a, 'song_feedback')).filter((f) => f.note_id === note.id).length, 0);

  await react(b, space, 'note', note.id, 'abrazo');
  const [now] = (await responses(a, space, [note.id])).feedback;
  assert.deepEqual([now.reaction, now.comment], ['abrazo', null], 'el comentario anterior se soltó');
  assert.equal(await listen(b, space, 'note', note.id), true, 'la canción nueva se escucha por primera vez');
  assert.deepEqual((await responses(a, space, [note.id])).heard, [note.id]);
});

// ---------------------------------------------------------------- Heard signal

test('la escucha la ve solo quien puso la canción y no es una respuesta', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  assert.equal(await listen(a, space, 'dedication', d.id), false, 'tocar la propia no cuenta');
  assert.equal(await listen(b, space, 'dedication', d.id), true);
  assert.equal(await listen(b, space, 'dedication', d.id), false, 'ya estaba');
  assert.equal(await rows('song_listens', space), 1);

  assert.deepEqual((await responses(a, space, [d.id])).heard, [d.id]);
  assert.deepEqual((await responses(b, space, [d.id])).heard, []);
  assert.equal((await readable(a, 'song_listens')).length, 0, 'las escuchas ajenas no se leen de la tabla');
  assert.equal((await readable(b, 'song_listens')).length, 1);
  assert.deepEqual(await counts(a, space), [0, 0], 'escuchar no es pendiente');
});

test('en una notica, «ya la escuchó» obedece la regla de las lecturas; en una dedicatoria no', async () => {
  const heard = async (user, space, ids) => (await responses(user, space, ids)).heard.sort();
  const share = (user, value) => t.call(user, `update public.profiles set share_reads = $2 where id = $1`, [user, value]);
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  const note = await songNote(a, space, b);
  await open(b, note);
  await listen(b, space, 'dedication', d.id);
  await listen(b, space, 'note', note.id);
  assert.deepEqual(await heard(a, space, [d.id, note.id]), [d.id, note.id].sort());

  for (const user of [a, b]) {
    await share(user, false);
    assert.deepEqual(await heard(a, space, [d.id, note.id]), [d.id], 'alguien no comparte sus lecturas');
    await share(user, true);
  }

  // What was opened without sharing stays hidden even if sharing is enabled later.
  await share(b, false);
  const quiet = await songNote(a, space, b);
  await open(b, quiet);
  await listen(b, space, 'note', quiet.id);
  await share(b, true);
  assert.deepEqual(await heard(a, space, [quiet.id]), []);
});

// ---------------------------------------------------------------- Pending

test('cuentan las dedicatorias nuevas de la otra persona y sus respuestas a las mías, hasta visitar', async () => {
  const { a, b, space } = await t.pair();
  const mine = await dedicate(a, space);
  assert.deepEqual(await counts(a, space), [0, 0], 'lo propio no es pendiente');
  assert.deepEqual(await counts(b, space), [1, 0]);
  await songNote(a, space, b);
  assert.deepEqual(await counts(b, space), [1, 0], 'la canción de una notica ya la cuenta la notica sin abrir');

  await visit(b, space);
  assert.deepEqual(await counts(b, space), [0, 0]);
  await react(b, space, 'dedication', mine.id, 'beso');
  await comment(b, space, 'dedication', mine.id, 'Linda');
  assert.deepEqual(await counts(a, space), [0, 1], 'reacción y comentario en la misma canción: una');
  await react(a, space, 'dedication', mine.id, 'abrazo');
  assert.deepEqual(await counts(b, space), [0, 0], 'no es una canción de b');

  await visit(a, space);
  assert.deepEqual(await counts(a, space), [0, 0]);
  await wait(10);
  await comment(b, space, 'dedication', mine.id, 'Editado');
  assert.deepEqual(await counts(a, space), [0, 1], 'un comentario editado vuelve a ser nuevo');
});

test('la visita es de cada quien, no retrocede ni se adelanta', async () => {
  const { a, b, space } = await t.pair();
  const other = await t.pair();
  await dedicate(a, space);
  await dedicate(other.a, other.space);
  const seen = async () => (await t.admin(`select seen_at from public.playlist_visits where space_id = $1 and user_id = $2`, [space, b]))[0].seen_at;

  await visit(b, space, inHours(48));
  // Compared on the database clock: the Node clock can trail it by a few milliseconds.
  const [{ ahead }] = await t.admin(`select seen_at > clock_timestamp() as ahead from public.playlist_visits where space_id = $1 and user_id = $2`, [space, b]);
  assert.equal(ahead, false, 'no al futuro');
  const at = await seen();
  await visit(b, space, '2001-01-01T00:00:00Z');
  assert.equal((await seen()).getTime(), at.getTime(), 'no hacia atrás');
  await dedicate(a, space, SP);
  assert.deepEqual(await counts(b, space), [1, 0], 'una visita «futura» no tapa lo que llegue después');
  assert.deepEqual(await counts(other.b, other.space), [1, 0], 'la visita de un espacio no limpia otro');
  assert.equal((await readable(a, 'playlist_visits')).length, 0, 'la visita ajena no se lee');
  assert.deepEqual(await counts(other.b, space), [0, 0]);
});

// ---------------------------------------------------------------- Pause

test('en pausa no se reacciona, comenta, quita ni anota; todo se sigue leyendo y la visita limpia', async () => {
  const { a, b, space } = await t.pair();
  const d = await dedicate(a, space);
  const quiet = await dedicate(a, space, SP);
  await react(b, space, 'dedication', d.id, 'beso');
  await comment(b, space, 'dedication', d.id, 'Antes');
  await t.call(a, `select public.pause_space($1)`, [space]);

  for (const user of [a, b]) await assert.rejects(react(user, space, 'dedication', d.id, 'abrazo'), PAUSED);
  await assert.rejects(react(b, space, 'dedication', d.id, null), PAUSED);
  await assert.rejects(comment(b, space, 'dedication', d.id, null), PAUSED);
  assert.equal(await listen(b, space, 'dedication', quiet.id), false);
  assert.equal(await rows('song_listens', space), 0);
  for (const user of [a, b]) assert.equal((await responses(user, space, [d.id])).feedback[0].comment, 'Antes');
  await visit(a, space);
  assert.deepEqual(await counts(a, space), [0, 0]);

  await t.call(a, `select public.resume_space($1)`, [space]);
  await react(b, space, 'dedication', d.id, 'abrazo');
  assert.equal(await listen(b, space, 'dedication', quiet.id), true);
});

// ---------------------------------------------------------------- Deletion

/** Two songs (dedicated and from a note) with responses, listens and visits. */
async function lively() {
  const world = await t.pair();
  const { a, b, space } = world;
  const d = await dedicate(a, space);
  const note = await songNote(a, space, b);
  await open(b, note);
  for (const [source, id] of [['dedication', d.id], ['note', note.id]]) {
    await react(a, space, source, id, 'beso');
    await comment(b, space, source, id, 'Sí');
    await listen(b, space, source, id);
  }
  await visit(a, space);
  await visit(b, space);
  return { ...world, d, note };
}
const left = async (space) => Promise.all(['song_feedback', 'song_listens', 'playlist_visits'].map((name) => rows(name, space)));
const orphans = async () => (await t.admin(`select
  (select count(*) from public.song_feedback f where not exists (select 1 from public.spaces s where s.id = f.space_id))
  + (select count(*) from public.song_listens l where not exists (select 1 from public.profiles p where p.id = l.user_id))
  + (select count(*) from public.playlist_visits v where not exists (select 1 from public.spaces s where s.id = v.space_id)) as n`))[0].n;

test('quitar una dedicatoria o borrar una notica se lleva sus respuestas y escuchas', async () => {
  const { a, space, d, note } = await lively();
  assert.deepEqual(await left(space), [4, 2, 2]);
  await t.call(a, `delete from public.dedications where id = $1`, [d.id]);
  assert.deepEqual(await left(space), [2, 1, 2]);
  await t.call(a, `delete from public.notes where id = $1`, [note.id]);
  assert.deepEqual(await left(space), [0, 0, 2]);
});

test('borrar el espacio se lleva todo', async () => {
  const { a, b, space } = await lively();
  const keep = await lively();
  await t.call(a, `select public.request_space_deletion($1)`, [space]);
  await t.call(b, `select public.approve_space_deletion($1)`, [space]);
  await t.admin(`update public.space_deletions set purge_after = now() - interval '1 second' where space_id = $1`, [space]);
  assert.equal((await t.service(`select public.purge_due_space($1) as done`, [space]))[0].done, true);
  assert.deepEqual(await left(space), [0, 0, 0]);
  assert.deepEqual(await left(keep.space), [4, 2, 2]);
  assert.equal(Number(await orphans()), 0);
});

test('borrar una cuenta, y después la otra, no se frena por estas tablas', async () => {
  const { a, b, space } = await lively();
  const purge = async (user) => {
    await t.call(user, `select public.schedule_account_deletion()`);
    await t.admin(`update public.account_deletions set purge_after = now() - interval '1 second' where user_id = $1`, [user]);
    assert.equal((await t.service(`select public.purge_due_account($1) as done`, [user]))[0].done, true);
  };
  await purge(a);
  assert.deepEqual(await left(space), [0, 0, 1], 'sus canciones y lo que dijo se fueron; queda la visita de b');
  await purge(b);
  assert.deepEqual(await left(space), [0, 0, 0]);
  assert.equal(Number(await orphans()), 0);
});

// ---------------------------------------------------------------- Export

test('«Descargar mis datos» trae lo propio y no lo de la otra persona', async () => {
  const { a, b, space, d } = await lively();
  const exported = async (user) => (await t.call(user, `select public.export_my_data($1) as d`, [space]))[0].d;
  const mine = await exported(b);
  assert.deepEqual(mine.song_feedback.map((f) => [f.user_id, f.comment]), [[b, 'Sí'], [b, 'Sí']]);
  assert.equal(mine.song_listens.length, 2);
  assert.ok(mine.song_listens.every((l) => l.user_id === b));
  assert.deepEqual(mine.playlist_visits.map((v) => v.user_id), [b]);
  const theirs = await exported(a);
  assert.equal(theirs.song_listens.length, 0);
  assert.ok(theirs.song_feedback.every((f) => f.user_id === a && f.reaction === 'beso'));
  assert.equal(theirs.dedications[0].id, d.id, 'lo de antes sigue en la descarga');
});

test('«Descargar mis datos» trae lo que dije aunque la notica cambie de canción, y nadie más lo ve', async () => {
  const { a, b, space } = await t.pair();
  const outsider = await t.newUser();
  const note = await songNote(a, space, b);
  await comment(a, space, 'note', note.id, 'Del autor');
  const exported = async (user, scope = space) => (await t.call(user, `select public.export_my_data($1) as d`, [scope]))[0].d
    .song_feedback.map((f) => [f.user_id, f.comment, f.music_url]);
  const own = (user) => t.call(user, `select * from public.my_song_feedback($1)`, [space]);
  assert.deepEqual(await exported(b), [], 'sin abrirla no sale nada de la otra persona');

  await open(b, note);
  await comment(b, space, 'note', note.id, 'Sobre la primera');
  await t.call(a, `update public.notes set music_url = $2 where id = $1`, [note.id, YT]);

  for (const scope of [space, null]) {
    assert.deepEqual(await exported(b, scope), [[b, 'Sobre la primera', SP]]);
    assert.deepEqual(await exported(a, scope), [[a, 'Del autor', SP]]);
  }
  // Stale feedback stays hidden from the playlist and from the table.
  for (const user of [a, b]) {
    assert.deepEqual((await responses(user, space, [note.id])).feedback, []);
    assert.equal((await readable(user, 'song_feedback')).filter((f) => f.note_id === note.id).length, 0);
    assert.deepEqual((await own(user)).map((f) => f.user_id), [user]);
  }
  assert.deepEqual(await own(outsider), []);
});

// ---------------------------------------------------------------- Additive only

test('la migración es solo aditiva, va en una transacción y lo de antes no queda pendiente', async () => {
  const text = readFileSync(new URL(`../migrations/${MIGRATION}`, import.meta.url), 'utf8').replace(/\r/g, '');
  assert.match(text, /\nbegin;\n/);
  assert.match(text, /\ncommit;\n$/);

  const fresh = await freshDatabase('noticas_song_responses_additive_test');
  const files = migrationFiles();
  const at = files.indexOf(MIGRATION);
  assert.notEqual(at, -1, 'la migración existe');
  try {
    await fresh.apply(files.slice(0, at));
    const x = actors(fresh.db);
    const { a, b, space } = await x.pair();
    const note = await x.insertNote(a, space, b, { content: 'De antes', music_url: YT });
    await x.call(b, `insert into public.note_reads (note_id, user_id) values ($1,$2)`, [note.id, b]);
    await x.call(a, `insert into public.note_reads (note_id, user_id) values ($1,$2) on conflict do nothing`, [note.id, a]).catch(() => {});
    await x.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3)`, [space, a, SP]);
    await x.call(b, `insert into public.plans (space_id, created_by, description) values ($1,$2,'Cine')`, [space, b]);

    const tables = (await x.admin(`select tablename from pg_tables where schemaname = 'public' order by 1`)).map((r) => r.tablename);
    const skip = `(${NEW_TABLES.map((n) => `'${n}'`).join(',')})`;
    const snapshot = async () => {
      const out = {};
      for (const table of tables) out[table] = (await x.admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) as rows from public.${table} t`))[0].rows;
      return out;
    };
    const shape = async () => ({
      columns: await x.admin(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name not in ${skip} order by 1, ordinal_position`),
      policies: await x.admin(`select tablename, policyname, cmd, qual, with_check from pg_policies where tablename not in ${skip} order by 1, 2`),
      grants: await x.admin(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name not in ${skip} order by 1, 2, 3`),
      triggers: await x.admin(`select c.relname, g.tgname from pg_trigger g join pg_class c on c.oid = g.tgrelid where not g.tgisinternal and c.relname not in ${skip} order by 1, 2`),
    });
    const functions = async () => (await x.admin(`select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as def, p.proacl::text as acl
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`));
    const exportData = async () => { const d = (await x.call(a, `select public.export_my_data() as d`))[0].d; delete d.exported_at; return d; };

    const before_ = { rows: await snapshot(), shape: await shape(), functions: await functions(), export: await exportData() };
    await fresh.apply([MIGRATION]);
    assert.deepEqual(await snapshot(), before_.rows, 'ni una fila cambió');
    assert.deepEqual(await shape(), before_.shape, 'tablas, políticas, permisos y triggers existentes intactos');
    const now = new Map((await functions()).map((f) => [f.name, f]));
    for (const old of before_.functions) {
      if (old.name.startsWith('export_my_data(')) assert.equal(now.get(old.name).acl, old.acl);
      else assert.deepEqual(now.get(old.name), old, old.name);
    }
    const data = await exportData();
    for (const key of ['song_feedback', 'song_listens', 'playlist_visits']) {
      assert.deepEqual(data[key], [], key);
      delete data[key];
    }
    assert.deepEqual(data, before_.export, 'la descarga conserva todo');

    // Pre-existing content is not pending on the day this ships.
    const pending = async (user) => {
      const d = (await x.call(user, `select public.playlist_news($1) as d`, [space]))[0].d;
      return [d.new_songs, d.new_replies];
    };
    for (const user of [a, b]) assert.deepEqual(await pending(user), [0, 0]);
    await x.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3)`, [space, a, YT]);
    assert.deepEqual(await pending(b), [1, 0], 'lo de después sí');
  } finally {
    await fresh.db.end();
  }
});
