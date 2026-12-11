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
const { noteEditSchema, noteInputSchema } = await import('../../lib/validation.ts');
const { readReceipt, receiptLabel, editedLabel } = await import('../../lib/receipts.ts');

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
