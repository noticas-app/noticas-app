// The six note reactions: the migration on a base in use (nothing changes, old
// reactions stay), and the new values under the existing rules and export.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, migrationFiles } from './helpers.mjs';

const MIGRATION = '20261230000000_noticas_reacciones.sql';
const OLD = ['corazon', 'abrazo', 'sonrisa', 'beso', 'ternura'];
const NEW = ['me_encanta', 'me_gusta', 'me_divierte', 'me_entristece', 'me_enoja', 'me_diablito'];
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
let db; let t; let apply; let a; let b; let space;
const notes = [];
let song; let snapshot;

const reactions = () => t.admin(`select * from public.note_reactions order by note_id`);
const feedback = () => t.admin(`select * from public.song_feedback order by id`);
const react = (user, note, kind) => t.call(user, `insert into public.note_reactions (note_id, user_id, reaction_type) values ($1,$2,$3)`, [note.id, user, kind]);
const change = (user, note, kind) => t.call(user, `update public.note_reactions set reaction_type = $3 where note_id = $1 and user_id = $2 returning reaction_type`, [note.id, user, kind]);
const songReaction = (user, kind) => t.call(user, `select public.set_song_reaction($1,'dedication',$2,$3)`, [space, song.id, kind]);
const exported = async (user) => (await t.call(user, `select public.export_my_data($1) as d`, [space]))[0].d;

before(async () => {
  const fresh = await freshDatabase('noticas_note_reactions_test');
  ({ db, apply } = fresh);
  t = actors(db);
  await apply(migrationFiles().filter((f) => f < MIGRATION));
  // Data from before: one note per earlier reaction and a reaction on a song.
  ({ a, b, space } = await t.pair());
  for (const kind of OLD) {
    const note = await t.insertNote(a, space, b);
    await react(b, note, kind);
    notes.push(note);
  }
  [song] = await t.call(a, `insert into public.dedications (space_id, author_id, music_url) values ($1,$2,$3) returning *`, [space, a, YT]);
  await songReaction(b, 'beso');
  snapshot = { reactions: await reactions(), feedback: await feedback(), export: await exported(b) };
  await apply([MIGRATION]);
});
after(async () => { await db?.end(); });

test('la migración solo agrega: ninguna fila cambia y los valores anteriores siguen', async () => {
  assert.deepEqual(await reactions(), snapshot.reactions);
  assert.deepEqual(await feedback(), snapshot.feedback);
  const values = (await t.admin(`select unnest(enum_range(null::public.reaction_kind))::text as v`)).map((r) => r.v);
  assert.deepEqual(values, [...OLD, ...NEW]);
  const now = await exported(b);
  assert.deepEqual(now.reactions, snapshot.export.reactions);
  assert.deepEqual(now.song_feedback, snapshot.export.song_feedback);
  assert.deepEqual(now.reactions.map((r) => r.reaction_type).sort(), [...OLD].sort());
});

test('pegarla otra vez no falla ni cambia nada', async () => {
  await apply([MIGRATION]);
  assert.deepEqual(await reactions(), snapshot.reactions);
});

test('una reacción anterior se cambia por una nueva y la descarga la incluye', async () => {
  for (const kind of NEW) {
    assert.deepEqual((await change(b, notes[0], kind)).map((r) => r.reaction_type), [kind]);
  }
  assert.ok((await exported(b)).reactions.some((r) => r.note_id === notes[0].id && r.reaction_type === 'me_diablito'));
  const fresh = await t.insertNote(a, space, b);
  await react(b, fresh, 'me_encanta');
  // Same rules as before: only the recipient reacts.
  const other = await t.insertNote(a, space, b);
  await assert.rejects(react(a, other, 'me_gusta'), /row-level security/);
});

test('en una canción, guardar solo el comentario no toca la reacción anterior', async () => {
  const [before] = await feedback();
  await t.call(b, `select public.set_song_comment($1,'dedication',$2,'La repetí')`, [space, song.id]);
  const [after] = await feedback();
  assert.deepEqual([after.reaction, after.reacted_at, after.comment], ['beso', before.reacted_at, 'La repetí']);
  assert.deepEqual((await exported(b)).song_feedback.map((f) => f.reaction), ['beso']);
});

test('una canción admite las nuevas: reemplazan la anterior, se leen, se descargan y quedan pendientes', async () => {
  const news = async () => (await t.call(a, `select public.playlist_news($1) as d`, [space]))[0].d;
  const [before] = await feedback();
  for (const kind of NEW) {
    await t.call(a, `select public.mark_playlist_seen($1,$2)`, [space, (await news()).checked_at]);
    assert.equal((await news()).new_replies, 0);
    await songReaction(b, kind);
    assert.equal((await news()).new_replies, 1, kind);
  }
  const [after] = await feedback();
  assert.deepEqual([after.reaction, after.comment, after.commented_at], ['me_diablito', before.comment, before.commented_at]);
  const [{ d }] = await t.call(a, `select public.song_responses($1,$2::uuid[]) as d`, [space, [song.id]]);
  assert.deepEqual(d.feedback.map((f) => f.reaction), ['me_diablito']);
  assert.deepEqual((await exported(b)).song_feedback.map((f) => f.reaction), ['me_diablito']);
});

test('la base sigue aceptando las anteriores en una canción', async () => {
  for (const kind of OLD) await songReaction(b, kind);
  assert.deepEqual((await feedback()).map((f) => f.reaction), ['ternura']);
});
