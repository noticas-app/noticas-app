// «Nosotros» contra PostgreSQL: cada quien escribe solo su ficha, la leen solo
// las personas del espacio y se va cuando se va la membresía.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { actors, freshDatabase, migrationFiles } from './helpers.mjs';

const DENIED = /permission denied/;
const RLS = /row-level security/;

let db; let t;

before(async () => {
  const fresh = await freshDatabase('noticas_cards_test');
  ({ db } = fresh);
  await fresh.apply(migrationFiles());
  t = actors(db);
});
after(async () => { await db?.end(); });

/** `base`: lo inventado que la persona tenía a la vista al abrir el formulario. */
const save = (user, space, fields = {}, extras = null, base = null) =>
  t.call(user, `select public.save_profile_card($1,$2::jsonb,$3::jsonb,$4::jsonb)`,
    [space, JSON.stringify(fields), extras && JSON.stringify(extras), base && JSON.stringify(base)]);
const card = async (space, user) => (await t.admin(`select fields, extras, birthday::text as birthday, updated_at from public.profile_cards where space_id = $1 and user_id = $2`, [space, user]))[0];
const cards = (who, space) => t.call(who, `select user_id, fields from public.profile_cards where space_id = $1`, [space]);

test('cada quien llena la suya y las dos personas la leen; nadie de fuera, y anon nada', async () => {
  const { a, b, space } = await t.pair();
  const outsider = (await t.pair()).a;
  await save(a, space, { food: 'Lasaña', color: 'Verde' });
  await save(b, space, { food: 'Sushi' });
  assert.equal((await cards(a, space)).length, 2);
  assert.equal((await cards(b, space)).find((c) => c.user_id === a).fields.food, 'Lasaña');
  assert.deepEqual(await cards(outsider, space), []);
  const anon = (sql) => t.as(null, async (c) => (await c.query(sql)).rows, { role: 'anon' });
  await assert.rejects(anon(`select * from public.profile_cards`), DENIED);
  await assert.rejects(anon(`select public.save_profile_card('${space}')`), DENIED);
});

test('nadie escribe la ficha ajena: ni la otra persona ni alguien de fuera', async () => {
  const { a, b, space } = await t.pair();
  const outsider = (await t.pair()).a;
  await save(a, space, { food: 'Lasaña' });
  const before_ = await card(space, a);

  assert.deepEqual(await t.call(b, `update public.profile_cards set fields = '{"food":"Otra"}' where space_id = $1 and user_id = $2 returning *`, [space, a]), []);
  assert.deepEqual(await t.call(outsider, `update public.profile_cards set fields = '{}' where space_id = $1 returning *`, [space]), []);
  for (const who of [a, b]) await assert.rejects(t.call(who, `delete from public.profile_cards where space_id = $1`, [space]), DENIED);
  const fresh = await t.pair();
  await assert.rejects(t.call(fresh.b, `insert into public.profile_cards (space_id, user_id, fields) values ($1,$2,'{"food":"x"}')`, [fresh.space, fresh.a]), RLS);
  await assert.rejects(save(outsider, space, { food: 'Intruso' }), RLS);
  // La función guarda siempre como quien llama: B solo crea la suya.
  await save(b, space, { food: 'Sushi' });
  assert.deepEqual(await card(space, a), before_);
});

test('la ficha no cambia de dueño ni de espacio', async () => {
  const { a, b, space } = await t.pair();
  await save(a, space, { food: 'x' });
  await assert.rejects(t.call(a, `update public.profile_cards set user_id = $2 where space_id = $1 and user_id = $3`, [space, b, a]), /no cambia de persona/);
  const second = await t.createSpace(a);
  await assert.rejects(t.call(a, `update public.profile_cards set space_id = $2 where space_id = $1`, [space, second]), /no cambia de persona/);
});

test('guardar una parte no pisa el resto; vaciar quita', async () => {
  const { a, space } = await t.pair();
  await save(a, space, { food: 'Lasaña', fruit: 'Mango', birthday: '1995-03-14' }, [{ label: 'Apodo del gato', value: 'Mono' }]);
  await save(a, space, { color: 'Verde' });
  let c = await card(space, a);
  assert.deepEqual(c.fields, { food: 'Lasaña', fruit: 'Mango', color: 'Verde' });
  assert.equal(c.birthday, '1995-03-14');
  assert.equal(c.extras.length, 1);

  await save(a, space, { food: '', fruit: 'Lulo' });
  c = await card(space, a);
  assert.deepEqual(c.fields, { fruit: 'Lulo', color: 'Verde' });
  assert.equal(c.birthday, '1995-03-14', 'no se mandó: no se toca');

  await save(a, space, { birthday: '' }, [], c.extras);
  c = await card(space, a);
  assert.equal(c.birthday, null);
  assert.deepEqual(c.extras, []);
});

const item = (label, value = label) => ({ label, value });
const extrasOf = async (space, user) => (await card(space, user)).extras;

test('lo inventado no pisa lo que se guardó desde otro lado mientras el formulario estaba abierto', async () => {
  const { a, space } = await t.pair();
  const [uno, dos, tres, cuatro] = ['uno', 'dos', 'tres', 'cuatro'].map((x) => item(x));
  await save(a, space, {}, [uno, dos], []);
  // En otro teléfono se agrega «tres».
  await save(a, space, {}, [uno, dos, tres], [uno, dos]);
  // El formulario viejo (que vio uno y dos) agrega «cuatro».
  await save(a, space, {}, [uno, dos, cuatro], [uno, dos]);
  assert.deepEqual(await extrasOf(space, a), [uno, dos, cuatro, tres]);
  // Quitar quita; lo que otro formulario ya quitó no vuelve.
  await save(a, space, {}, [dos, cuatro, tres], [uno, dos, cuatro, tres]);
  await save(a, space, {}, [uno, dos], [uno, dos]);
  assert.deepEqual(await extrasOf(space, a), [dos, cuatro, tres]);
  // Cambiar un dato reemplaza el anterior.
  await save(a, space, {}, [item('dos', 'nuevo'), cuatro, tres], [dos, cuatro, tres]);
  assert.deepEqual(await extrasOf(space, a), [item('dos', 'nuevo'), cuatro, tres]);
  // Sin decir qué se vio, no se quita nada.
  await save(a, space, {}, []);
  assert.equal((await extrasOf(space, a)).length, 3);

  const many = Array.from({ length: 7 }, (_, i) => item(`n${i}`));
  await save(a, space, {}, [item('dos', 'nuevo'), cuatro, tres, ...many], [item('dos', 'nuevo'), cuatro, tres]);
  await assert.rejects(save(a, space, {}, [uno], []), /más de 10/);
  assert.equal((await extrasOf(space, a)).length, 10);
});

test('p_extras nulo de SQL o de JSON deja lo inventado como estaba', async () => {
  const { a, space } = await t.pair();
  const call = (sql) => t.call(a, sql, [space]);
  // También al crear la ficha.
  await call(`select public.save_profile_card($1, '{"food":"Sopa"}', 'null'::jsonb, 'null'::jsonb)`);
  assert.deepEqual(await extrasOf(space, a), []);
  await save(a, space, {}, [item('uno')], []);
  for (const nothing of ['null::jsonb', `'null'::jsonb`]) {
    await call(`select public.save_profile_card($1, '{"color":"Azul"}', ${nothing}, ${nothing})`);
    assert.deepEqual(await extrasOf(space, a), [item('uno')], nothing);
  }
});

test('claves conocidas y textos con medida', async () => {
  const { a, space } = await t.pair();
  const bad = [
    [{ password: 'x' }], [{ food: 5 }], [{ food: { nested: true } }], [{ food: '   ' }],
    [{ food: 'x'.repeat(81) }], [{ goal: 'x'.repeat(301) }],
  ];
  for (const [fields] of bad) await assert.rejects(save(a, space, fields), /profile_cards_fields_check/, JSON.stringify(fields).slice(0, 40));
  const extras = [
    Array.from({ length: 11 }, (_, i) => ({ label: `n${i}`, value: 'v' })),
    [{ label: '', value: 'v' }], [{ label: 'n' }], [{ label: 'x'.repeat(41), value: 'v' }],
    [{ label: 'n', value: 'x'.repeat(201) }], [{ label: 'n', value: 'v', otro: 'x' }], ['texto'],
  ];
  for (const list of extras) await assert.rejects(save(a, space, {}, list), /profile_cards_extras_check/, JSON.stringify(list).slice(0, 40));
  await assert.rejects(save(a, space, {}, { label: 'n', value: 'v' }), /No pudimos leer/);
  await assert.rejects(t.call(a, `insert into public.profile_cards (space_id, user_id, fields) values ($1,$2,'[1]')`, [space, a]), /profile_cards_fields_check/);
  await assert.rejects(save(a, space, { birthday: '2999-01-01' }), /no puede ser una fecha futura/);
  await assert.rejects(save(a, space, { birthday: '1899-12-31' }), /profile_cards_birthday_check/);
  await assert.rejects(save(a, space, { birthday: 'ayer' }), /invalid input syntax/);
  await save(a, space, { food: '💛'.repeat(80), goal: 'x'.repeat(300), birthday: '2000-02-29' },
    Array.from({ length: 10 }, (_, i) => ({ label: `n${i}`, value: 'x'.repeat(200) })));
  assert.equal((await card(space, a)).extras.length, 10);
});

test('la fecha de cambio la pone la base', async () => {
  const { a, space } = await t.pair();
  await t.call(a, `insert into public.profile_cards (space_id, user_id, updated_at) values ($1,$2,'2000-01-01')`, [space, a]);
  assert.ok((await card(space, a)).updated_at.getFullYear() > 2020);
});

test('en pausa se lee pero no se cambia', async () => {
  const { a, b, space } = await t.pair();
  await save(a, space, { food: 'Lasaña' });
  await t.call(b, `select public.pause_space($1)`, [space]);
  await assert.rejects(save(a, space, { food: 'Otra' }), /en pausa/);
  await assert.rejects(save(b, space, { food: 'Sushi' }), /en pausa/);
  await assert.rejects(t.call(a, `update public.profile_cards set fields = '{}' where space_id = $1`, [space]), /en pausa/);
  assert.equal((await cards(b, space))[0].fields.food, 'Lasaña');
});

test('antes de que llegue la otra persona ya se puede llenar', async () => {
  const solo = await t.newUser();
  const space = await t.createSpace(solo);
  await save(solo, space, { food: 'Arepas' });
  assert.equal((await card(space, solo)).fields.food, 'Arepas');
});

test('la ficha se va con la membresía: cuenta borrada, espacio borrado', async () => {
  const first = await t.pair();
  await save(first.a, first.space, { food: 'A' });
  await save(first.b, first.space, { food: 'B' });
  await t.call(first.a, `select public.schedule_account_deletion()`);
  await t.admin(`update public.account_deletions set purge_after = now() - interval '1 minute' where user_id = $1`, [first.a]);
  assert.equal((await t.service(`select public.purge_due_account($1) as done`, [first.a]))[0].done, true);
  assert.equal(await card(first.space, first.a), undefined);
  assert.equal((await card(first.space, first.b)).fields.food, 'B');

  const second = await t.pair();
  await save(second.a, second.space, { food: 'A' });
  await t.call(second.a, `select public.request_space_deletion($1)`, [second.space]);
  await t.call(second.b, `select public.approve_space_deletion($1)`, [second.space]);
  await t.admin(`update public.space_deletions set purge_after = now() - interval '1 minute' where space_id = $1`, [second.space]);
  assert.equal((await t.service(`select public.purge_due_space($1) as done`, [second.space]))[0].done, true);
  assert.equal(await card(second.space, second.a), undefined);

  // Si algún día alguien pudiera salirse, su ficha no quedaría atrás.
  const third = await t.pair();
  await save(third.b, third.space, { food: 'B' });
  await t.admin(`delete from public.space_members where space_id = $1 and user_id = $2`, [third.space, third.b]);
  assert.equal(await card(third.space, third.b), undefined);
  assert.deepEqual(await cards(third.b, third.space), []);
});

test('«Descargar mis datos» trae solo la ficha propia', async () => {
  const { a, b, space } = await t.pair();
  await save(a, space, { food: 'De A' });
  await save(b, space, { food: 'De B' });
  const data = (await t.call(a, `select public.export_my_data($1) as d`, [space]))[0].d;
  assert.deepEqual(data.profile_cards.map((c) => c.fields.food), ['De A']);
  assert.deepEqual(data.commitments, []);
  assert.deepEqual((await t.call(a, `select public.export_my_data($1) as d`, [(await t.pair()).space]))[0].d.profile_cards, []);
});

// ------------------------------------------- apartados nuevos (20261224000003)

const NEW_FIELDS_MIGRATION = '20261224000003_nosotros_campos.sql';
const NEW_KEYS = [
  'fears', 'dislikes', 'makes_me_sad', 'stresses_me', 'never_do',
  'when_angry', 'need_when_angry',
  'important_people', 'childhood_memory', 'proud_of',
  'sleep_schedule', 'wake_me',
  'like_about_you', 'favorite_memory_with_you',
];
const OLD_SHORT = [
  'nickname', 'zodiac', 'birthplace',
  'food', 'fruit', 'juice', 'drink', 'dessert', 'ice_cream', 'candy', 'restaurant',
  'color', 'flower', 'song', 'artist', 'movie', 'series', 'book', 'animal', 'favorite_plan',
  'shirt_size', 'pants_size', 'shoe_size', 'ring_size', 'perfume',
];
const OLD_LONG = [
  'disliked_food', 'wishlist', 'makes_me_happy', 'bothers_me', 'comfort_me', 'love_language',
  'allergies', 'calms_me', 'dream_trip', 'goal', 'with_you',
];
const filled = (keys, value) => Object.fromEntries(keys.map((key) => [key, value]));

test('los apartados nuevos se guardan hasta 300 caracteres y lo demás se sigue rechazando', async () => {
  const { a, b, space } = await t.pair();
  await save(a, space, filled(NEW_KEYS, '💛'.repeat(300)));
  const theirs = (await cards(b, space)).find((c) => c.user_id === a).fields;
  assert.deepEqual(Object.keys(theirs).sort(), [...NEW_KEYS].sort());

  for (const key of NEW_KEYS) {
    for (const value of ['x'.repeat(301), '   ', 5, { nested: true }]) {
      await assert.rejects(save(a, space, { [key]: value }), /profile_cards_fields_check/, `${key} ${JSON.stringify(value).slice(0, 20)}`);
    }
  }
  for (const key of ['password', 'fear', 'Fears', 'like_about_me']) {
    await assert.rejects(save(a, space, { [key]: 'x' }), /profile_cards_fields_check/, key);
  }
  await save(a, space, filled(NEW_KEYS, ''));
  assert.deepEqual((await card(space, a)).fields, {});
});

test('actualización: la ficha ya guardada sigue válida y la función conserva dueño y permisos', async () => {
  const fresh = await freshDatabase('noticas_cards_upgrade_test');
  try {
    const before = migrationFiles().filter((name) => name < NEW_FIELDS_MIGRATION);
    await fresh.apply(before);
    const u = actors(fresh.db);
    const { a, space } = await u.pair();
    const saveHere = (fields) => u.call(a, `select public.save_profile_card($1,$2::jsonb)`, [space, JSON.stringify(fields)]);
    const old = { ...filled(OLD_SHORT, 'x'.repeat(80)), ...filled(OLD_LONG, 'y'.repeat(300)) };
    await saveHere({ ...old, birthday: '1995-03-14' });
    await assert.rejects(saveHere({ fears: 'x' }), /profile_cards_fields_check/);

    const definition = async () => (await u.admin(`select p.proowner, p.proacl::text as acl, p.provolatile, p.prosecdef, p.proconfig,
        has_function_privilege('anon', p.oid, 'execute') as anon,
        has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
        has_function_privilege('service_role', p.oid, 'execute') as service_role
      from pg_proc p where p.oid = 'public.is_valid_card_fields(jsonb)'::regprocedure`))[0];
    const row = async () => (await u.admin(`select fields, extras, birthday::text as birthday, updated_at from public.profile_cards where user_id = $1`, [a]))[0];
    const [definitionBefore, rowBefore] = [await definition(), await row()];

    await fresh.apply([NEW_FIELDS_MIGRATION]);

    assert.deepEqual(await definition(), definitionBefore);
    assert.deepEqual([definitionBefore.anon, definitionBefore.authenticated, definitionBefore.service_role], [false, true, true]);
    assert.deepEqual(await row(), rowBefore, 'la migración no toca datos');
    assert.equal((await u.admin(`select bool_and(public.is_valid_card_fields(fields)) as ok from public.profile_cards`))[0].ok, true);
    // Las reglas de antes no cambian.
    for (const fields of [{ food: 'x'.repeat(81) }, { goal: 'x'.repeat(301) }, { password: 'x' }]) {
      await assert.rejects(saveHere(fields), /profile_cards_fields_check/, JSON.stringify(fields).slice(0, 40));
    }
    // Lo nuevo se suma sin pisar lo guardado.
    await saveHere({ fears: 'A las alturas' });
    assert.deepEqual((await row()).fields, { ...old, fears: 'A las alturas' });
    // Pegarla por error otra vez no rompe nada.
    await fresh.apply([NEW_FIELDS_MIGRATION]);
    assert.deepEqual(await definition(), definitionBefore);
  } finally {
    await fresh.db.end();
  }
});
