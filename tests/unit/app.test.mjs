// Pruebas del servidor sin Supabase ni dependencias nuevas: un cliente falso que
// registra las consultas. Los .ts se transpilan al vuelo con `typescript`.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const STUBS = {
  'server-only': '',
  '../supabase/server': `export const createSupabaseServerClient = async () => globalThis.fake.client;`,
  './supabase/server': `export const createSupabaseAdminClient = () => globalThis.fake.client;`,
  '../push': `export const notifyUser = async (...a) => { globalThis.fake.pushes.push(['user', ...a]); };
    export const notifyOnce = async (...a) => { globalThis.fake.pushes.push(['once', ...a]); };`,
  '../space-cookies': `export const readActiveSpace = async () => globalThis.fake.cookie;`,
  './env': `export const isPreviewMode = () => false;`,
  'web-push': `export const setVapidDetails = () => {};
    export const sendNotification = async (sub, payload, options) => { globalThis.fake.sent.push({ endpoint: sub.endpoint, options }); };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(STUBS, specifier)) return { url: `stub:${specifier}`, shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts')) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('stub:')) return { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true };
    if (url.endsWith('.ts')) {
      const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: 'module', source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'publica';
process.env.VAPID_PRIVATE_KEY = 'privada';
process.env.VAPID_SUBJECT = 'mailto:nadie@example.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'falsa';

const { SupabaseRepo } = await import('../../lib/data/supabase-repo.ts');
const { PAUSED_SPACE, STALE_SPACE } = await import('../../lib/data/repo.ts');
const { notifyOnce, notifyUser } = await import('../../lib/push.ts');
const { runPurge } = await import('../../lib/purge.ts');
const { isPushEndpoint } = await import('../../lib/push-endpoint.ts');
const { authorizedCron } = await import('../../lib/cron-auth.ts');
const { noteEditSchema, noteInputSchema, isMusicUrl } = await import('../../lib/validation.ts');
const { readReceipt, receiptLabel, editedLabel } = await import('../../lib/receipts.ts');
const { parseSong, validateOembed, THUMBNAIL_RULES, YOUTUBE_EMBED_ORIGIN, SPOTIFY_EMBED_ORIGIN } = await import('../../lib/song.ts');
const { fetchSongMeta } = await import('../../lib/song-meta.ts');

/** Cliente falso: filtra filas en memoria y anota cada consulta. */
function fakeClient(tables, { userId, rpc = {}, folders = {}, failRemove = () => false } = {}) {
  const log = [];
  const matches = (row, [op, column, value]) =>
    op === 'eq' ? row[column] === value
      : op === 'neq' ? row[column] !== value
        : op === 'is' ? (row[column] ?? null) === value
          : op === 'in' ? value.includes(row[column])
            : op === 'lte' ? row[column] <= value : true;
  const answer = (q) => {
    const rows = (tables[q.table] ??= []);
    const found = rows.filter((row) => q.filters.every((f) => matches(row, f)));
    let data = found;
    if (q.op === 'insert' || q.op === 'upsert') data = [{ id: 'nueva', ...q.payload }];
    if (q.op === 'update') found.forEach((row) => Object.assign(row, q.payload));
    if (q.op === 'delete') tables[q.table] = rows.filter((row) => !found.includes(row));
    return { data: q.single ? data[0] ?? null : data.map((row) => ({ ...row })), error: null, count: data.length };
  };
  const from = (table) => {
    const q = { table, op: 'select', filters: [], payload: null, single: false };
    log.push(q);
    const builder = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (res, rej) => Promise.resolve(answer(q)).then(res, rej);
        return (...args) => {
          if (['insert', 'update', 'delete', 'upsert'].includes(prop)) { q.op = prop; q.payload = args[0]; }
          else if (['eq', 'neq', 'is', 'in', 'lte', 'gte', 'not'].includes(prop)) q.filters.push([prop, ...args]);
          else if (prop === 'single' || prop === 'maybeSingle') q.single = true;
          return builder;
        };
      },
    });
    return builder;
  };
  const removed = [];
  return {
    log,
    removed,
    tables,
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from,
    rpc: async (name, args) => {
      log.push({ table: `rpc:${name}`, op: 'rpc', payload: args, filters: [] });
      return { data: rpc[name] ? rpc[name](args) : [], error: null };
    },
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        remove: async (paths) => (failRemove(paths) ? { error: { message: 'x' } } : (removed.push(...paths), { error: null })),
        createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, signedUrl: `https://firmada/${path}` })) }),
        list: async (folder) => ({ data: folders[folder] ?? [], error: null }),
      }),
    },
  };
}

const ME = 'yo';
const A = 'espacio-a';
const B = 'espacio-b';
const mine = (extra = {}) => ({ author_id: ME, created_by: ME, from_user: 'otra', to_user: ME, recipient_id: ME, status: 'sent', ...extra });

function world({ cookie = B, pauses = [] } = {}) {
  const client = fakeClient({
    space_members: [
      { space_id: A, user_id: ME }, { space_id: A, user_id: 'ana' },
      { space_id: B, user_id: ME }, { space_id: B, user_id: 'bea' },
    ],
    spaces: [{ id: A, paired_at: 'x' }, { id: B, paired_at: 'x' }],
    profiles: [{ id: ME, display_name: 'Yo' }, { id: 'ana', display_name: 'Ana' }, { id: 'bea', display_name: 'Bea' }],
    space_pauses: pauses, space_hidden: [], space_deletions: [], account_deletions: [],
    notes: [mine({ id: 'nota-a', space_id: A }), mine({ id: 'nota-b', space_id: B, delivered_at: '2020-01-01T00:00:00Z' })],
    memories: [mine({ id: 'recuerdo-a', space_id: A, photo_path: 'memories/a/f.jpg' })],
    plans: [mine({ id: 'plan-a', space_id: A })],
    vouchers: [mine({ id: 'vale-a', space_id: A })],
  }, { userId: ME });
  globalThis.fake = { client, cookie, pushes: [], sent: [] };
  return client;
}

const SCOPED = ['notes', 'memories', 'plans', 'vouchers', 'nudges'];
const unscoped = (log, space) => log.filter((q) => SCOPED.includes(q.table) && q.op !== 'insert'
  && !q.filters.some(([op, column, value]) => op === 'eq' && column === 'space_id' && value === space)
  && !q.filters.some(([op, column]) => op === 'neq' && column === 'space_id'));
const writes = (client) => client.log.filter((q) => ['insert', 'update', 'delete', 'upsert'].includes(q.op));

beforeEach(() => { world(); });

test('repo: todas las lecturas se acotan al espacio activo', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  assert.equal((await repo.getViewer()).spaceId, B);
  await repo.listReceived(); await repo.listSent(); await repo.listDrafts(); await repo.listSealed();
  await repo.listFavorites(); await repo.listMemories(); await repo.listPlans(); await repo.listVouchers();
  await repo.latestNudge(); await repo.exportData();
  assert.equal(await repo.getNote('nota-a'), null, 'una notica de otro espacio no se abre aquí');
  assert.deepEqual(unscoped(client.log, B), []);
  for (const q of client.log.filter((x) => x.table === 'rpc:sealed_notes' || x.table === 'rpc:export_my_data')) {
    assert.equal(q.payload.p_space, B);
  }
});

test('repo: la cookie solo elige entre los espacios propios', async () => {
  world({ cookie: 'espacio-ajeno' });
  assert.equal((await (await SupabaseRepo.create()).getViewer()).spaceId, A);
});

test('repo: escribir por id no alcanza lo de otro espacio y avisa que no pasó nada', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  for (const op of [
    () => repo.setArchived('nota-a', true),
    () => repo.deleteNote('nota-a'),
    () => repo.setReaction('nota-a', 'beso'),
    () => repo.setFavorite('nota-a', true),
    () => repo.markRead('nota-a'),
    () => repo.deleteMemory('recuerdo-a'),
    () => repo.setPlanDone('plan-a', true),
    () => repo.deletePlan('plan-a'),
    () => repo.useVoucher('vale-a'),
    () => repo.withdrawVoucher('vale-a'),
  ]) await assert.rejects(op(), { name: 'Error' }, String(op));
  assert.deepEqual(unscoped(client.log, B), []);
  assert.deepEqual(client.removed, [], 'no toca archivos de un recuerdo que no es de aquí');
  assert.equal(client.tables.memories.length + client.tables.plans.length + client.tables.vouchers.length, 3);
});

test('repo: sin filas afectadas, archivar, quitar un recuerdo y quitar un plan fallan', async () => {
  world({ cookie: A });
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.setArchived('no-existe', true), /not found/);
  await assert.rejects(repo.deleteMemory('no-existe'), /not found/);
  await assert.rejects(repo.deletePlan('no-existe'), /not found/);
  await repo.setArchived('nota-a', true);
  await repo.deleteMemory('recuerdo-a');
  await repo.deletePlan('plan-a');
  assert.deepEqual(globalThis.fake.client.removed, ['memories/a/f.jpg']);
});

const draft = { content: 'Hola', paperColor: 'crema', paperStyle: 'carta', ink: 'azul', stamp: 'luna', signed: true, kind: 'notica', envelopeTitle: null, musicUrl: null, scheduledAt: null, parentNoteId: null };

test('repo: lo escrito para un espacio que dejó de ser el activo no se guarda', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  for (const op of [
    () => repo.saveNote({ ...draft, spaceId: A, send: true }, []),
    () => repo.sendNudge(A),
    () => repo.addPlan(A, 'x'),
    () => repo.giveVoucher(A, { title: 'x' }),
    () => repo.createMemory({ spaceId: A, title: 'x', photo: null }),
  ]) await assert.rejects(op(), (e) => e.userMessage === STALE_SPACE);
  assert.deepEqual(writes(client), []);
});

test('repo: en pausa no se escribe nada', async () => {
  const client = world({ pauses: [{ space_id: B, user_id: 'bea' }] });
  const repo = await SupabaseRepo.create();
  assert.equal((await repo.getViewer()).space.paused, true);
  for (const op of [
    () => repo.saveNote({ ...draft, spaceId: B, send: true }, []),
    () => repo.setReaction('nota-b', 'beso'),
    () => repo.setArchived('nota-b', true),
    () => repo.deleteNote('nota-b'),
    () => repo.deletePlan('plan-a'),
    () => repo.sendNudge(B),
  ]) await assert.rejects(op(), (e) => e.userMessage === PAUSED_SPACE);
  assert.deepEqual(writes(client), []);
  assert.deepEqual(globalThis.fake.pushes, []);
});

test('repo: volver a guardar una notica ya entregada no vuelve a avisar', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  await repo.saveNote({ ...draft, spaceId: B, id: 'nota-b', send: true }, []);
  assert.deepEqual(globalThis.fake.pushes, []);
  client.tables.notes.push(mine({ id: 'borrador', space_id: B, status: 'draft', delivered_at: null }));
  // La base fija delivered_at al enviar; aquí lo hace el cambio de estado.
  const originalFrom = client.from;
  client.from = (table) => {
    if (table === 'notes') client.tables.notes.filter((n) => n.status === 'sent' && !n.delivered_at).forEach((n) => { n.delivered_at = '2020-01-01T00:00:00Z'; });
    return originalFrom(table);
  };
  await repo.saveNote({ ...draft, spaceId: B, id: 'borrador', send: true }, []);
  assert.equal(globalThis.fake.pushes.length, 1);
  assert.deepEqual(globalThis.fake.pushes[0].slice(0, 4), ['once', 'notified_at', 'bea', 'new_notes']);
  await repo.saveNote({ ...draft, spaceId: B, id: 'borrador', send: true }, []);
  assert.equal(globalThis.fake.pushes.length, 1);
});

test('repo: las reacciones avisan por la marca de una sola vez', async () => {
  world();
  const repo = await SupabaseRepo.create();
  await repo.setReaction('nota-b', 'beso');
  await repo.setReaction('nota-b', null);
  await repo.setReaction('nota-b', 'abrazo');
  assert.ok(globalThis.fake.pushes.every((p) => p[0] === 'once' && p[1] === 'reaction_notified_at'));
});

function pushWorld({ member = true, paused = false } = {}) {
  const client = fakeClient({
    space_members: member ? [{ space_id: A, user_id: 'ana' }] : [],
    notification_preferences: [],
    push_subscriptions: [
      { id: 1, user_id: 'ana', endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh: 'k', auth: 'a' },
      { id: 2, user_id: 'ana', endpoint: 'https://interno.example/robo', p256dh: 'k', auth: 'a' },
    ],
    notes: [{ id: 'n', reaction_notified_at: null }],
  }, { rpc: { space_is_paused: () => paused } });
  globalThis.fake = { client, pushes: [], sent: [] };
  return client;
}

test('push: solo a servicios conocidos, con tiempo límite, y descarta lo demás', async () => {
  const client = pushWorld();
  await notifyUser('ana', 'new_notes', { spaceId: A });
  assert.deepEqual(globalThis.fake.sent.map((s) => s.endpoint), ['https://fcm.googleapis.com/fcm/send/ok']);
  assert.ok(globalThis.fake.sent[0].options.timeout > 0 && globalThis.fake.sent[0].options.timeout <= 10_000);
  assert.deepEqual(client.tables.push_subscriptions.map((s) => s.id), [1]);
});

test('push: nada sale si el espacio está en pausa o si ya no es parte', async () => {
  for (const options of [{ paused: true }, { member: false }, { paused: null }]) {
    pushWorld(options);
    await notifyUser('ana', 'new_notes', { spaceId: A });
    assert.deepEqual(globalThis.fake.sent, [], JSON.stringify(options));
  }
});

test('push: una notica avisa una reacción una sola vez', async () => {
  pushWorld();
  for (let i = 0; i < 5; i++) await notifyOnce('reaction_notified_at', 'ana', 'reactions', { spaceId: A, noteId: 'n' });
  assert.equal(globalThis.fake.sent.length, 1);
});

test('push: la lista de direcciones coincide con la de la base de datos', () => {
  const list = JSON.parse(readFileSync(new URL('./push-endpoints.json', import.meta.url), 'utf8'));
  for (const url of list.accepted) assert.equal(isPushEndpoint(url), true, url);
  for (const url of list.rejected) assert.equal(isPushEndpoint(url), false, url);
});

const S = '00000000-0000-4000-8000-000000000001';
const N = '00000000-0000-4000-8000-000000000002';

test('purga: borra las carpetas anotadas, reintenta lo que falla y no sale de ellas', async () => {
  let broken = true;
  const client = fakeClient({
    space_deletions: [{ space_id: S, purge_after: '2020-01-01' }, { space_id: 'futuro', purge_after: '2999-01-01' }],
    account_deletions: [{ user_id: 'u', purge_after: '2020-01-01' }],
    storage_purges: [{ prefix: `notes/${S}` }, { prefix: `memories/${S}` }, { prefix: 'notes' }],
  }, {
    rpc: { purge_due_space: () => true, purge_due_account: () => false },
    folders: {
      [`notes/${S}`]: [{ name: N, id: null }],
      [`notes/${S}/${N}`]: [{ name: 'a.jpg', id: '1' }],
      [`memories/${S}`]: [{ name: 'b.jpg', id: '2' }],
      notes: [{ name: 'ajena.jpg', id: '3' }],
    },
    failRemove: (paths) => broken && paths[0].startsWith('memories/'),
  });
  const first = await runPurge(client);
  assert.deepEqual(first, { spaces: 1, accounts: 0, files: 1, failed: 2 });
  assert.deepEqual(client.removed, [`notes/${S}/${N}/a.jpg`]);
  assert.deepEqual(client.tables.storage_purges.map((r) => r.prefix), [`memories/${S}`, 'notes']);
  assert.deepEqual(client.log.filter((q) => q.table === 'rpc:purge_due_space').map((q) => q.payload.p_space), [S], 'lo futuro no se propone');

  broken = false;
  await runPurge(client);
  assert.deepEqual(client.removed, [`notes/${S}/${N}/a.jpg`, `memories/${S}/b.jpg`]);
});

test('cron: sin CRON_SECRET no pasa nadie', () => {
  const req = (value) => new Request('https://x/api/cron/purge', { headers: value ? { authorization: value } : {} });
  delete process.env.CRON_SECRET;
  assert.equal(authorizedCron(req('Bearer ')), false);
  assert.equal(authorizedCron(req('Bearer undefined')), false);
  process.env.CRON_SECRET = '';
  assert.equal(authorizedCron(req('Bearer ')), false);
  process.env.CRON_SECRET = 'secreto';
  assert.equal(authorizedCron(req()), false);
  assert.equal(authorizedCron(req('Bearer otro')), false);
  assert.equal(authorizedCron(req('Bearer secreto')), true);
});

// ---------------------------------------------------------------- Editar y vistos

const U = '00000000-0000-4000-8000-0000000000aa';
const edit = (extra = {}) => ({ spaceId: U, id: U, content: 'Texto nuevo', musicUrl: null, ...extra });

test('editar: valida el texto y la canción con los mismos límites que al crear', () => {
  const ok = noteEditSchema.parse(edit({ content: '  Hola\u0007 mundo  ', musicUrl: '  https://open.spotify.com/track/1 ' }));
  assert.equal(ok.content, 'Hola mundo');
  assert.equal(ok.musicUrl, 'https://open.spotify.com/track/1');
  assert.equal(noteEditSchema.parse(edit({ musicUrl: '' })).musicUrl, null, 'quitar la canción es válido');
  assert.equal(noteEditSchema.parse(edit({ musicUrl: undefined })).musicUrl, null);
  assert.equal(noteEditSchema.parse(edit({ content: 'x'.repeat(4000) })).content.length, 4000);
  assert.throws(() => noteEditSchema.parse(edit({ content: 'x'.repeat(4001) })), /muy larga/);
  assert.throws(() => noteEditSchema.parse(edit({ content: '   \n ' })), /Escribe algo/);
  for (const url of ['http://open.spotify.com/x', 'https://ejemplo.test/cancion', 'javascript:alert(1)', 'no es un enlace']) {
    assert.throws(() => noteEditSchema.parse(edit({ musicUrl: url })), /no parece de Spotify/, url);
  }
  assert.throws(() => noteEditSchema.parse(edit({ id: 'no-uuid' })));
  assert.throws(() => noteEditSchema.parse(edit({ spaceId: undefined })));
  // Nada más pasa por aquí: lo demás de la notica no es editable.
  assert.deepEqual(Object.keys(noteEditSchema.parse({ ...edit(), paperColor: 'rosa', ink: 'azul', scheduledAt: '2030-01-01T00:00:00Z' })).sort(), ['content', 'id', 'musicUrl', 'spaceId']);
  // Y crear sigue aceptando la misma canción.
  assert.equal(noteInputSchema.safeParse({ spaceId: U, content: 'x', paperColor: 'rosa', paperStyle: 'carta', kind: 'notica', musicUrl: 'https://youtu.be/abc', send: true }).success, true);
});

test('repo: editar solo toca el texto y la canción de una notica propia, entregada, del espacio activo', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  const out = await repo.editNote({ spaceId: B, id: 'nota-b', content: 'Corregida', musicUrl: 'https://youtu.be/abc' });
  assert.deepEqual(out, { editedAt: null }, 'la fecha la pone la base: aquí el cliente falso no la calcula');
  const q = client.log.find((x) => x.table === 'notes' && x.op === 'update');
  assert.deepEqual(q.payload, { content: 'Corregida', music_url: 'https://youtu.be/abc' }, 'ninguna otra columna');
  for (const [column, value] of [['id', 'nota-b'], ['space_id', B], ['author_id', ME], ['status', 'sent']]) {
    assert.ok(q.filters.some(([op, c, v]) => op === 'eq' && c === column && v === value), column);
  }
  assert.ok(q.filters.some(([op, c]) => op === 'lte' && c === 'delivered_at'), 'solo si ya llegó');
  assert.equal(client.tables.notes.find((n) => n.id === 'nota-b').content, 'Corregida');
});

test('repo: editar no alcanza lo ajeno, lo de otro espacio, lo que no llegó ni lo de otra sesión', async () => {
  const client = world();
  client.tables.notes.push(
    mine({ id: 'de-otra-persona', space_id: B, author_id: 'bea', delivered_at: '2020-01-01T00:00:00Z' }),
    mine({ id: 'programada', space_id: B, delivered_at: '2999-01-01T00:00:00Z' }),
  );
  const repo = await SupabaseRepo.create();
  const before = JSON.stringify(client.tables.notes);
  for (const id of ['nota-a', 'de-otra-persona', 'programada', 'no-existe']) {
    await assert.rejects(repo.editNote({ spaceId: B, id, content: 'x', musicUrl: null }), /not found/, id);
  }
  await assert.rejects(repo.editNote({ spaceId: A, id: 'nota-a', content: 'x', musicUrl: null }), (e) => e.userMessage === STALE_SPACE);
  assert.equal(JSON.stringify(client.tables.notes), before, 'no cambió nada');
});

test('repo: en pausa no se edita', async () => {
  const client = world({ pauses: [{ space_id: B, user_id: 'bea' }] });
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.editNote({ spaceId: B, id: 'nota-b', content: 'x', musicUrl: null }), (e) => e.userMessage === PAUSED_SPACE);
  assert.deepEqual(writes(client), []);
});

test('repo: el error de la base al editar llega con su mensaje, sin contenido', async () => {
  const client = world();
  const from = client.from;
  const failing = new Proxy({}, {
    get: (_, p) => (p === 'then'
      ? (res) => res({ data: null, error: { code: 'P0001', message: 'Una notica ya entregada solo permite cambiar su texto y su canción.' } })
      : () => failing),
  });
  client.from = (table) => (table === 'notes' && client.log.some((q) => q.table === 'profiles') ? failing : from(table));
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.editNote({ spaceId: B, id: 'nota-b', content: 'x', musicUrl: null }), (e) => /solo permite cambiar su texto/.test(e.userMessage));
});

test('repo: los vistos pasan solo por note_read_status, con lo escrito por mí y ya entregado', async () => {
  const client = world();
  client.tables.notes.push(
    mine({ id: 'recibida', space_id: B, author_id: 'bea', recipient_id: ME, delivered_at: '2020-01-01T00:00:00Z' }),
    mine({ id: 'abierta', space_id: B, delivered_at: '2020-01-02T00:00:00Z' }),
    mine({ id: 'programada', space_id: B, delivered_at: '2999-01-01T00:00:00Z' }),
  );
  globalThis.fake.client = Object.assign(client, {
    rpc: async (name, args) => {
      client.log.push({ table: 'rpc:' + name, op: 'rpc', payload: args, filters: [] });
      return { data: name === 'note_read_status' ? [{ note_id: 'abierta', read_at: '2020-01-03T10:00:00Z' }] : [], error: null };
    },
  });
  const repo = await SupabaseRepo.create();
  const sent = await repo.listSent();
  const asked = client.log.filter((q) => q.table === 'rpc:note_read_status').flatMap((q) => q.payload.p_notes);
  assert.deepEqual(asked.sort(), ['abierta', 'nota-b'], 'ni lo recibido ni lo programado');
  assert.equal(client.log.some((q) => q.table === 'note_reads' && q.op !== 'select'), false);
  assert.equal(sent.find((n) => n.id === 'abierta').readAt, '2020-01-03T10:00:00Z');
  assert.equal(sent.find((n) => n.id === 'nota-b').readAt, null);
  assert.equal(sent.find((n) => n.id === 'programada').readAt, null);
  const received = await repo.listReceived();
  assert.equal(received.find((n) => n.id === 'recibida').readAt, null, 'lo escrito por la otra persona nunca trae lectura');
});

test('repo: si note_read_status falla, la pantalla sigue sin vistos', async () => {
  const client = world();
  globalThis.fake.client = Object.assign(client, { rpc: async () => ({ data: null, error: { code: '42883', message: 'no existe' } }) });
  const repo = await SupabaseRepo.create();
  const sent = await repo.listSent();
  assert.ok(sent.length > 0 && sent.every((n) => n.readAt === null));
});

test('repo: compartir lecturas cambia solo el perfil propio', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  assert.equal((await repo.getViewer()).me.shareReads, true, 'por defecto se comparte');
  await repo.setShareReads(false);
  const q = client.log.find((x) => x.table === 'profiles' && x.op === 'update');
  assert.deepEqual(q.payload, { share_reads: false });
  assert.ok(q.filters.some(([op, c, v]) => op === 'eq' && c === 'id' && v === ME));
});

test('vistos: enviada o vista según lo entregado y lo abierto', () => {
  const base = { authorId: ME, status: 'sent', deliveredAt: '2020-01-01T00:00:00Z', readAt: null };
  assert.deepEqual(readReceipt(base, ME), { state: 'sent' });
  assert.deepEqual(readReceipt({ ...base, readAt: '2020-01-02T20:20:00Z' }, ME), { state: 'seen', at: '2020-01-02T20:20:00Z' });
  assert.equal(readReceipt(base, 'otra'), null, 'solo en lo que escribió quien mira');
  assert.equal(readReceipt({ ...base, status: 'draft', deliveredAt: null }, ME), null, 'un borrador no se envió');
  assert.equal(readReceipt({ ...base, deliveredAt: '2999-01-01T00:00:00Z' }, ME), null, 'una programada todavía no llegó');
  assert.equal(readReceipt({ ...base, readAt: '2020-01-02T20:20:00Z', deliveredAt: '2999-01-01T00:00:00Z' }, ME), null);
});

test('vistos: textos en español de Colombia', () => {
  assert.equal(receiptLabel({ state: 'sent' }), 'Enviada');
  // Con un «ahora» fijo: el año solo aparece si no es el actual, así que no
  // dependen del reloj real.
  const now = new Date('2026-12-20T12:00:00Z');
  assert.equal(receiptLabel({ state: 'seen', at: '2026-12-11T20:20:00Z' }, now), 'Vista el 11 dic, 3:20 p. m.');
  assert.equal(editedLabel('2026-12-11T20:20:00Z', now), 'Editada el 11 dic, 3:20 p. m.');
  assert.equal(receiptLabel({ state: 'seen', at: '2019-03-02T15:05:00Z' }, now), 'Vista el 2 mar 2019, 10:05 a. m.');
  assert.equal(receiptLabel({ state: 'seen', at: '2025-12-31T23:59:00Z' }, new Date('2026-01-01T15:00:00Z')), 'Vista el 31 dic 2025, 6:59 p. m.');
  // El mes abreviado puede tener 3 o 4 letras según el ICU («sep» / «sept»).
  assert.match(receiptLabel({ state: 'seen', at: '2026-09-05T20:20:00Z' }, now), /^Vista el 5 [a-zñ]{3,4}, 3:20 p\. m\.$/);
});

// ---------------------------------------------------------------- canciones

const YT = 'dQw4w9WgXcQ';
const YT_LIST = 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI';
const SP = '4uLU6hMCjMI75M1A2tKUQC';

test('canción: YouTube de video en todas sus formas → reproductor sin cookies', () => {
  const embed = `https://www.youtube-nocookie.com/embed/${YT}`;
  for (const url of [
    `https://youtu.be/${YT}`,
    `https://youtu.be/${YT}/`,
    `https://youtu.be/${YT}?t=43&si=abc`,
    `https://www.youtube.com/watch?v=${YT}`,
    `https://youtube.com/watch?v=${YT}`,
    `https://www.youtube.com/watch?feature=share&v=${YT}&t=10s`,
    `https://www.youtube.com/watch/?v=${YT}`,
    `https://www.youtube.com/shorts/${YT}`,
    `https://www.youtube.com/shorts/${YT}?feature=share`,
    `https://www.youtube.com/embed/${YT}`,
    `https://www.youtube.com/live/${YT}`,
    `https://music.youtube.com/watch?v=${YT}`,
    `https://music.youtube.com/watch?v=${YT}&si=xyz`,
    `https://m.youtube.com/watch?v=${YT}`,
    `https://m.youtube.com/shorts/${YT}`,
    `https://m.youtube.com/watch?v=${YT}&feature=youtu.be`,
    `https://www.youtube.com/watch?v=${YT}&list=${YT_LIST}`, // con `v` gana el video
    `  https://youtu.be/${YT}  `,
    `https://WWW.YOUTUBE.COM/watch?v=${YT}`, // el host se normaliza a minúsculas
    `https://YouTu.be/${YT}`,
  ]) {
    const song = parseSong(url);
    assert.ok(song, url);
    assert.equal(song.provider, 'youtube', url);
    assert.equal(song.kind, 'video', url);
    assert.equal(song.id, YT, url);
    assert.equal(song.embedUrl, embed, url);
    assert.equal(song.openUrl, `https://www.youtube.com/watch?v=${YT}`, url);
    assert.equal(song.key, `youtube:video:${YT}`, url);
  }
});

test('canción: listas de YouTube → videoseries', () => {
  for (const url of [
    `https://www.youtube.com/playlist?list=${YT_LIST}`,
    `https://youtube.com/playlist?list=${YT_LIST}&si=abc`,
    `https://music.youtube.com/playlist?list=${YT_LIST}`,
    `https://www.youtube.com/watch?list=${YT_LIST}`,
    `https://music.youtube.com/watch?list=${YT_LIST}`,
    `https://www.youtube.com/embed/videoseries?list=${YT_LIST}`,
  ]) {
    const song = parseSong(url);
    assert.ok(song, url);
    assert.equal(song.kind, 'playlist', url);
    assert.equal(song.id, YT_LIST, url);
    assert.equal(song.embedUrl, `https://www.youtube-nocookie.com/embed/videoseries?list=${YT_LIST}`, url);
    assert.equal(song.openUrl, `https://www.youtube.com/playlist?list=${YT_LIST}`, url);
  }
});

test('canción: Spotify de todos los tipos, con prefijo intl y parámetros', () => {
  for (const kind of ['track', 'album', 'playlist', 'episode', 'show', 'artist']) {
    for (const url of [
      `https://open.spotify.com/${kind}/${SP}`,
      `https://open.spotify.com/${kind}/${SP}/`,
      `https://open.spotify.com/${kind}/${SP}?si=0123456789abcdef`,
      `https://open.spotify.com/intl-es/${kind}/${SP}`,
      `https://open.spotify.com/intl-pt/${kind}/${SP}?si=x&utm_source=copy-link`,
      `https://OPEN.SPOTIFY.COM/${kind}/${SP}`,
    ]) {
      const song = parseSong(url);
      assert.ok(song, url);
      assert.equal(song.provider, 'spotify', url);
      assert.equal(song.kind, kind, url);
      assert.equal(song.embedUrl, `https://open.spotify.com/embed/${kind}/${SP}`, url);
      assert.equal(song.openUrl, `https://open.spotify.com/${kind}/${SP}`, url);
    }
  }
});

test('canción: la consulta oEmbed se arma solo con el tipo y el id', () => {
  const yt = parseSong(`https://youtu.be/${YT}?evil=https://evil.example/&t=1`);
  assert.equal(yt.oembedUrl, `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${YT}`)}&format=json`);
  const sp = parseSong(`https://open.spotify.com/intl-es/track/${SP}?si=1#frag`);
  assert.equal(sp.oembedUrl, `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${SP}`)}`);
  assert.equal(new URL(yt.oembedUrl).host, 'www.youtube.com');
  assert.equal(new URL(sp.oembedUrl).host, 'open.spotify.com');
  // Nada del enlace original sobrevive en lo que se construye.
  for (const song of [yt, sp]) for (const text of [song.embedUrl, song.oembedUrl, song.openUrl]) assert.doesNotMatch(text, /evil|frag|si=1/);
});

test('canción: lo que no se puede incrustar devuelve null', () => {
  const bad = [
    // Anfitriones parecidos o engañosos
    `https://youtube.com.evil.com/watch?v=${YT}`,
    `https://www.youtube.com.evil.com/watch?v=${YT}`,
    `https://evil.com/youtube.com/watch?v=${YT}`,
    `https://evil.com/?u=https://youtu.be/${YT}`,
    `https://notyoutube.com/watch?v=${YT}`,
    `https://youtube.com.:443/watch?v=${YT}`,
    `https://youtu.be.evil.com/${YT}`,
    `https://open.spotify.com.evil.com/track/${SP}`,
    `https://evilopen.spotify.com/track/${SP}`,
    `https://spotify.com/track/${SP}`,
    `https://play.spotify.com/track/${SP}`,
    `https://www.youtube-nocookie.com/embed/${YT}`,
    // Credenciales y puertos
    `https://youtube.com@evil.com/watch?v=${YT}`,
    `https://www.youtube.com:evil@evil.com/watch?v=${YT}`,
    `https://user:pass@www.youtube.com/watch?v=${YT}`,
    `https://user@open.spotify.com/track/${SP}`,
    `https://www.youtube.com:8443/watch?v=${YT}`,
    `https://open.spotify.com:444/track/${SP}`,
    `https://www.youtube.com\\@evil.com/watch?v=${YT}`,
    // Protocolos
    `http://www.youtube.com/watch?v=${YT}`,
    `http://open.spotify.com/track/${SP}`,
    `javascript:alert(1)//youtu.be/${YT}`,
    `data:text/html,https://youtu.be/${YT}`,
    `ftp://youtu.be/${YT}`,
    `//youtu.be/${YT}`,
    `youtu.be/${YT}`,
    // Ids faltantes o mal formados
    'https://youtu.be/',
    'https://youtu.be',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=',
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${YT}x`,
    `https://www.youtube.com/watch?v=${YT.slice(0, 10)}`,
    'https://www.youtube.com/watch?v=aaaaaaaaaa!',
    `https://www.youtube.com/watch?v=<script>`,
    `https://www.youtube.com/watch?v=${YT.slice(0, 10)}&list=${YT_LIST}`, // `v` malo no se rescata con la lista
    `https://www.youtube.com/watch?v=%41%41%41%41%41%41%41%41%41%41%41%41`, // 12 letras
    'https://www.youtube.com/playlist',
    'https://www.youtube.com/playlist?list=',
    'https://www.youtube.com/playlist?list=abc',
    'https://www.youtube.com/playlist?list=a%20b%20c%20d%20e%20f%20g',
    'https://www.youtube.com/shorts/',
    'https://www.youtube.com/shorts/short',
    `https://www.youtube.com/shorts/${YT}/extra`,
    `https://www.youtube.com/channel/${YT}`,
    `https://www.youtube.com/@canal`,
    `https://www.youtube.com//watch?v=${YT}`,
    `https://www.youtube.com/embed/videoseries`,
    `https://music.youtube.com/shorts/${YT}`,
    `https://music.youtube.com/embed/${YT}`,
    `https://youtu.be/${YT}/extra`,
    `https://youtu.be//${YT}`,
    'https://open.spotify.com/track/',
    'https://open.spotify.com/track/short',
    `https://open.spotify.com/track/${SP}x`,
    `https://open.spotify.com/track/${SP.slice(0, 21)}`,
    `https://open.spotify.com/track/${SP.slice(0, 21)}-`,
    `https://open.spotify.com/track/${SP.slice(0, 21)}_`,
    `https://open.spotify.com/${SP}`,
    `https://open.spotify.com/track/${SP}/extra`,
    `https://open.spotify.com/podcast/${SP}`,
    `https://open.spotify.com/user/someone/playlist/${SP}`,
    `https://open.spotify.com/intl-es/${SP}`,
    `https://open.spotify.com/intl-es/intl-pt/track/${SP}`,
    `https://open.spotify.com/intl-ES/track/${SP}`,
    `https://open.spotify.com/intl-esp/track/${SP}`,
    `https://open.spotify.com/embed/track/${SP}`,
    `https://open.spotify.com//track/${SP}`,
    'https://open.spotify.com/',
    // Otras plataformas y enlaces cortos: solo enlace externo
    'https://spotify.link/abc123',
    'https://music.apple.com/co/album/algo/123',
    'https://www.deezer.com/track/123',
    'https://soundcloud.com/artista/cancion',
    // Valores que ni son texto
    '', '   ', 'not a url', null, undefined, 42, {}, [],
    `https://youtu.be/${YT}${'a'.repeat(600)}`,
  ];
  for (const value of bad) assert.equal(parseSong(value), null, String(value));
});

test('canción: oEmbed de YouTube y Spotify se valida y se limpia', () => {
  const yt = parseSong(`https://youtu.be/${YT}`);
  const sp = parseSong(`https://open.spotify.com/track/${SP}`);
  const real = {
    title: 'Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)', author_name: 'Rick Astley', type: 'video',
    thumbnail_url: `https://i.ytimg.com/vi/${YT}/hqdefault.jpg`, thumbnail_width: 480, thumbnail_height: 360,
    html: '<iframe src="https://evil.example/"></iframe>',
  };
  assert.deepEqual(validateOembed(real, yt), {
    key: yt.key, title: real.title, author: 'Rick Astley',
    thumbnail: { src: `https://i.ytimg.com/vi/${YT}/hqdefault.jpg`, width: 480, height: 360 },
  });
  const meta = validateOembed(real, yt);
  assert.deepEqual(Object.keys(meta).sort(), ['author', 'key', 'thumbnail', 'title'], 'el html de oEmbed nunca pasa');

  // Spotify no trae autor; la portada puede venir de i.scdn.co o de spotifycdn.com.
  for (const src of [
    'https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02255e',
    'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02255e',
    'https://i.scdn.co/image/ab67706f0000000221a4',
    'https://mosaic.scdn.co/300/abc',
  ]) {
    const out = validateOembed({ title: 'Never Gonna Give You Up', thumbnail_url: src, thumbnail_width: 300, thumbnail_height: 300 }, sp);
    assert.equal(out.author, null);
    assert.equal(out.thumbnail?.src, src, src);
  }
  // Sin medidas válidas se usan las típicas de cada proveedor.
  assert.deepEqual(validateOembed({ title: 'x', thumbnail_url: real.thumbnail_url, thumbnail_width: '480', thumbnail_height: -1 }, yt).thumbnail, { src: real.thumbnail_url, width: 480, height: 360 });
  assert.deepEqual(validateOembed({ title: 'x', thumbnail_url: 'https://i.scdn.co/image/a', thumbnail_width: 1.5 }, sp).thumbnail, { src: 'https://i.scdn.co/image/a', width: 300, height: 300 });
  // La consulta y el ancla se quitan (next.config.ts solo acepta la URL sin parámetros).
  assert.equal(validateOembed({ title: 'x', thumbnail_url: `https://i.ytimg.com/vi/${YT}/hqdefault.jpg?sqp=abc#x` }, yt).thumbnail.src, `https://i.ytimg.com/vi/${YT}/hqdefault.jpg`);
});

test('canción: oEmbed con formas inesperadas no pasa', () => {
  const yt = parseSong(`https://youtu.be/${YT}`);
  const sp = parseSong(`https://open.spotify.com/track/${SP}`);
  for (const raw of [null, undefined, 'texto', 42, true, [], [{ title: 'x' }], {}, { title: '' }, { title: '   ' }, { title: 42 }, { title: { a: 1 } }, { title: ['x'] }, { title: '\u0000\u202e' }]) {
    assert.equal(validateOembed(raw, yt), null, JSON.stringify(raw));
  }
  // Un campo malo no tumba lo demás: solo se descarta él.
  assert.equal(validateOembed({ title: 'x', author_name: { a: 1 } }, yt).author, null);
  assert.equal(validateOembed({ title: 'x', author_name: 7 }, yt).author, null);
  assert.equal(validateOembed({ title: 'x', thumbnail_url: 123 }, yt).thumbnail, null);

  // Miniaturas fuera de la lista: nunca llegan a next/image.
  const thumbs = [
    'http://i.ytimg.com/vi/abc/hqdefault.jpg',
    'https://i.ytimg.com.evil.com/vi/abc/hqdefault.jpg',
    'https://evil.com/i.ytimg.com/vi/abc/hqdefault.jpg',
    'https://evil.com/vi/abc/hqdefault.jpg',
    'https://img.youtube.com/vi/abc/hqdefault.jpg',
    'https://i.ytimg.com@evil.com/vi/abc/hqdefault.jpg',
    'https://user:pw@i.ytimg.com/vi/abc/hqdefault.jpg',
    'https://i.ytimg.com:8443/vi/abc/hqdefault.jpg',
    'https://i.ytimg.com/other/abc.jpg',
    'https://i.ytimg.com/',
    'https://yimg.com/vi/abc/hqdefault.jpg',
    'https://i.scdn.co/image/abc', // de Spotify, no de YouTube
    'javascript:alert(1)', 'data:image/png;base64,AAAA', '//i.ytimg.com/vi/a/b.jpg', 'i.ytimg.com/vi/a/b.jpg', '',
    `https://i.ytimg.com/vi/${'a'.repeat(600)}`,
  ];
  for (const thumbnail_url of thumbs) assert.equal(validateOembed({ title: 'x', thumbnail_url }, yt).thumbnail, null, thumbnail_url);
  for (const thumbnail_url of [
    'https://i.scdn.co.evil.com/image/abc', 'https://evil.com/i.scdn.co/image/abc', 'https://spotifycdn.com/image/abc',
    'https://xspotifycdn.com/image/abc', 'https://evil.com/spotifycdn.com/image/abc', 'https://image-cdn-ak.spotifycdn.com.evil.com/image/abc',
    'http://i.scdn.co/image/abc', 'https://i.scdn.co/other/abc', `https://i.ytimg.com/vi/${YT}/hqdefault.jpg`,
  ]) {
    assert.equal(validateOembed({ title: 'x', thumbnail_url }, sp).thumbnail, null, thumbnail_url);
  }
});

test('canción: textos largos o con caracteres de control se limpian y se recortan', () => {
  const yt = parseSong(`https://youtu.be/${YT}`);
  const out = validateOembed({ title: `  Hola\u0000 \u202Emundo\n\t  lindo ${'a'.repeat(400)}`, author_name: `Canal ${'b'.repeat(300)}` }, yt);
  assert.match(out.title, /^Hola mundo lindo a+…$/);
  assert.ok(out.title.length <= 160 && out.author.length <= 100);
  assert.doesNotMatch(out.title, /[\u0000-\u001f\u202e]/);
  // El texto de HTML queda como texto: React lo escapa al pintarlo.
  assert.equal(validateOembed({ title: '<img src=x onerror=alert(1)> & "co"' }, yt).title, '<img src=x onerror=alert(1)> & "co"');
});

test('canción: next.config.ts deja pasar justo lo que la validación acepta', () => {
  const config = readFileSync(new URL('../../next.config.ts', import.meta.url), 'utf8');
  for (const rules of Object.values(THUMBNAIL_RULES)) {
    for (const r of rules) {
      const hostname = r.subdomains ? `**.${r.host}` : r.host;
      const pathname = r.path === '/' ? '/**' : `${r.path}**`;
      assert.ok(config.includes(`hostname: "${hostname}", pathname: "${pathname}", search: ""`), `${hostname}${pathname}`);
    }
  }
  assert.match(config, /remotePatterns: \[/);
  assert.equal((config.match(/protocol: "https"/g) ?? []).length, Object.values(THUMBNAIL_RULES).flat().length, 'todas por https');
  // Los marcos permitidos son exactamente los dos reproductores, y los iframes salen de esos mismos orígenes.
  assert.ok(config.includes(`const PLAYER_ORIGINS = ["${YOUTUBE_EMBED_ORIGIN}", "${SPOTIFY_EMBED_ORIGIN}"];`));
  assert.ok(config.includes('`frame-src ${PLAYER_ORIGINS.join(" ")}`'));
  assert.equal((config.match(/frame-src/g) ?? []).length, 1);
  assert.match(config, /"Referrer-Policy", value: "no-referrer"/, 'la política del sitio sigue cerrada; el iframe la relaja solo para sí');
  for (const url of [`https://youtu.be/${YT}`, `https://www.youtube.com/playlist?list=${YT_LIST}`, `https://open.spotify.com/track/${SP}`]) {
    assert.ok([YOUTUBE_EMBED_ORIGIN, SPOTIFY_EMBED_ORIGIN].some((o) => parseSong(url).embedUrl.startsWith(`${o}/embed/`)), url);
  }
});

test('canción: fetchSongMeta usa solo la URL derivada, con tiempo, caché y sin redirecciones', async () => {
  const song = parseSong(`https://youtu.be/${YT}?x=https://evil.example/`);
  const realFetch = globalThis.fetch;
  const calls = [];
  const respond = (body, init = {}) => async (url, options) => {
    calls.push({ url, options });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, ...init });
  };
  try {
    globalThis.fetch = respond({ title: 'Una canción', author_name: 'Alguien', thumbnail_url: `https://i.ytimg.com/vi/${YT}/hqdefault.jpg` });
    const meta = await fetchSongMeta(song);
    assert.equal(meta.title, 'Una canción');
    assert.equal(meta.thumbnail.width, 480);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, song.oembedUrl);
    assert.equal(new URL(calls[0].url).host, 'www.youtube.com');
    assert.equal(calls[0].options.redirect, 'error');
    assert.equal(calls[0].options.next.revalidate, 86400);
    assert.ok(calls[0].options.signal instanceof AbortSignal, 'tiene tiempo máximo');
    assert.equal(calls[0].options.signal.aborted, false);

    // Cualquier fallo devuelve null y no lanza.
    globalThis.fetch = respond({ title: 'x' }, { status: 404 });
    assert.equal(await fetchSongMeta(song), null, '404');
    globalThis.fetch = respond({ title: 'x' }, { status: 500 });
    assert.equal(await fetchSongMeta(song), null, '500');
    globalThis.fetch = respond('<html>no es json</html>');
    assert.equal(await fetchSongMeta(song), null, 'no es JSON');
    globalThis.fetch = respond('[]');
    assert.equal(await fetchSongMeta(song), null, 'forma inesperada');
    globalThis.fetch = respond(JSON.stringify({ title: 'x'.repeat(40_000) }));
    assert.equal(await fetchSongMeta(song), null, 'respuesta enorme');
    globalThis.fetch = respond({ title: 'x' }, { headers: { 'content-length': '999999' } });
    assert.equal(await fetchSongMeta(song), null, 'content-length enorme');
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.equal(await fetchSongMeta(song), null, 'sin red');
    globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason));
    });
    const started = Date.now();
    assert.equal(await fetchSongMeta(song), null, 'tiempo agotado');
    assert.ok(Date.now() - started < 5000 && Date.now() - started >= 2500, 'espera unos 3 s, no más');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('canción: m.youtube.com (iPhone) se acepta y todo sale del host canónico', () => {
  for (const url of [`https://m.youtube.com/watch?v=${YT}`, `https://m.youtube.com/shorts/${YT}`, `https://m.youtube.com/playlist?list=${YT_LIST}`]) {
    assert.equal(isMusicUrl(url), true, url);
    const song = parseSong(url);
    assert.ok(song, url);
    for (const text of [song.embedUrl, song.oembedUrl, song.openUrl]) assert.doesNotMatch(text, /m\.youtube\.com/, text);
    assert.equal(new URL(song.oembedUrl).host, 'www.youtube.com');
    assert.equal(new URL(song.embedUrl).host, 'www.youtube-nocookie.com');
  }
  assert.equal(isMusicUrl(`https://m.youtube.com.evil.com/watch?v=${YT}`), false);
  assert.equal(isMusicUrl(`http://m.youtube.com/watch?v=${YT}`), false);
});

test('canción: lo que isMusicUrl acepta y parseSong no puede incrustar queda como enlace externo', () => {
  // Brecha intencional (ver lib/validation.ts): válidos para guardar, sin reproductor.
  for (const url of [
    'https://www.youtube.com/@canal', 'https://www.youtube.com/results?search_query=hola', `https://www.youtube.com/channel/UC${'a'.repeat(22)}`,
    'https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv', 'https://music.youtube.com/search?q=hola', 'https://www.youtube.com/watch?v=corto',
    'https://youtu.be/', 'https://spotify.link/abc123', 'https://open.spotify.com/track/abc', 'https://open.spotify.com/user/alguien',
    'https://music.apple.com/co/album/x/1', 'https://www.deezer.com/track/1', 'https://soundcloud.com/a/b',
  ]) {
    assert.equal(isMusicUrl(url), true, `isMusicUrl ${url}`);
    assert.equal(parseSong(url), null, `parseSong ${url}`);
  }
  // Y a la inversa: nada se incrusta si el enlace no se puede guardar.
  for (const url of [`https://youtube.com.evil.com/watch?v=${YT}`, `http://youtu.be/${YT}`]) {
    assert.equal(isMusicUrl(url), false, url);
    assert.equal(parseSong(url), null, url);
  }
});

test('canción: fetchSongMeta corta el cuerpo por trozos al pasar el tope, sin content-length', async () => {
  const song = parseSong(`https://open.spotify.com/track/${SP}`);
  const realFetch = globalThis.fetch;
  const encoder = new TextEncoder();
  try {
    // Un cuerpo que nunca termina: debe cancelarse al pasar 32 KB, no esperar al final.
    let pulled = 0;
    let cancelled = false;
    const endless = new ReadableStream({
      pull(controller) { pulled += 1; controller.enqueue(encoder.encode('x'.repeat(4096))); },
      cancel() { cancelled = true; },
    });
    globalThis.fetch = async () => new Response(endless, { status: 200 });
    assert.equal(await fetchSongMeta(song), null);
    assert.equal(cancelled, true, 'se cancela la lectura');
    assert.ok(pulled <= 12, `no se descargó de más (${pulled} trozos)`);

    // Un JSON válido repartido en varios trozos pequeños sí se lee entero.
    const json = JSON.stringify({ title: 'Never Gonna Give You Up', thumbnail_url: 'https://i.scdn.co/image/ab67616d00001e02255e131abc1410833be95673' });
    const bytes = encoder.encode(json);
    const chunked = new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    globalThis.fetch = async () => new Response(chunked, { status: 200 });
    const meta = await fetchSongMeta(song);
    assert.equal(meta.title, 'Never Gonna Give You Up');
    assert.equal(meta.thumbnail.width, 300);

    // Un carácter de varios bytes partido entre trozos no se corrompe.
    const accents = encoder.encode(JSON.stringify({ title: 'Corazón de melón' }));
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) { for (const b of accents) controller.enqueue(new Uint8Array([b])); controller.close(); },
    }), { status: 200 });
    assert.equal((await fetchSongMeta(song)).title, 'Corazón de melón');

    // Sin cuerpo.
    globalThis.fetch = async () => new Response(null, { status: 200 });
    assert.equal(await fetchSongMeta(song), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});
