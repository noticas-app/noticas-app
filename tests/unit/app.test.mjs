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
  // Con `globalThis.fake.deferred` las tareas de after() esperan; sin él corren al momento.
  'next/server': `export const after = (task) => { if (globalThis.fake.deferred) globalThis.fake.deferred.push(task); else task(); };`,
  '../space-cookies': `export const readActiveSpace = async () => globalThis.fake.cookie;`,
  './env': `export const isPreviewMode = () => false;`,
  // Como unstable_cache: guarda lo que sale bien y no guarda lo que lanza.
  'next/cache': `export const revalidatePath = (...a) => { (globalThis.fake?.revalidated ?? []).push(a); };
    export const unstable_cache = (fn, keyParts) => async (...args) => {
      const store = (globalThis.__cacheStore ??= new Map());
      const key = JSON.stringify([keyParts, args]);
      if (store.has(key)) return store.get(key);
      const value = await fn(...args);
      store.set(key, value);
      return value;
    };`,
  // Para probar app/actions.ts: lo de Next y de la sesión, falsos; los datos, los del repositorio falso.
  'next/headers': `export const headers = async () => new Headers(globalThis.fake?.requestHeaders ?? {});
    // jar: las cookies que ve la vista previa (quién entró).
    export const cookies = async () => ({ get: (name) => (globalThis.fake?.jar?.[name] ? { value: globalThis.fake.jar[name] } : undefined), set: () => {}, delete: () => {} });`,
  'next/navigation': `export const redirect = (to) => { throw new Error('redirect:' + to); };`,
  '@/lib/env': `export const isPreviewMode = () => false; export const emailLoginEnabled = () => false;`,
  '@/lib/supabase/server': `export const createSupabaseServerClient = async () => globalThis.fake.client;`,
  '@/lib/space-cookies': `export const afterSignInPath = () => '/'; export const clearActiveSpace = () => {}; export const forgetInvite = () => {};
    export const readPendingInvite = () => null; export const rememberInvite = () => {}; export const setActiveSpace = () => {};
    export const spaceDestination = () => '/';`,
  '@/lib/data': `import { RepoError } from ${JSON.stringify(new URL('../../lib/data/repo.ts', import.meta.url).href)};
    export { RepoError };
    export const getRepo = async () => globalThis.fake.repo;`,
  'web-push': `export const setVapidDetails = () => { if (globalThis.fake.vapidError) throw new Error('vapid'); };
    export const sendNotification = async (sub, payload, options) => { globalThis.fake.sent.push({ endpoint: sub.endpoint, options }); };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(STUBS, specifier)) return { url: `stub:${specifier}`, shortCircuit: true };
    if (specifier.startsWith('@/') && context.parentURL?.endsWith('.ts')) {
      const url = new URL(`../../${specifier.slice(2)}.ts`, import.meta.url);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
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
const { formatRemaining, formatTimes, startOfDayInBogota } = await import('../../lib/time.ts');
const { badgeLabel, badgeReading, commitmentCount, commitmentsActionable, freshest, pendingRows, songCount } = await import('../../lib/pending.ts');
const { mustKeepOriginal } = await import('../../lib/shrink-image.ts');
const { parseSong, parseTikTokShort, validateOembed, THUMBNAIL_RULES, YOUTUBE_EMBED_ORIGIN, SPOTIFY_EMBED_ORIGIN, TIKTOK_EMBED_ORIGIN } = await import('../../lib/song.ts');
const { parseLink, isValidLink, linkProblem, LINK_PROBLEMS, extractLink, splitHost, linkMarkKind, hostLabel, describeLink, classifyLink } = await import('../../lib/link.ts');
const { lookupTikTokShort, resolveTikTokShort } = await import('../../lib/tiktok-short.ts');
const { fetchSongMeta } = await import('../../lib/song-meta.ts');
const { dedicationSchema, songCommentSchema, songTargetSchema } = await import('../../lib/validation.ts');
const { playlistSong, noteMessage, notePlaylistEntries, playlistRowsFor, playlistFromRows, playlistLimit, playlistFetchSize, clipCodePoints, songResponsesFromJson, playlistNewsFromJson, PLAYLIST_PAGE, PLAYLIST_MAX, PLAYLIST_FETCH_MAX, SONG_COMMENT_MAX } = await import('../../lib/playlist.ts');
const { dedicateSongAction, deleteDedicationAction, markAnnouncementSeenAction, proposeCommitmentAction, editCommitmentAction, withdrawCommitmentAction, requestCommitmentChangeAction, signCommitmentAction, saveProfileCardAction, reactAction, setSongReactionAction, setSongCommentAction, markSongHeardAction, markPlaylistSeenAction, saveNoteAction } = await import('../../app/actions.ts');
const { pendingFor, COMMITMENT_TITLE_MAX, COMMITMENT_DETAIL_MAX, COMMITMENT_CHANGE_MAX } = await import('../../lib/commitments.ts');
const { CARD_GROUPS, CARD_SHORT_MAX, CARD_LONG_MAX, CARD_EXTRAS_MAX, CARD_EXTRA_LABEL_MAX, CARD_EXTRA_VALUE_MAX } = await import('../../lib/card.ts');
const { commitmentSchema, commitmentSignSchema, commitmentChangeSchema, profileCardSchema } = await import('../../lib/validation.ts');
const { PreviewRepo, PREVIEW_USERS, resetPreview } = await import('../../lib/data/preview-repo.ts');
const { announcementFromRow } = await import('../../lib/announcement.ts');
const { parseStrokes, DRAW_INKS, DRAW_WIDTHS } = await import('../../lib/drawing.ts');
const { ALREADY_SENT, EMPTY_NOTE, PartialSaveError, SAVE_FAILED } = await import('../../lib/data/repo.ts');
const { mergeExtras } = await import('../../lib/card.ts');

/** Cliente falso: filtra filas en memoria y anota cada consulta. */
function fakeClient(tables, { userId, rpc = {}, folders = {}, failRemove = () => false } = {}) {
  const log = [];
  const matches = (row, [op, column, value]) =>
    op === 'eq' ? row[column] === value
      : op === 'neq' ? row[column] !== value
        : op === 'is' ? (row[column] ?? null) === value
          : op === 'in' ? value.includes(row[column])
            : op === 'lte' ? row[column] <= value
              : op === 'gte' ? row[column] >= value : true;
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

const SCOPED = ['notes', 'memories', 'plans', 'vouchers', 'nudges', 'commitments', 'profile_cards'];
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
  await repo.listCommitments(); await repo.pendingCommitments(); await repo.listProfileCards();
  await repo.unreadNotes(); await repo.countNudges(); await repo.countNudges('2026-01-01T05:00:00.000Z');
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

const draft = { content: 'Hola', paperColor: 'crema', paperStyle: 'carta', ink: 'azul', stamp: 'luna', openingEffect: 'ninguno', signed: true, kind: 'notica', envelopeTitle: null, musicUrl: null, scheduledAt: null, parentNoteId: null };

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

test('repo: los avisos push salen después de responder, no durante la acción', async () => {
  const client = world();
  client.tables.vouchers.push(mine({ id: 'vale-b', space_id: B }));
  globalThis.fake.deferred = [];
  const repo = await SupabaseRepo.create();
  client.tables.notes.push(mine({ id: 'borrador', space_id: B, status: 'draft', delivered_at: null }));
  // La base fija delivered_at al enviar; aquí lo hace el cambio de estado.
  const originalFrom = client.from;
  client.from = (table) => {
    if (table === 'notes') client.tables.notes.filter((n) => n.status === 'sent' && !n.delivered_at).forEach((n) => { n.delivered_at = '2020-01-01T00:00:00Z'; });
    return originalFrom(table);
  };
  await repo.saveNote({ ...draft, spaceId: B, id: 'borrador', send: true }, []);
  await repo.setReaction('nota-b', 'beso');
  await repo.sendNudge(B);
  await repo.giveVoucher(B, { title: 'x' });
  await repo.useVoucher('vale-b');
  assert.deepEqual(globalThis.fake.pushes, [], 'nada se envía antes de responder');
  for (const task of globalThis.fake.deferred) await task();
  assert.deepEqual(globalThis.fake.pushes.map((p) => (p[0] === 'once' ? [p[2], p[3]] : [p[1], p[2]])),
    [['bea', 'new_notes'], ['bea', 'reactions'], ['bea', 'thinking_of_you'], ['bea', 'voucher'], ['bea', 'voucher_used']]);
});

/** Una recibida sin abrir, con de todo, y una mía que responde a ella. */
function closedWorld() {
  const client = world();
  const sent = { space_id: B, status: 'sent', delivered_at: '2020-01-01T00:00:00Z' };
  client.tables.notes.push(
    { ...sent, id: 'cerrada', author_id: 'bea', recipient_id: ME, content: 'Secreto', music_url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      signature_path: 'M0 0 L 1 1', opening_effect: 'confeti', note_attachments: [{ id: 'foto' }] },
    { ...sent, id: 'respuesta', author_id: ME, recipient_id: 'bea', content: 'Respuesta', parent_note_id: 'cerrada' },
  );
  client.tables.note_attachments = [{ id: 'foto', note_id: 'cerrada', storage_path: 'notes/b/cerrada/f.jpg', attachment_type: 'photo' }];
  client.tables.note_reads = [];
  client.tables.favorites = [{ note_id: 'cerrada', user_id: ME }];
  return client;
}

test('repo: lo recibido sin abrir no trae texto, enlace, firma ni imágenes en ninguna lectura', async () => {
  const client = closedWorld();
  const repo = await SupabaseRepo.create();
  const hidden = (n) => assert.deepEqual([n.content, n.musicUrl, n.signaturePath, n.hasAttachments, n.isRead], ['', null, null, false, false]);
  hidden((await repo.listReceived()).find((n) => n.id === 'cerrada'));
  hidden((await repo.listFavorites()).find((n) => n.id === 'cerrada'));
  const detail = await repo.getNote('cerrada');
  hidden(detail);
  assert.deepEqual(detail.attachments, []);
  assert.equal(client.log.some((q) => q.table === 'note_attachments'), false, 'ni se consultan sus archivos');
  assert.equal(detail.openingEffect, 'confeti');
  assert.equal((await repo.getNote('respuesta')).parent.excerpt, '', 'tampoco como cita de la respuesta');
});

test('repo: una vez abierta llega completa', async () => {
  const client = closedWorld();
  client.tables.note_reads.push({ note_id: 'cerrada', user_id: ME });
  const repo = await SupabaseRepo.create();
  const detail = await repo.getNote('cerrada');
  assert.equal(detail.content, 'Secreto');
  assert.ok(detail.musicUrl);
  assert.equal(detail.attachments.length, 1);
  assert.equal((await repo.getNote('respuesta')).parent.excerpt, 'Secreto');
});

test('repo: si la lectura no se guarda, abrir falla y se dice', async () => {
  const client = closedWorld();
  const from = client.from;
  client.from = (table) => (table === 'note_reads'
    ? { upsert: async () => ({ error: { code: '42501', message: 'denegado' } }) }
    : from(table));
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.markRead('cerrada'), (e) => e.userMessage === 'No pudimos abrirla. Inténtalo nuevamente.');
});

test('repo: si no se puede saber qué está leído, se avisa en vez de cerrarlo todo', async () => {
  const client = closedWorld();
  const from = client.from;
  const broken = { then: (res) => res({ data: null, error: { code: '57014', message: 'tiempo agotado' } }) };
  const chain = new Proxy(broken, { get: (t, prop) => (prop === 'then' ? t.then : () => chain) });
  client.from = (table) => (table === 'note_reads' ? chain : from(table));
  const repo = await SupabaseRepo.create();
  const told = (e) => e.userMessage === 'No pudimos cargar tus noticas. Inténtalo nuevamente.';
  await assert.rejects(repo.listReceived(), told);
  await assert.rejects(repo.getNote('cerrada'), told);
});

test('efecto al abrir: solo los de la lista, «ninguno» por defecto, y se guarda con la notica', async () => {
  const base = { ...draft, spaceId: '33333333-3333-4333-8333-333333333333', send: true };
  assert.equal(noteInputSchema.parse({ ...base, openingEffect: undefined }).openingEffect, 'ninguno');
  assert.equal(noteInputSchema.parse({ ...base, openingEffect: 'petalos' }).openingEffect, 'petalos');
  assert.equal(noteInputSchema.safeParse({ ...base, openingEffect: 'fuegos' }).success, false);
  const client = world();
  await (await SupabaseRepo.create()).saveNote({ ...draft, spaceId: B, send: false, openingEffect: 'escarcha' }, []);
  assert.equal(client.log.find((q) => q.table === 'notes' && q.op === 'insert').payload.opening_effect, 'escarcha');
});

test('cuenta regresiva: más fina a medida que se acerca, en singular cuando toca', () => {
  const s = (d, h, m, sec) => (d * 86400 + h * 3600 + m * 60 + sec) * 1000;
  assert.equal(formatRemaining(s(2, 4, 30, 0)), 'Faltan 2 d 4 h');
  assert.equal(formatRemaining(s(1, 0, 0, 0)), 'Falta 1 d');
  assert.equal(formatRemaining(s(0, 4, 12, 40)), 'Faltan 4 h 12 min');
  assert.equal(formatRemaining(s(0, 0, 12, 30)), 'Faltan 12 min 30 s');
  assert.equal(formatRemaining(s(0, 0, 1, 0)), 'Falta 1 min');
  assert.equal(formatRemaining(400), 'Falta 1 s');
  assert.equal(formatRemaining(0), 'Ya casi se abre');
  assert.equal(formatRemaining(-5000), 'Ya casi se abre');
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

// Va antes que los demás envíos: `configure()` solo recuerda el éxito.
test('push: unas claves VAPID inválidas no rompen la petición', async () => {
  pushWorld();
  globalThis.fake.vapidError = true;
  await notifyUser('ana', 'new_notes', { spaceId: A });
  assert.deepEqual(globalThis.fake.sent, []);
});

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
  // Only a note with an image can stay without words: the repository and the database check that.
  assert.equal(noteEditSchema.parse(edit({ content: '   \n ' })).content, '');
  // El motivo concreto sale de linkProblem: el mismo texto que muestran los formularios.
  for (const [url, reason] of [
    ['http://open.spotify.com/x', LINK_PROBLEMS.http], ['javascript:alert(1)', LINK_PROBLEMS.noHttps], ['no es un enlace', LINK_PROBLEMS.spaces],
    ['https://127.0.0.1/x', LINK_PROBLEMS.forbiddenAddress], ['https://ejemplo', LINK_PROBLEMS.badDomain], ['www.tiktok.com/@a/video/1', LINK_PROBLEMS.bareWww],
    [`https://ejemplo.com/${'a'.repeat(500)}`, LINK_PROBLEMS.tooLong],
  ]) {
    assert.throws(() => noteEditSchema.parse(edit({ musicUrl: url })), (e) => e.issues.some((i) => i.message === reason), url);
  }
  // Cualquier https público vale, no solo música.
  assert.equal(noteEditSchema.parse(edit({ musicUrl: 'https://ejemplo.test/cancion' })).musicUrl, 'https://ejemplo.test/cancion');
  assert.throws(() => noteEditSchema.parse(edit({ id: 'no-uuid' })));
  assert.throws(() => noteEditSchema.parse(edit({ spaceId: undefined })));
  // Nada más pasa por aquí: lo demás de la notica no es editable.
  assert.deepEqual(Object.keys(noteEditSchema.parse({ ...edit(), paperColor: 'rosa', ink: 'azul', scheduledAt: '2030-01-01T00:00:00Z' })).sort(), ['content', 'id', 'musicUrl', 'spaceId']);
  // Un enlace antiguo sin tocar: `keepLink` deja el enlace como está (musicUrl: undefined = sin cambio).
  const kept = noteEditSchema.parse(edit({ keepLink: true }));
  assert.equal(kept.musicUrl, undefined);
  assert.equal('keepLink' in kept, false);
  assert.equal(noteEditSchema.parse(edit({ keepLink: false, musicUrl: 'https://ejemplo.com/' })).musicUrl, 'https://ejemplo.com/');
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

test('repo: editar con un enlace antiguo sin tocar manda solo el texto (no reenvía music_url)', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  await repo.editNote({ spaceId: B, id: 'nota-b', content: 'Solo el texto', musicUrl: undefined });
  const q = client.log.find((x) => x.table === 'notes' && x.op === 'update');
  assert.deepEqual(q.payload, { content: 'Solo el texto' }, 'sin music_url');
  // Y quitar el enlace sigue siendo null explícito.
  client.log.length = 0;
  await repo.editNote({ spaceId: B, id: 'nota-b', content: 'Sin enlace', musicUrl: null });
  assert.deepEqual(client.log.find((x) => x.table === 'notes' && x.op === 'update').payload, { content: 'Sin enlace', music_url: null });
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
  // Los marcos permitidos son exactamente los tres reproductores, y los iframes salen de esos mismos orígenes.
  assert.ok(config.includes(`const PLAYER_ORIGINS = ["${YOUTUBE_EMBED_ORIGIN}", "${SPOTIFY_EMBED_ORIGIN}", "${TIKTOK_EMBED_ORIGIN}"];`));
  assert.ok(config.includes('`frame-src ${PLAYER_ORIGINS.join(" ")}`'));
  assert.equal((config.match(/frame-src/g) ?? []).length, 1);
  assert.match(config, /"Referrer-Policy", value: "no-referrer"/, 'la política del sitio sigue cerrada; el iframe la relaja solo para sí');
  for (const url of [`https://youtu.be/${YT}`, `https://www.youtube.com/playlist?list=${YT_LIST}`, `https://open.spotify.com/track/${SP}`]) {
    assert.ok([YOUTUBE_EMBED_ORIGIN, SPOTIFY_EMBED_ORIGIN].some((o) => parseSong(url).embedUrl.startsWith(`${o}/embed/`)), url);
  }
  assert.ok(parseSong('https://www.tiktok.com/@alguien/video/7000000000000000001').embedUrl.startsWith(`${TIKTOK_EMBED_ORIGIN}/player/v1/`));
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


// ---------------------------------------------------------------- Enlaces y TikTok

const TT_ID = '6718335390845095173';

test('enlace: cualquier https público vale, con una sola validación estricta', () => {
  for (const url of [
    'https://www.instagram.com/reel/Cxyz123/', 'https://ejemplo.test/cancion', 'https://sub.dominio.co/a?b=1#c',
    '  https://open.spotify.com/track/1  ', 'https://xn--bcher-kva.example/', 'https://HTTPS.Ejemplo.COM/x', 'https://ejemplo.com:443/x',
  ]) {
    assert.ok(parseLink(url), url);
    assert.equal(isValidLink(url), true, url);
  }
  const bad = [
    'http://ejemplo.com/', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://ejemplo.com', '//ejemplo.com', 'ejemplo.com', '',
    'https://usuario@ejemplo.com/', 'https://usuario:clave@ejemplo.com/', 'https://@ejemplo.com/', 'https://ejemplo.com@evil.com/',
    'https://ejemplo.com:8443/', 'https://ejemplo.com:80/',
    'https://127.0.0.1/', 'https://10.0.0.1/x', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'https://[2001:db8::1]/',
    'https://localhost/', 'https://app.localhost/', 'https://impresora.local/', 'https://api.internal/', 'https://router.lan/',
    'https://ejemplo/', 'https://intranet/', 'https://ejemplo.com./', 'https://-malo.com/', 'https://a..com/', 'https://ejemplo.c/',
    'https://ejemplo.com/a b', 'https://ejemplo.com/\tx', 'https://ejemplo.com/\nx', 'https://ejemplo.com/\u0000', 'https://ejemplo.com/\u202Efdp',
    'https://ejemplo.com\\@evil.com/', 'https://ejem plo.com/', `https://ejemplo.com/${'a'.repeat(500)}`,
  ];
  for (const url of bad) assert.equal(isValidLink(url), false, JSON.stringify(url));
  assert.equal(isValidLink(null), false);
  assert.equal(isValidLink(42), false);
  // Justo en el límite.
  const edge = `https://ejemplo.com/${'a'.repeat(500 - 'https://ejemplo.com/'.length)}`;
  assert.equal(edge.length, 500);
  assert.equal(isValidLink(edge), true);
  assert.equal(isValidLink(`${edge}a`), false);
});

test('enlace: un dominio internacional parecido a otro se muestra como xn--, nunca como el sitio que imita', () => {
  const lookalike = 'https://аpple.com/id'; // «а» cirílica
  const info = describeLink(lookalike);
  assert.ok(info, 'es un enlace válido');
  assert.match(info.host, /^xn--/);
  assert.equal(info.label, null, 'no se hace pasar por Apple ni por nadie');
  assert.equal(hostLabel('www.instagram.com.evil.com'), null);
  assert.equal(hostLabel('notinstagram.com'), null);
});

test('enlace: nombres amables de hosts conocidos y ruta recortada', () => {
  assert.equal(hostLabel('www.instagram.com'), 'Instagram');
  assert.equal(hostLabel('instagram.com'), 'Instagram');
  assert.equal(hostLabel('m.facebook.com'), 'Facebook');
  assert.equal(hostLabel('fb.watch'), null, 'los acortadores no tienen nombre amable');
  for (const short of ['t.co', 'pin.it', 'spotify.link', 'deezer.page.link', 'www.deezer.page.link']) assert.equal(hostLabel(short), null, short);
  assert.equal(hostLabel('twitter.com'), 'X');
  assert.equal(hostLabel('x.com'), 'X');
  assert.equal(hostLabel('www.pinterest.com'), 'Pinterest');
  assert.equal(hostLabel('music.apple.com'), 'Apple Music');
  assert.equal(hostLabel('www.deezer.com'), 'Deezer');
  assert.equal(hostLabel('soundcloud.com'), 'SoundCloud');
  assert.equal(hostLabel('ejemplo.com'), null);
  assert.deepEqual(describeLink('https://www.instagram.com/reel/Cxyz123/?igsh=abc'), { host: 'www.instagram.com', label: 'Instagram', path: '/reel/…' });
  assert.deepEqual(describeLink('https://ejemplo.com/articulo'), { host: 'ejemplo.com', label: null, path: '/articulo' });
  assert.deepEqual(describeLink('https://ejemplo.com/'), { host: 'ejemplo.com', label: null, path: '' });
  assert.equal(describeLink('https://ejemplo.com/' + 'x'.repeat(60)).path, `/${'x'.repeat(19)}…`);
  assert.equal(describeLink('http://ejemplo.com/'), null);
});

test('enlace: la marca de la lista es nota musical solo para música', () => {
  assert.equal(linkMarkKind('https://open.spotify.com/track/1'), 'song');
  assert.equal(linkMarkKind(`https://youtu.be/${TT_ID.slice(0, 11)}`), 'song');
  assert.equal(linkMarkKind(`https://www.tiktok.com/@alguien/video/${TT_ID}`), 'link');
  assert.equal(linkMarkKind('https://www.instagram.com/reel/abc/'), 'link');
  assert.equal(linkMarkKind('https://ejemplo.com/'), 'link');
  // Un valor guardado que ya no pasa la validación no se marca.
  for (const legacy of ['https://usuario@www.youtube.com:8443/watch?v=abc', 'https://www.youtube.com:8443/watch?v=abc', 'http://ejemplo.com/', 'https://localhost/x']) assert.equal(linkMarkKind(legacy), null, legacy);
});

test('TikTok: todas las formas del video se reconocen y todo sale de www.tiktok.com y del id', () => {
  for (const host of ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']) {
    const song = parseSong(`https://${host}/@alguien/video/${TT_ID}?is_from_webapp=1&sender_device=pc#x`);
    assert.ok(song, host);
    assert.equal(song.provider, 'tiktok');
    assert.equal(song.key, `tiktok:video:${TT_ID}`);
    assert.equal(song.embedUrl, `https://www.tiktok.com/player/v1/${TT_ID}`);
    assert.equal(song.openUrl, `https://www.tiktok.com/@alguien/video/${TT_ID}`);
    assert.equal(song.oembedUrl, `https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/@alguien/video/${TT_ID}`)}`);
    assert.equal(song.handle, 'alguien');
    for (const text of [song.embedUrl, song.openUrl, song.oembedUrl]) assert.equal(new URL(text).host, 'www.tiktok.com');
  }
  // Usuarios con puntos, guiones bajos y números.
  assert.equal(parseSong(`https://www.tiktok.com/@a.b_c9/video/${TT_ID}`).handle, 'a.b_c9');
  // El reproductor no depende de nada que escriba la persona más allá del id.
  assert.equal(parseSong(`https://www.tiktok.com/@alguien/video/${TT_ID}?x=https://evil.example/`).embedUrl, `https://www.tiktok.com/player/v1/${TT_ID}`);
  assert.equal(classifyLink(`https://www.tiktok.com/@alguien/video/${TT_ID}`).kind, 'song');
  assert.deepEqual(THUMBNAIL_RULES.tiktok, [], 'sin portadas de TikTok');
});

test('TikTok: lo parecido a TikTok no se reconoce', () => {
  for (const url of [
    `https://tiktok.com.evil.com/@alguien/video/${TT_ID}`, `https://www.tiktok.com.evil.com/@alguien/video/${TT_ID}`,
    `https://eviltiktok.com/@alguien/video/${TT_ID}`, `https://tiktok.evil.com/@alguien/video/${TT_ID}`, `https://evil.com/tiktok.com/@alguien/video/${TT_ID}`,
    `http://www.tiktok.com/@alguien/video/${TT_ID}`, `https://usuario@www.tiktok.com/@alguien/video/${TT_ID}`, `https://www.tiktok.com:8443/@alguien/video/${TT_ID}`,
    `https://www.tiktok.com/@alguien/video/${TT_ID}a`, 'https://www.tiktok.com/@alguien/video/123', `https://www.tiktok.com/@alguien/video/${'9'.repeat(30)}`,
    `https://www.tiktok.com/@/video/${TT_ID}`, `https://www.tiktok.com/@${'a'.repeat(30)}/video/${TT_ID}`,
    `https://www.tiktok.com/@a"b/video/${TT_ID}`, `https://www.tiktok.com/@a%22b/video/${TT_ID}`, `https://www.tiktok.com/@a<b>/video/${TT_ID}`, `https://www.tiktok.com/@a b/video/${TT_ID}`,
    `https://www.tiktok.com/alguien/video/${TT_ID}`, `https://www.tiktok.com/@alguien/live/${TT_ID}`, `https://www.tiktok.com/@alguien/photo/${TT_ID}`, `https://m.tiktok.com/@alguien/photo/${TT_ID}`, 'https://www.tiktok.com/@alguien', 'https://www.tiktok.com/',
    `https://www.tiktok.com/embed/v2/${TT_ID}`, `https://vm.tiktok.com/@alguien/video/${TT_ID}`,
  ]) {
    assert.equal(parseSong(url), null, url);
  }
});

test('TikTok: enlaces cortos tiktok.com/t, vm. y vt.', () => {
  const ok = [
    ['https://vm.tiktok.com/ZMabcdefg/', 'vm.tiktok.com', 'ZMabcdefg'],
    ['https://vt.tiktok.com/ZSabc123/?x=1', 'vt.tiktok.com', 'ZSabc123'],
    ['https://www.tiktok.com/t/ZTabcdef12/', 'www.tiktok.com', 'ZTabcdef12'],
    ['https://tiktok.com/t/ZTabcdef12', 'www.tiktok.com', 'ZTabcdef12'],
  ];
  for (const [url, host, code] of ok) {
    const short = parseTikTokShort(url);
    assert.ok(short, url);
    assert.equal(short.host, host);
    assert.equal(short.code, code);
    assert.equal(short.shortUrl, host === 'www.tiktok.com' ? `https://www.tiktok.com/t/${code}` : `https://${host}/${code}`);
    assert.equal(parseSong(url), null, 'un enlace corto no se incrusta hasta resolverlo');
    assert.equal(classifyLink(url).kind, 'tiktok-short');
  }
  for (const url of [
    'https://vm.tiktok.com.evil.com/ZMabcdefg/', 'https://evil.com/vm.tiktok.com/ZMabcdefg', 'https://vm.tiktok.com/', 'https://vm.tiktok.com/abc',
    'https://vm.tiktok.com/ZMabc/def', 'https://vm.tiktok.com/Z%20Mabcdef', `https://vm.tiktok.com/${'a'.repeat(40)}`, 'http://vm.tiktok.com/ZMabcdefg',
    'https://www.tiktok.com/t/', 'https://www.tiktok.com/t/ab', 'https://www.tiktok.com/x/ZTabcdef12', 'https://vm.tiktok.com:8080/ZMabcdefg',
  ]) {
    assert.equal(parseTikTokShort(url), null, url);
  }
});

const shortOf = (url) => parseTikTokShort(url);
const redirect = (location, status = 302) => async () => new Response(null, { status, headers: location === undefined ? {} : { location } });

test('TikTok corto: una sola consulta al host fijo, sin seguir redirecciones, y solo acepta un video de tiktok.com', async () => {
  const short = shortOf('https://vm.tiktok.com/ZMabcdefg/?evil=https://evil.example/');
  const realFetch = globalThis.fetch;
  const calls = [];
  const respond = (fn) => async (url, options) => { calls.push({ url, options }); return fn(url, options); };
  try {
    globalThis.fetch = respond(redirect(`https://www.tiktok.com/@alguien/video/${TT_ID}?_r=1&u_code=x`));
    const song = await lookupTikTokShort(short);
    assert.equal(song.provider, 'tiktok');
    assert.equal(song.key, `tiktok:video:${TT_ID}`);
    assert.equal(calls.length, 1, 'una sola consulta');
    assert.equal(calls[0].url, 'https://vm.tiktok.com/ZMabcdefg');
    assert.equal(calls[0].options.redirect, 'manual');
    assert.ok(calls[0].options.signal instanceof AbortSignal);
    assert.deepEqual(await resolveTikTokShort(short), song);

    // Otra forma del video (m.tiktok.com) también sale del host canónico.
    calls.length = 0;
    globalThis.fetch = respond(redirect(`https://m.tiktok.com/@otra.persona/video/${TT_ID}`));
    const other = await lookupTikTokShort(short);
    assert.equal(other.handle, 'otra.persona');
    assert.equal(new URL(other.embedUrl).host, 'www.tiktok.com');

    // Una Location larga (seguimiento de «compartir») no impide resolver: solo cuentan origen y ruta.
    calls.length = 0;
    const long = `https://www.tiktok.com/@alguien/video/${TT_ID}?${'a'.repeat(1500)}#${'b'.repeat(100)}`;
    assert.ok(long.length > 1500);
    globalThis.fetch = respond(redirect(long));
    assert.equal((await lookupTikTokShort(short)).key, `tiktok:video:${TT_ID}`);

    // Respuesta definitiva que no es un video: null (otro host, la portada, otra página, otro corto, http, 404).
    for (const [name, handler] of [
      ['otro host', redirect(`https://evil.example/@alguien/video/${TT_ID}`)],
      ['host parecido', redirect(`https://tiktok.com.evil.com/@alguien/video/${TT_ID}`)],
      ['portada de TikTok', redirect('https://www.tiktok.com/?_r=1')],
      ['http', redirect(`http://www.tiktok.com/@alguien/video/${TT_ID}`)],
      ['bucle a otro corto', redirect('https://vm.tiktok.com/ZMotro1234')],
      ['Location relativo (se queda en el host corto)', redirect(`/@otra.persona/video/${TT_ID}`)],
      ['bucle a sí mismo', redirect('https://vm.tiktok.com/ZMabcdefg')],
      ['javascript', redirect('javascript:alert(1)')],
      ['foto', redirect(`https://www.tiktok.com/@alguien/photo/${TT_ID}`)],
      ['404', async () => new Response('no', { status: 404 })],
    ]) {
      calls.length = 0;
      globalThis.fetch = respond(handler);
      assert.equal(await lookupTikTokShort(short), null, name);
      assert.equal(calls.length, 1, `${name}: nunca una segunda consulta`);
    }

    // Lo que no es una respuesta clara LANZA (no es «no hay video», es «no sabemos»): sin Location, Location enorme
    // o inválido, 200 (captcha, página de bloqueo), 403, 429 y 5xx.
    for (const [name, handler] of [
      ['sin Location', redirect(undefined)],
      ['Location enorme', redirect(`https://www.tiktok.com/@alguien/video/${TT_ID}?${'a'.repeat(9000)}`)],
      ['Location inválido', redirect('http://[')],
      ['200', async () => new Response('<html>captcha</html>', { status: 200 })],
      ['403', async () => new Response('no', { status: 403 })],
      ['429', async () => new Response('no', { status: 429 })],
      ['503', async () => new Response('no', { status: 503 })],
    ]) {
      calls.length = 0;
      globalThis.fetch = respond(handler);
      await assert.rejects(lookupTikTokShort(short), name);
      assert.equal(calls.length, 1, `${name}: una sola consulta`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('TikTok corto: solo se guarda en caché un video resuelto; lo demás se vuelve a consultar y resolve nunca lanza', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  const answer = (handler) => { globalThis.fetch = async (...a) => { calls += 1; return handler(...a); }; };
  try {
    // Un video resuelto: una sola consulta, aunque se pida dos veces.
    globalThis.__cacheStore?.clear();
    const ok = shortOf('https://vm.tiktok.com/ZMcached01');
    answer(redirect(`https://www.tiktok.com/@alguien/video/${TT_ID}?_r=1`));
    const first = await resolveTikTokShort(ok);
    assert.equal(first.key, `tiktok:video:${TT_ID}`);
    assert.deepEqual(await resolveTikTokShort(ok), first);
    assert.equal(calls, 1, 'el video resuelto se guarda');

    // Todo lo demás (no es un video, 403, captcha, 429, 5xx, sin red, tiempo agotado) devuelve null sin guardarse:
    // la siguiente vez se vuelve a preguntar, y nunca lanza.
    const other = shortOf('https://vt.tiktok.com/ZSnotcached');
    for (const [name, handler] of [
      ['portada', redirect('https://www.tiktok.com/?_r=1')],
      ['403', async () => new Response('x', { status: 403 })],
      ['captcha', async () => new Response('<html>captcha</html>', { status: 200 })],
      ['429', async () => new Response('x', { status: 429 })],
      ['503', async () => new Response('x', { status: 503 })],
      ['sin Location', redirect(undefined)],
      ['sin red', async () => { throw new TypeError('fetch failed'); }],
    ]) {
      calls = 0;
      answer(handler);
      assert.equal(await resolveTikTokShort(other), null, name);
      assert.equal(await resolveTikTokShort(other), null, name);
      assert.equal(calls, 2, `${name}: no se guarda en caché`);
    }

    const slow = shortOf('https://www.tiktok.com/t/ZTslow1234');
    globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason));
    });
    const started = Date.now();
    assert.equal(await resolveTikTokShort(slow), null, 'tiempo agotado');
    const waited = Date.now() - started;
    assert.ok(waited >= 1500 && waited < 3500, `espera unos 2 s (${waited} ms)`);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.__cacheStore?.clear();
  }
});

test('TikTok oEmbed: la respuesta real no trae título (sin datos), y si los trae se limpian', () => {
  const song = parseSong(`https://www.tiktok.com/@scout2015/video/${TT_ID}`);
  // Forma real verificada contra https://www.tiktok.com/oembed: sin title, author_name ni thumbnail_url.
  const real = {
    version: '1.0', type: 'video', width: '325', height: '578',
    html: `<iframe height="578" width="325" src="https://www.tiktok.com/player/v1/${TT_ID}?embed_from=oembed"></iframe>`,
    provider_url: 'https://www.tiktok.com', provider_name: 'TikTok', embed_product_id: TT_ID, embed_type: 'video',
  };
  assert.equal(validateOembed(real, song), null);
  const meta = validateOembed({ ...real, title: 'Un\u0007 video\n bonito', author_name: 'scout2015', thumbnail_url: 'https://p16.tiktokcdn.com/x.jpg' }, song);
  assert.equal(meta.title, 'Un video bonito');
  assert.equal(meta.author, 'scout2015');
  assert.equal(meta.thumbnail, null, 'nunca portada de TikTok');
  assert.equal(validateOembed('x', song), null);
  assert.equal(validateOembed(null, song), null);
});

test('enlace: cada rechazo trae su motivo, y lo que vale no trae ninguno', () => {
  const cases = [
    ['', null], ['   ', null], ['https://ejemplo.com/a', null], [' https://ejemplo.com/a ', null],
    ['ejemplo.com/a', LINK_PROBLEMS.noHttps], ['javascript:alert(1)', LINK_PROBLEMS.noHttps], ['data:text/html,x', LINK_PROBLEMS.noHttps],
    ['www.tiktok.com/@a/video/1', LINK_PROBLEMS.bareWww], ['WWW.ejemplo.com', LINK_PROBLEMS.bareWww],
    ['http://ejemplo.com/', LINK_PROBLEMS.http],
    [`https://ejemplo.com/${'a'.repeat(500)}`, LINK_PROBLEMS.tooLong], ['x'.repeat(501), LINK_PROBLEMS.tooLong],
    ['https://ejemplo.com/a b', LINK_PROBLEMS.spaces], ['mira esto', LINK_PROBLEMS.spaces],
    ['https://ejemplo.com/‮fdp', LINK_PROBLEMS.characters], ['https://ejemplo.com/\u0000', LINK_PROBLEMS.characters],
    ['https://127.0.0.1/', LINK_PROBLEMS.forbiddenAddress], ['https://2130706433/', LINK_PROBLEMS.forbiddenAddress], ['https://[::1]/', LINK_PROBLEMS.forbiddenAddress],
    ['https://localhost/', LINK_PROBLEMS.forbiddenAddress], ['https://impresora.local/', LINK_PROBLEMS.forbiddenAddress],
    ['https://usuario@ejemplo.com/', LINK_PROBLEMS.forbiddenAddress], ['https://ejemplo.com@evil.com/', LINK_PROBLEMS.forbiddenAddress],
    ['https://ejemplo.com:8443/', LINK_PROBLEMS.forbiddenAddress],
    ['https://ejemplo/', LINK_PROBLEMS.badDomain], ['https://-malo.com/', LINK_PROBLEMS.badDomain], ['https://a..com/', LINK_PROBLEMS.badDomain], ['https://ejemplo.c/', LINK_PROBLEMS.badDomain],
  ];
  for (const [value, expected] of cases) {
    assert.equal(linkProblem(value), expected, JSON.stringify(value));
    // Coherente con el validador: hay motivo si y solo si no vale (salvo vacío, que es «sin enlace»).
    if (value.trim()) assert.equal(linkProblem(value) === null, isValidLink(value), `coherencia ${JSON.stringify(value)}`);
  }
  assert.equal(linkProblem(null), LINK_PROBLEMS.noHttps);
});

test('enlace: de un texto compartido se extrae el primer https:// sin la puntuación del final', () => {
  for (const [text, link] of [
    ['Mira esto https://vm.tiktok.com/ZMabcdefg/ ¡qué risa!', 'https://vm.tiktok.com/ZMabcdefg/'],
    ['Mira esto https://vm.tiktok.com/ZMabcdefg/', 'https://vm.tiktok.com/ZMabcdefg/'],
    ['(https://ejemplo.com/a).', 'https://ejemplo.com/a'],
    ['Lee https://ejemplo.com/a, y luego https://otra.com/b', 'https://ejemplo.com/a'],
    ['mira: https://ejemplo.com/a?x=1&y=2.', 'https://ejemplo.com/a?x=1&y=2'],
    ['«https://ejemplo.com/a»', 'https://ejemplo.com/a'],
    ['Escucha\nhttps://open.spotify.com/track/abc?si=1\nBesos', 'https://open.spotify.com/track/abc?si=1'],
  ]) assert.equal(extractLink(text), link, text);
  // Lo que ya es un enlace solo, o no trae ninguno, no se toca (se está escribiendo).
  for (const same of ['https://ejemplo.com/a)', 'https://ejemplo.com/wiki/Foo_(bar)', 'https://', 'http://ejemplo.com/a', 'hola', '', 'www.ejemplo.com', 'ejemplo.com https://']) {
    assert.equal(extractLink(same), same, same);
  }
});

test('enlace: el host se divide para resaltar el dominio real, con sufijos de dos niveles', () => {
  const cases = [
    ['www.instagram.com', 'www.', 'instagram.com'],
    ['instagram.com', '', 'instagram.com'],
    ['accounts.google.com.verify-session.evil-example.xyz', 'accounts.google.com.verify-session.', 'evil-example.xyz'],
    ['accounts.google.com.verify-session.com.evil.xyz', 'accounts.google.com.verify-session.com.', 'evil.xyz'],
    ['www.bbc.co.uk', 'www.', 'bbc.co.uk'], ['bbc.co.uk', '', 'bbc.co.uk'], ['login.banco.com.co', 'login.', 'banco.com.co'],
    ['a.b.tienda.com.br', 'a.b.', 'tienda.com.br'], ['x.com.ar', '', 'x.com.ar'], ['www.ejemplo.com.mx', 'www.', 'ejemplo.com.mx'],
    ['xn--pple-43d.com', '', 'xn--pple-43d.com'], ['localhostish', '', 'localhostish'],
  ];
  for (const [host, prefix, domain] of cases) {
    const parts = splitHost(host);
    assert.deepEqual(parts, { prefix, domain }, host);
    assert.equal(parts.prefix + parts.domain, host, 'nunca se pierde ni se recorta nada');
  }
});

test('enlace: en alojamiento compartido se resalta el nombre elegido, no la plataforma', () => {
  assert.deepEqual(splitHost('paypal-login.github.io'), { prefix: '', domain: 'paypal-login.github.io' });
  assert.deepEqual(splitHost('cuenta.verificar.vercel.app'), { prefix: 'cuenta.', domain: 'verificar.vercel.app' });
  assert.deepEqual(splitHost('www.github.io'), { prefix: '', domain: 'www.github.io' });
});

test('enlace: un esquema escrito «Https://» se guarda en minúsculas (la columna exige https:// en minúsculas)', () => {
  const parsed = noteEditSchema.safeParse({
    spaceId: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222',
    content: 'hola', musicUrl: '  HTTPS://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC  ',
  });
  assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues));
  assert.equal(parsed.data.musicUrl, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  // Lo que no es https sigue rechazado, con mayúsculas o sin ellas.
  assert.equal(noteEditSchema.safeParse({
    spaceId: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222',
    content: 'hola', musicUrl: 'HTTP://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
  }).success, false);
});

test('enlace: la ruta se muestra tal como está guardada, sin decodificar ni caracteres de dirección', () => {
  const path = (url) => describeLink(url).path;
  // Nada se decodifica: un %E2%80%AE (inversión de dirección), un %0A o un %2F se ven como texto.
  assert.equal(path('https://ejemplo.com/a%E2%80%AEb'), '/a%E2%80%AEb');
  assert.equal(path('https://ejemplo.com/a%0Ab/c'), '/a%0Ab/…');
  assert.equal(path('https://ejemplo.com/https:%2F%2Fwww.paypal.com%2Flogin'), '/https:%2F%2Fwww.pay…');
  assert.equal(path('https://ejemplo.com/%2F%2Fwww.paypal.com'), '/%2F%2Fwww.paypal.com');
  assert.equal(path('https://ejemplo.com/https://www.paypal.com/login'), '/https:/…');
  for (const url of ['https://ejemplo.com/a%E2%80%AEb', 'https://ejemplo.com/%0A%0D', 'https://ejemplo.com/%C2%80x', 'https://ejemplo.com/‮abc']) {
    const info = describeLink(url);
    if (!info) continue; // un carácter crudo de dirección ni siquiera pasa la validación
    assert.doesNotMatch(info.path, /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/, url);
    assert.ok(info.path.length <= 24, url);
  }
  assert.equal(describeLink('https://ejemplo.com/‮abc'), null);
  // Sin decodificar también quiere decir sin romper: se recorta lo largo.
  assert.ok(path(`https://ejemplo.com/${'%E2%80%AE'.repeat(30)}`).length <= 24);
});

test('foto: GIF, APNG y WebP animado se envían tal cual; lo fijo se puede reducir', () => {
  const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p))));
  const zeros = (n) => new Array(n).fill(0);
  // Trozo PNG: longitud, tipo, datos y CRC (que aquí no se revisa).
  const chunk = (type, size) => bytes([0, 0, 0, size], type, zeros(size + 4));
  const png = (...chunks) => bytes([0x89], 'PNG', [13, 10, 26, 10], ...chunks);
  const webp = (kind, flags) => bytes('RIFF', zeros(4), 'WEBP', kind, [10, 0, 0, 0, flags], zeros(9));

  assert.equal(mustKeepOriginal(bytes('GIF89a', zeros(8))), true);
  assert.equal(mustKeepOriginal(png(chunk('IHDR', 13), chunk('acTL', 8), chunk('IDAT', 4))), true);
  assert.equal(mustKeepOriginal(webp('VP8X', 0x12)), true, 'WebP animado y con transparencia');

  assert.equal(mustKeepOriginal(png(chunk('IHDR', 13), chunk('IDAT', 4))), false);
  assert.equal(mustKeepOriginal(png(chunk('IHDR', 13), chunk('IDAT', 4), chunk('acTL', 8))), false, 'acTL tardío no anima');
  assert.equal(mustKeepOriginal(webp('VP8X', 0x10)), false, 'WebP fijo con transparencia');
  assert.equal(mustKeepOriginal(webp('VP8 ', 0x02)), false);
  assert.equal(mustKeepOriginal(bytes([0xff, 0xd8, 0xff, 0xe0], zeros(8))), false);
  assert.equal(mustKeepOriginal(bytes([0x89], 'PNG')), false, 'cortado');
  assert.equal(mustKeepOriginal(new Uint8Array()), false);
});

// ------------------------------------------------------ Nuestra playlist

const SPACE_UUID = '33333333-3333-4333-8333-333333333333';
const PL_YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const PL_SP = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
const PL_TT = 'https://www.tiktok.com/@alguien/video/7234567890123456789';

test('playlist: la dedicatoria solo acepta YouTube o Spotify y guarda el enlace canónico', () => {
  const ok = (musicUrl, message = '') => dedicationSchema.safeParse({ spaceId: SPACE_UUID, musicUrl, message });
  assert.equal(ok(PL_YT).data.musicUrl, PL_YT);
  assert.equal(ok('https://youtu.be/dQw4w9WgXcQ?si=rastreo&t=3').data.musicUrl, PL_YT);
  assert.equal(ok('https://m.youtube.com/watch?v=dQw4w9WgXcQ').data.musicUrl, PL_YT);
  assert.equal(ok('https://open.spotify.com/intl-es/track/4uLU6hMCjMI75M1A2tKUQC?si=abc').data.musicUrl, PL_SP);
  // Texto compartido desde la app: se extrae el primer enlace.
  assert.equal(ok(`Mira esta canción: ${PL_SP}?si=xyz ¡te la dedico!`).data.musicUrl, PL_SP);
  for (const bad of [PL_TT, 'https://example.com/cancion.mp3', 'http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'hola', '', 'javascript:alert(1)',
    'https://www.youtube.com/@canal', 'https://open.spotify.com/user/alguien']) {
    assert.equal(ok(bad).success, false, bad);
  }
  assert.match(ok(PL_TT).error.issues[0].message, /YouTube o Spotify/);
});

test('playlist: el mensaje de la dedicatoria es opcional, de una línea y de hasta 140', () => {
  const parse = (message) => dedicationSchema.safeParse({ spaceId: SPACE_UUID, musicUrl: PL_YT, message });
  assert.equal(parse('').data.message, null);
  assert.equal(parse('   ').data.message, null);
  assert.equal(parse(undefined).data.message, null);
  assert.equal(parse('Para ti\n\n  hoy').data.message, 'Para ti hoy');
  assert.equal(parse('a'.repeat(140)).success, true);
  const long = parse('a'.repeat(141));
  assert.equal(long.success, false);
  assert.match(long.error.issues[0].message, /140/);
  assert.equal(dedicationSchema.safeParse({ spaceId: 'no-uuid', musicUrl: PL_YT, message: '' }).success, false);
});

test('playlist: el mensaje de la dedicatoria se cuenta en puntos de código, como en la base', () => {
  const parse = (message) => dedicationSchema.safeParse({ spaceId: SPACE_UUID, musicUrl: PL_YT, message });
  assert.equal(parse('😀'.repeat(140)).success, true, '140 emojis son 280 unidades UTF-16 y valen');
  assert.equal(parse('😀'.repeat(141)).success, false);
});

test('playlist: playlistSong deja solo YouTube y Spotify', () => {
  assert.equal(playlistSong(PL_YT).provider, 'youtube');
  assert.equal(playlistSong(PL_SP).provider, 'spotify');
  assert.equal(playlistSong(PL_TT), null);
  assert.equal(playlistSong('https://example.com/x'), null);
  assert.equal(playlistSong(null), null);
  assert.equal(playlistSong(undefined), null);
});

test('playlist: el texto de una notica se muestra en una línea y se recorta a 140', () => {
  assert.equal(noteMessage('  Hola\n\n  mundo  '), 'Hola mundo');
  assert.equal(noteMessage('   \n  '), null);
  const out = noteMessage('x'.repeat(300));
  assert.equal(out.length, 140);
  assert.ok(out.endsWith('…'));
});

test('playlist: el recorte cuenta puntos de código: un emoji vale uno y nunca se parte', () => {
  const points = (text) => Array.from(text).length;
  // 200 emojis (400 unidades UTF-16): quedan 139 y los puntos suspensivos.
  const long = noteMessage('😀'.repeat(200));
  assert.equal(points(long), 140);
  assert.equal(long, `${'😀'.repeat(139)}…`);
  assert.doesNotMatch(long, /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/, 'sin mitades de un par suplente');
  // Justo 140 puntos de código (280 unidades): no se toca.
  assert.equal(noteMessage('🎵'.repeat(140)), '🎵'.repeat(140));
  assert.equal(points(noteMessage('🎵'.repeat(141))), 140);
  // Se corta en un espacio: no queda uno antes de los puntos suspensivos.
  assert.equal(noteMessage(`${'a'.repeat(138)} 🎶🎶🎶`), `${'a'.repeat(138)}…`);
  assert.equal(clipCodePoints('a😀b', 2), 'a😀');
  assert.equal(clipCodePoints('abc', 5), 'abc');
});

test('playlist: noteMessage da lo mismo que space_playlist() en la base (casos compartidos con supabase/tests)', () => {
  const cases = JSON.parse(readFileSync(new URL('../../supabase/tests/fixtures/playlist-messages.json', import.meta.url), 'utf8'));
  assert.ok(cases.length >= 10);
  for (const c of cases) assert.equal(noteMessage(c.content), c.message, c.name);
});

const PL_NOW = Date.parse('2026-12-21T12:00:00Z');
const note = (extra) => ({ id: 'n', authorId: 'bea', recipientId: ME, content: 'Una canción', musicUrl: PL_SP, status: 'sent', deliveredAt: '2026-12-20T00:00:00Z', ...extra });
const ids = (list) => list.map((e) => e.id);

test('playlist: una recibida sin abrir no adelanta su canción; abierta, sí', () => {
  const received = note({ id: 'recibida' });
  assert.deepEqual(notePlaylistEntries([received], ME, new Set(), PL_NOW), []);
  assert.deepEqual(notePlaylistEntries([received], ME, new Set(['otra']), PL_NOW), []);
  const [entry] = notePlaylistEntries([received], ME, new Set(['recibida']), PL_NOW);
  assert.deepEqual([entry.source, entry.noteId, entry.authorId, entry.musicUrl, entry.message], ['note', 'recibida', 'bea', PL_SP, 'Una canción']);
});

test('playlist: quien escribe ve la canción de lo que envió, sin esperar a que la abran', () => {
  const sent = note({ id: 'enviada', authorId: ME, recipientId: 'bea' });
  assert.deepEqual(ids(notePlaylistEntries([sent], ME, new Set(), PL_NOW)), ['enviada']);
  // Y la otra persona, mientras no la abra, no la ve en su lista.
  assert.deepEqual(notePlaylistEntries([sent], 'bea', new Set(), PL_NOW), []);
});

test('playlist: borradores y programadas no salen, ni para quien las escribió', () => {
  const list = [
    note({ id: 'borrador', authorId: ME, recipientId: 'bea', status: 'draft', deliveredAt: null }),
    note({ id: 'borrador-con-fecha', authorId: ME, recipientId: 'bea', status: 'draft', deliveredAt: '2026-12-20T00:00:00Z' }),
    note({ id: 'programada', authorId: ME, recipientId: 'bea', deliveredAt: '2026-12-25T00:00:00Z' }),
    note({ id: 'sin-entrega', authorId: ME, recipientId: 'bea', deliveredAt: null }),
    note({ id: 'programada-recibida', deliveredAt: '2026-12-25T00:00:00Z' }),
  ];
  assert.deepEqual(notePlaylistEntries(list, ME, new Set(list.map((n) => n.id)), PL_NOW), []);
  // Cuando llega la hora, sí.
  assert.deepEqual(ids(notePlaylistEntries(list.slice(2, 3), ME, new Set(), Date.parse('2026-12-25T00:00:01Z'))), ['programada']);
});

test('playlist: solo canciones de YouTube y Spotify, y nada de noticas ajenas', () => {
  const list = [
    note({ id: 'tiktok', musicUrl: PL_TT }),
    note({ id: 'otra-web', musicUrl: 'https://example.com/a.mp3' }),
    note({ id: 'sin-enlace', musicUrl: null }),
    note({ id: 'youtube', musicUrl: PL_YT }),
    note({ id: 'ajena', authorId: 'ana', recipientId: 'bea' }),
    note({ id: 'ajena-para-mi-pareja', authorId: 'bea', recipientId: 'ana' }),
  ];
  const opened = new Set(list.map((n) => n.id));
  assert.deepEqual(ids(notePlaylistEntries(list, ME, opened, PL_NOW)), ['youtube']);
});

const plRow = (extra) => ({ source: 'dedication', id: 'x', note_id: null, author_id: 'bea', music_url: PL_YT, message: 'Hola', created_at: '2026-12-20T00:00:00Z', ...extra });
const plEntry = (id, at, source = 'dedication', musicUrl = PL_YT) => ({ id, source, noteId: source === 'note' ? id : null, authorId: ME, musicUrl, message: null, at });
const plRows = (entries, limit = PLAYLIST_PAGE) => playlistFromRows(playlistRowsFor(entries, limit), limit);

test('playlist: se juntan de la más nueva a la más vieja, con orden estable', () => {
  const page = plRows([
    plEntry('d1', '2026-12-01T00:00:00Z'), plEntry('d2', '2026-12-10T00:00:00Z'), plEntry('dx', '2026-12-05T00:00:00Z'),
    plEntry('n1', '2026-12-05T00:00:00Z', 'note'), plEntry('n2', '2026-12-15T00:00:00Z', 'note'),
  ]);
  assert.deepEqual(ids(page.entries), ['n2', 'd2', 'dx', 'n1', 'd1']);
  assert.equal(page.more, false);
  assert.deepEqual(plRows([]), { entries: [], more: false });
});

test('playlist: el desempate es el de la base, al microsegundo y luego por id', () => {
  // La base devuelve microsegundos; JavaScript solo tiene milisegundos: el resto se compara aparte.
  const a = plRow({ id: 'b', created_at: '2026-12-20T00:00:00.123456+00:00' });
  const b = plRow({ id: 'a', created_at: '2026-12-20T00:00:00.123789+00:00' });
  const c = plRow({ id: 'c', created_at: '2026-12-20T00:00:00.123456+00:00' });
  assert.deepEqual(ids(playlistFromRows([a, b, c]).entries), ['a', 'b', 'c'], 'más nueva al microsegundo; si empatan, id ascendente');
  assert.deepEqual(ids(playlistFromRows([c, a, b]).entries), ['a', 'b', 'c'], 'no depende del orden de llegada');
  assert.deepEqual(ids(playlistFromRows([plRow({ id: 'z', created_at: '2026-12-20T00:00:00+00:00' }), plRow({ id: 'y', created_at: '2026-12-20T00:00:00.5+00:00' })]).entries), ['y', 'z']);
  const u1 = '0b3f6a52-0000-4000-8000-000000000001';
  const u2 = 'f1e2d3c4-0000-4000-8000-000000000001';
  assert.deepEqual(ids(playlistFromRows([plRow({ id: u2 }), plRow({ id: u1 })]).entries), [u1, u2], 'los uuid en minúsculas ordenan igual que en la base');
});

test('playlist: cuántas se muestran y cuántas se piden a la base', () => {
  assert.equal(playlistLimit(undefined), 100);
  assert.equal(playlistLimit('200'), 200);
  assert.equal(playlistLimit('250'), 200, 'en pasos de una página');
  assert.equal(playlistLimit('500'), 500);
  assert.equal(playlistLimit('9999'), 500);
  for (const bad of ['0', '-5', 'abc', '', '1e3', '100.5', '99999999', ['200']]) assert.equal(playlistLimit(bad), 100, String(bad));
  assert.equal(playlistFetchSize(100), 200, 'se pide el doble');
  assert.equal(playlistFetchSize(500), PLAYLIST_FETCH_MAX);
  assert.equal(playlistFetchSize(10_000), PLAYLIST_FETCH_MAX);
  assert.equal(playlistFetchSize(0), 200);
  assert.equal(PLAYLIST_MAX, 500);
});

test('playlist: más de 100 se recortan a lo pedido y avisan que hay más; con «Ver más» se llega a las viejas', () => {
  const many = Array.from({ length: 150 }, (_, i) => plEntry(`d${String(i).padStart(3, '0')}`, new Date(PL_NOW - i * 60000).toISOString()));
  const old = plEntry('vieja', '2026-06-01T00:00:00Z', 'note', PL_SP);
  const all = [...many, old];
  const first = plRows(all, 100);
  assert.equal(first.entries.length, 100);
  assert.equal(first.more, true);
  assert.ok(!ids(first.entries).includes('vieja'), 'la notica vieja queda más allá de la primera página');
  const second = plRows(all, 200);
  assert.equal(second.entries.length, 151);
  assert.equal(second.more, false);
  assert.equal(second.entries.at(-1).id, 'vieja');
  assert.deepEqual(ids(second.entries).slice(0, 100), ids(first.entries), 'la primera página es el inicio de la segunda');
  assert.equal(plRows(many.slice(0, 100), 100).more, false, 'justo 100: no hay más');
  assert.equal(playlistFromRows([], 100).more, false);
});

test('playlist: los enlaces que no se pueden incrustar no se comen el cupo', () => {
  const channel = 'https://www.youtube.com/@canaldemusica';
  const junk = Array.from({ length: 60 }, (_, i) => plEntry(`j${i}`, new Date(PL_NOW - i * 1000).toISOString(), 'dedication', channel));
  const songs = Array.from({ length: 100 }, (_, i) => plEntry(`s${String(i).padStart(3, '0')}`, new Date(PL_NOW - 3_600_000 - i * 1000).toISOString()));
  // Las 60 «basura» son las más nuevas: sin pedir de más, la página quedaría con 40 canciones.
  const page = plRows([...junk, ...songs], 100);
  assert.equal(page.entries.length, 100);
  assert.ok(page.entries.every((e) => e.id.startsWith('s')));
  assert.equal(page.more, false, 'se pidió de más y no sobró nada');
  // Si la base devuelve todo lo que se le pidió, puede haber más aunque no sobre nada.
  const full = Array.from({ length: 200 }, (_, i) => plRow({ id: `j${i}`, music_url: channel }));
  assert.deepEqual(playlistFromRows(full, 100), { entries: [], more: true });
});

test('playlist: lo que devuelve la base se vuelve a revisar y no se confía en formas raras', () => {
  const page = playlistFromRows([
    plRow({ id: 'ok' }),
    plRow({ id: 'tiktok', music_url: PL_TT }),
    plRow({ id: 'fuente-rara', source: 'otra' }),
    plRow({ id: 'sin-fecha', created_at: null }),
    plRow({ id: 'fecha-rota', created_at: 'ayer' }),
    plRow({ id: 'sin-autor', author_id: undefined }),
    plRow({ id: 'nota', source: 'note', note_id: 'nota-1', message: 'y'.repeat(500), created_at: '2026-12-21T00:00:00Z' }),
    plRow({ id: 'emoji', message: '😀'.repeat(300), created_at: '2026-12-18T00:00:00Z' }),
    plRow({ id: 'vacio', message: '', created_at: '2026-12-19T00:00:00Z' }),
  ]);
  const out = page.entries;
  assert.deepEqual(ids(out), ['nota', 'ok', 'vacio', 'emoji']);
  assert.equal(out[0].noteId, 'nota-1');
  assert.equal(out[0].message.length, 140);
  assert.equal(out[1].noteId, null);
  assert.equal(out[2].message, null);
  assert.equal(out[3].message, '😀'.repeat(140), 'el recorte cuenta puntos de código, no unidades UTF-16');
  assert.deepEqual(playlistFromRows(null), { entries: [], more: false });
  assert.deepEqual(playlistFromRows(undefined), { entries: [], more: false });
});

test('playlist: las noticas archivadas siguen en la lista, y las repetidas también', () => {
  // Archivar es un orden personal de quien escribe: no retira la canción (no hay campo que lo diga a la playlist).
  const archived = { ...note({ id: 'archivada', authorId: ME, recipientId: 'bea', musicUrl: PL_YT }), authorArchivedAt: '2026-12-20T10:00:00Z' };
  const twin = note({ id: 'gemela', authorId: ME, recipientId: 'bea', musicUrl: PL_YT, deliveredAt: '2026-12-19T00:00:00Z' });
  const dedication = { id: 'dedicada', source: 'dedication', noteId: null, authorId: 'bea', musicUrl: PL_YT, message: 'La misma', at: '2026-12-18T00:00:00Z' };
  const fromNotes = notePlaylistEntries([archived, twin], ME, new Set(), PL_NOW);
  assert.deepEqual(ids(fromNotes), ['archivada', 'gemela']);
  // La misma canción dos veces (en dos noticas y como dedicatoria) son tres entradas: no se deduplica.
  const page = plRows([...fromNotes, dedication]);
  assert.deepEqual(ids(page.entries), ['archivada', 'gemela', 'dedicada']);
  assert.ok(page.entries.every((e) => e.musicUrl === PL_YT));
  // Y una dedicatoria repetida de la misma persona también.
  assert.equal(plRows([dedication, { ...dedication, id: 'otra-vez', at: '2026-12-18T00:00:01Z' }]).entries.length, 2);
});

function playlistClient(rows) {
  const client = world();
  const original = client.rpc;
  client.rpc = async (name, args) => {
    if (name !== 'space_playlist') return original(name, args);
    client.log.push({ table: 'rpc:space_playlist', op: 'rpc', payload: args, filters: [] });
    return { data: typeof rows === 'function' ? rows(args) : rows, error: null };
  };
  return client;
}

test('repo: la playlist se pide con una sola consulta, acotada al espacio activo y con el doble de lo que se muestra', async () => {
  const client = playlistClient([
    { source: 'dedication', id: 'd', note_id: null, author_id: 'bea', music_url: PL_YT, message: 'Para ti', created_at: '2026-12-20T00:00:00Z' },
    { source: 'note', id: 'n', note_id: 'n', author_id: ME, music_url: PL_TT, message: null, created_at: '2026-12-21T00:00:00Z' },
  ]);
  const repo = await SupabaseRepo.create();
  const page = await repo.listPlaylist();
  assert.deepEqual(ids(page.entries), ['d'], 'lo que no es YouTube ni Spotify no sale aunque la base lo devuelva');
  assert.equal(page.more, false);
  const calls = client.log.filter((q) => q.table === 'rpc:space_playlist');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].payload, { p_space: B, p_limit: 200 });
  assert.deepEqual(client.log.filter((q) => q.table === 'dedications' || q.table === 'notes'), [], 'no lee tablas por su cuenta');
  await repo.listPlaylist(300);
  assert.equal(client.log.filter((q) => q.table === 'rpc:space_playlist').at(-1).payload.p_limit, 600);
  await repo.listPlaylist(100_000);
  assert.equal(client.log.filter((q) => q.table === 'rpc:space_playlist').at(-1).payload.p_limit, PLAYLIST_FETCH_MAX, 'nunca más de lo que la base acepta');
});

test('repo: la playlist corta después de quitar lo que no se puede incrustar', async () => {
  const channel = 'https://www.youtube.com/@canaldemusica';
  const rows = [
    ...Array.from({ length: 60 }, (_, i) => ({ source: 'dedication', id: `j${i}`, note_id: null, author_id: 'bea', music_url: channel, message: null, created_at: new Date(PL_NOW - i * 1000).toISOString() })),
    ...Array.from({ length: 130 }, (_, i) => ({ source: 'dedication', id: `s${String(i).padStart(3, '0')}`, note_id: null, author_id: 'bea', music_url: PL_YT, message: null, created_at: new Date(PL_NOW - 3_600_000 - i * 1000).toISOString() })),
  ];
  playlistClient(rows);
  const repo = await SupabaseRepo.create();
  const page = await repo.listPlaylist(100);
  assert.equal(page.entries.length, 100, 'los 60 enlaces de canal no se comen el cupo');
  assert.equal(page.more, true, 'sobraron 30 canciones');
  assert.ok(page.entries.every((e) => e.id.startsWith('s')));
});

test('repo: la vista previa y Supabase dan la misma página con lo mismo', async () => {
  // Misma lista de entradas visibles → mismas filas → misma página, sea quien sea el repositorio.
  const entries = [
    plEntry('d1', '2026-12-10T00:00:00Z'), plEntry('d2', '2026-12-12T00:00:00Z'),
    plEntry('n1', '2026-12-11T00:00:00Z', 'note', PL_SP), plEntry('canal', '2026-12-13T00:00:00Z', 'dedication', 'https://www.youtube.com/@canal'),
  ];
  const rows = playlistRowsFor(entries, 2);
  playlistClient(() => rows);
  const repo = await SupabaseRepo.create();
  const viaSupabase = await repo.listPlaylist(100);
  assert.deepEqual(viaSupabase, playlistFromRows(rows, 100));
  assert.deepEqual(ids(viaSupabase.entries), ['d2', 'n1', 'd1']);
});

test('repo: si la playlist no carga, se dice en vez de mostrarla vacía', async () => {
  const client = world();
  client.rpc = async () => ({ data: null, error: { code: '57014', message: 'tiempo agotado' } });
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.listPlaylist(), (e) => e.userMessage === 'No pudimos cargar la playlist. Inténtalo nuevamente.');
});

test('repo: dedicar guarda lo propio en el espacio activo y no avisa por push', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  const out = await repo.createDedication({ spaceId: B, musicUrl: PL_YT, message: 'Para ti' });
  assert.equal(out.id, 'nueva');
  const insert = client.log.find((q) => q.table === 'dedications' && q.op === 'insert');
  assert.deepEqual(insert.payload, { space_id: B, author_id: ME, music_url: PL_YT, message: 'Para ti' });
  assert.deepEqual(globalThis.fake.pushes, []);
});

test('repo: no se dedica en un espacio que dejó de ser el activo, en pausa, ni sin pareja', async () => {
  let client = world();
  let repo = await SupabaseRepo.create();
  await assert.rejects(repo.createDedication({ spaceId: A, musicUrl: PL_YT, message: null }), (e) => e.userMessage === STALE_SPACE);
  assert.deepEqual(writes(client), []);

  client = world({ pauses: [{ space_id: B, user_id: 'bea' }] });
  repo = await SupabaseRepo.create();
  await assert.rejects(repo.createDedication({ spaceId: B, musicUrl: PL_YT, message: null }), (e) => e.userMessage === PAUSED_SPACE);
  await assert.rejects(repo.deleteDedication('d1'), (e) => e.userMessage === PAUSED_SPACE);
  assert.deepEqual(writes(client), []);

  client = world();
  client.tables.space_members = client.tables.space_members.filter((m) => !(m.space_id === B && m.user_id === 'bea'));
  repo = await SupabaseRepo.create();
  await assert.rejects(repo.createDedication({ spaceId: B, musicUrl: PL_YT, message: null }), (e) => e.userMessage === 'Todavía no hay nadie más en tu rinconcito.');
  assert.deepEqual(writes(client), []);
});

test('repo: quitar una dedicatoria solo alcanza las propias del espacio activo', async () => {
  const client = world();
  client.tables.dedications = [
    { id: 'mia', space_id: B, author_id: ME },
    { id: 'de-bea', space_id: B, author_id: 'bea' },
    { id: 'de-otro-espacio', space_id: A, author_id: ME },
  ];
  const repo = await SupabaseRepo.create();
  for (const id of ['de-bea', 'de-otro-espacio', 'no-existe']) {
    await assert.rejects(repo.deleteDedication(id), (e) => e.userMessage === 'Esa canción no es tuya o ya no existe.', id);
  }
  assert.equal(client.tables.dedications.length, 3);
  await repo.deleteDedication('mia');
  assert.deepEqual(client.tables.dedications.map((d) => d.id), ['de-bea', 'de-otro-espacio']);
});

function actionRepo() {
  const calls = [];
  globalThis.fake = { client: null, cookie: B, pushes: [], sent: [], revalidated: [], requestHeaders: {}, repo: {
    createDedication: async (input) => { calls.push(['create', input]); return { id: 'nueva' }; },
    deleteDedication: async (id) => { calls.push(['delete', id]); },
  } };
  return calls;
}

test('acción: dedicar valida antes de tocar el repositorio y guarda la canción canónica', async () => {
  const calls = actionRepo();
  const bad = await dedicateSongAction({ spaceId: SPACE_UUID, musicUrl: PL_TT, message: '' });
  assert.deepEqual(bad, { ok: false, error: 'Solo se pueden dedicar canciones de YouTube o Spotify.' });
  assert.equal((await dedicateSongAction({ spaceId: 'x', musicUrl: PL_YT, message: '' })).ok, false);
  assert.equal((await dedicateSongAction(null)).ok, false);
  assert.deepEqual(calls, []);
  const ok = await dedicateSongAction({ spaceId: SPACE_UUID, musicUrl: `Escúchala ${PL_SP}?si=1`, message: '  Para ti  ' });
  assert.deepEqual(ok, { ok: true, id: 'nueva' });
  assert.deepEqual(calls, [['create', { spaceId: SPACE_UUID, musicUrl: PL_SP, message: 'Para ti' }]]);
  assert.equal(globalThis.fake.revalidated.length, 1);
});

test('acción: un fallo del repositorio llega como mensaje y no como excepción', async () => {
  actionRepo();
  const { RepoError } = await import('../../lib/data/repo.ts');
  globalThis.fake.repo.createDedication = async () => { throw new RepoError('x', 'Todavía no hay nadie más en tu rinconcito.'); };
  assert.deepEqual(await dedicateSongAction({ spaceId: SPACE_UUID, musicUrl: PL_YT, message: '' }), { ok: false, error: 'Todavía no hay nadie más en tu rinconcito.' });
  globalThis.fake.repo.createDedication = async () => { throw new Error('boom'); };
  const unknown = await dedicateSongAction({ spaceId: SPACE_UUID, musicUrl: PL_YT, message: '' });
  assert.deepEqual(unknown, { ok: false, error: 'No pudimos guardar la canción. Inténtalo nuevamente.' });
});

test('acción: dedicar tiene un tope por hora y por origen', async () => {
  actionRepo();
  globalThis.fake.requestHeaders = { 'x-forwarded-for': '203.0.113.77, 10.0.0.1' };
  const input = { spaceId: SPACE_UUID, musicUrl: PL_YT, message: '' };
  for (let i = 0; i < 30; i++) assert.equal((await dedicateSongAction(input)).ok, true, `intento ${i + 1}`);
  assert.deepEqual(await dedicateSongAction(input), { ok: false, error: 'Demasiadas canciones seguidas. Intenta en un rato.' });
  globalThis.fake.requestHeaders = { 'x-forwarded-for': '203.0.113.78' };
  assert.equal((await dedicateSongAction(input)).ok, true, 'otro origen no comparte el tope');
});

test('acción: quitar una dedicatoria exige un id válido', async () => {
  const calls = actionRepo();
  assert.equal((await deleteDedicationAction('no-es-uuid')).ok, false);
  assert.deepEqual(calls, []);
  assert.deepEqual(await deleteDedicationAction(SPACE_UUID), { ok: true });
  assert.deepEqual(calls, [['delete', SPACE_UUID]]);
});

// ------------------------------------------------------ Avisos emergentes

const noticeRow = (extra = {}) => ({ id: 'aviso-1', user_id: ME, title: 'Aviso', body: 'Uno\nDos', link_path: '/playlist', link_label: 'Ver', seen_at: null, created_at: '2026-12-20T00:00:00Z', ...extra });

test('avisos: el botón solo existe con texto y con una ruta interna', () => {
  assert.deepEqual(announcementFromRow(noticeRow()), { id: 'aviso-1', title: 'Aviso', body: 'Uno\nDos', link: { path: '/playlist', label: 'Ver' }, confirm: null });
  for (const link_path of [null, '//evil.example', 'https://evil.example', 'javascript:alert(1)', 'playlist', '/a?b=1', '/Mayus']) {
    assert.equal(announcementFromRow(noticeRow({ link_path })).link, null, String(link_path));
  }
  assert.equal(announcementFromRow(noticeRow({ link_label: null })).link, null);
  for (const bad of [null, undefined, noticeRow({ title: '' }), noticeRow({ body: null }), noticeRow({ id: 3 })]) assert.equal(announcementFromRow(bad), null);
});

test('avisos: con pregunta hay dos pasos; sin ella todo sigue como antes', () => {
  assert.deepEqual(announcementFromRow(noticeRow({ confirm_question: '¿Leíste?', closing_title: 'Gracias', closing_body: 'Fin' })).confirm,
    { question: '¿Leíste?', closingTitle: 'Gracias', closingBody: 'Fin' });
  assert.deepEqual(announcementFromRow(noticeRow({ confirm_question: '¿Leíste?' })).confirm, { question: '¿Leíste?', closingTitle: null, closingBody: null });
  for (const confirm_question of [null, undefined, '']) {
    assert.equal(announcementFromRow(noticeRow({ confirm_question, closing_title: 'Gracias' })).confirm, null, String(confirm_question));
  }
});

test('repo: el aviso pendiente viaja con la sesión, sin otra vuelta, y solo el propio', async () => {
  const client = world();
  client.tables.announcements = [noticeRow({ id: 'ajeno', user_id: 'bea' }), noticeRow({ id: 'visto', seen_at: '2026-12-20T00:00:00Z' }), noticeRow()];
  const repo = await SupabaseRepo.create();
  await repo.getViewer();
  assert.equal((await repo.getAnnouncement()).id, 'aviso-1');
  const queries = client.log.filter((q) => q.table === 'announcements');
  assert.equal(queries.length, 1, 'una sola consulta por petición');
  assert.deepEqual(queries[0].filters, [['eq', 'user_id', ME], ['is', 'seen_at', null]]);
});

test('repo: sin la tabla (o si la consulta falla o revienta) la app sigue igual y no hay aviso', async () => {
  const failures = [
    (res) => res({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.announcements'" } }),
    (_res, rej) => rej(new TypeError('fetch failed')),
  ];
  for (const then of failures) {
    const client = world();
    const from = client.from;
    const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? (res, rej) => new Promise((ok, ko) => then(ok, ko)).then(res, rej) : () => chain) });
    client.from = (table) => (table === 'announcements' ? chain : from(table));
    const repo = await SupabaseRepo.create();
    assert.equal((await repo.getViewer()).spaceId, B);
    assert.equal(await repo.getAnnouncement(), null);
  }
});

test('repo: marcar como visto toca solo lo propio y lo pendiente, y solo seen_at', async () => {
  const client = world();
  client.tables.announcements = [noticeRow(), noticeRow({ id: 'ajeno', user_id: 'bea' })];
  const repo = await SupabaseRepo.create();
  await repo.markAnnouncementSeen('ajeno');
  assert.equal(client.tables.announcements[1].seen_at, null);
  await repo.markAnnouncementSeen('aviso-1');
  assert.ok(client.tables.announcements[0].seen_at);
  const update = client.log.filter((q) => q.table === 'announcements' && q.op === 'update').at(-1);
  assert.deepEqual(Object.keys(update.payload), ['seen_at']);
  assert.equal(await repo.getAnnouncement(), null, 'ya no está pendiente');
});

test('acción: marcar un aviso exige un id válido, no revalida y un fallo no es una excepción', async () => {
  const calls = [];
  globalThis.fake = { client: null, cookie: B, pushes: [], sent: [], revalidated: [], requestHeaders: {}, repo: { markAnnouncementSeen: async (id) => { calls.push(id); } } };
  assert.deepEqual(await markAnnouncementSeenAction('no-es-uuid'), { ok: false });
  assert.deepEqual(calls, []);
  assert.deepEqual(await markAnnouncementSeenAction(SPACE_UUID), { ok: true });
  assert.deepEqual(calls, [SPACE_UUID]);
  assert.deepEqual(globalThis.fake.revalidated, []);
  globalThis.fake.repo.markAnnouncementSeen = async () => { throw new Error('sin red'); };
  assert.deepEqual(await markAnnouncementSeenAction(SPACE_UUID), { ok: false });
});

// ------------------------------------------- Compromisos y Nosotros

const sql = (name) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');
const UUID = '5b1c2f0e-1111-4111-8111-111111111111';

test('compromisos: qué espera algo de mí', () => {
  const c = (proposedBy, changeRequest = null, signedAt = null) => ({ proposedBy, changeRequest, signedAt });
  const list = [c('ana'), c('ana', 'mejor a las 9'), c('yo'), c('yo', 'mejor a las 9'), c('ana', null, '2026-12-01T00:00:00Z'), c(null, null, '2026-12-01T00:00:00Z')];
  assert.deepEqual(pendingFor(list, 'yo'), { toSign: 1, toReview: 1 });
});

test('compromisos: las medidas y las claves de la ficha son las mismas de la base', () => {
  const commitments = sql('20261224000000_compromisos.sql');
  for (const [column, max] of [['title', COMMITMENT_TITLE_MAX], ['detail', COMMITMENT_DETAIL_MAX], ['change_request', COMMITMENT_CHANGE_MAX]]) {
    assert.match(commitments, new RegExp(`char_length\\(${column}\\) between 1 and ${max}\\b`), column);
  }
  const cards = sql('20261224000001_nosotros.sql');
  // Las claves son las de la última definición de is_valid_card_fields.
  const latest = sql('20261224000003_nosotros_campos.sql');
  const keyLists = (text) => [...text.matchAll(/e\.key = any \(array\[([\s\S]*?)\]\)/g)].map((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((k) => k[1]).sort());
  const [short, long] = keyLists(latest);
  keyLists(cards).forEach((before, i) => assert.deepEqual(before.filter((key) => ![short, long][i].includes(key)), [], 'no se pierde ninguna clave'));
  const fields = CARD_GROUPS.flatMap((g) => g.fields);
  assert.deepEqual(short, fields.filter((f) => !f.long && !f.date).map((f) => f.key).sort());
  assert.deepEqual(long, fields.filter((f) => f.long).map((f) => f.key).sort());
  assert.equal(new Set(fields.map((f) => f.key)).size, fields.length);
  for (const piece of [`> ${CARD_SHORT_MAX} or`, `> ${CARD_LONG_MAX} or`, `jsonb_array_length(p_extras) > ${CARD_EXTRAS_MAX} `, `(e ->> 'label') > ${CARD_EXTRA_LABEL_MAX} `, `(e ->> 'value') > ${CARD_EXTRA_VALUE_MAX} `]) {
    assert.ok(cards.includes(piece), piece);
  }
  for (const piece of [`> ${CARD_SHORT_MAX} or`, `> ${CARD_LONG_MAX} or`]) assert.ok(latest.includes(piece), piece);
});

test('compromisos: validación del texto, contando puntos de código', () => {
  assert.deepEqual(commitmentSchema.parse({ spaceId: UUID, title: '  Hablar\ncon calma ', detail: '  ' }), { spaceId: UUID, title: 'Hablar con calma', detail: null });
  assert.equal(commitmentSchema.parse({ spaceId: UUID, title: '💛'.repeat(80) }).title, '💛'.repeat(80));
  for (const bad of [{ title: '   ' }, { title: 'x'.repeat(81) }, { title: 'ok', detail: 'x'.repeat(1001) }]) {
    assert.equal(commitmentSchema.safeParse({ spaceId: UUID, ...bad }).success, false, JSON.stringify(bad).slice(0, 40));
  }
  assert.equal(commitmentChangeSchema.safeParse({ id: UUID, revision: 1, message: ' ' }).success, false);
  assert.equal(commitmentChangeSchema.safeParse({ id: UUID, revision: 1, message: 'x'.repeat(281) }).success, false);
  for (const revision of [0, -1, 1.5, '1', undefined]) assert.equal(commitmentSignSchema.safeParse({ id: UUID, revision }).success, false, String(revision));
});

test('nosotros: los apartados nuevos van en orden y aceptan textos largos', () => {
  assert.deepEqual(CARD_GROUPS.map((g) => g.title), [
    'Sobre mí', 'Antojos', 'Gustos', 'Para regalos', 'Mi corazón', 'Miedos y límites', 'Cuando discutimos',
    'Para cuidarnos', 'Mi historia', 'Día a día', 'Sueños', 'De ti',
  ]);
  const added = CARD_GROUPS.filter((g) => ['miedos', 'discutimos', 'historia', 'dia-a-dia', 'de-ti'].includes(g.id)).flatMap((g) => g.fields);
  assert.equal(added.length, 14);
  assert.ok(added.every((f) => f.long && !f.date));
  const parse = (value) => profileCardSchema.safeParse({ spaceId: UUID, fields: Object.fromEntries(added.map((f) => [f.key, value])) });
  assert.equal(parse('💛'.repeat(CARD_LONG_MAX)).success, true);
  assert.equal(parse('x'.repeat(CARD_LONG_MAX + 1)).error.issues.length, added.length);
});

test('nosotros: solo claves conocidas, con medida; la fecha y lo inventado se revisan', () => {
  const parse = (input) => profileCardSchema.safeParse({ spaceId: UUID, ...input });
  assert.deepEqual(parse({ fields: { food: '  Arroz\ncon coco ', goal: 'Una\nDos', color: '  ', birthday: '1995-03-14' } }).data,
    { spaceId: UUID, fields: { food: 'Arroz con coco', goal: 'Una\nDos', color: '', birthday: '1995-03-14' }, extras: null, extrasBase: null });
  assert.deepEqual(parse({ extras: [], extrasBase: [{ label: ' Mi equipo ', value: 'El Once' }] }).data.extrasBase, [{ label: 'Mi equipo', value: 'El Once' }]);
  assert.equal(parse({ fields: { food: '💛'.repeat(80), goal: 'x'.repeat(300) } }).success, true);
  for (const fields of [{ password: 'x' }, { food: 'x'.repeat(81) }, { goal: 'x'.repeat(301) }, { birthday: '2999-01-01' }, { birthday: '1899-12-31' }, { birthday: '14/03/1995' }, { birthday: '1995-02-30' }, { food: 5 }]) {
    assert.equal(parse({ fields }).success, false, JSON.stringify(fields).slice(0, 40));
  }
  assert.deepEqual(parse({ extras: [{ label: ' Mi equipo ', value: ' El Once ' }, { label: ' ', value: '' }] }).data.extras, [{ label: 'Mi equipo', value: 'El Once' }]);
  assert.deepEqual(parse({ extras: [] }).data.extras, []);
  for (const extras of [[{ label: 'a', value: '' }], [{ label: '', value: 'b' }], [{ label: 'x'.repeat(41), value: 'v' }], [{ label: 'n', value: 'x'.repeat(201) }], Array.from({ length: 11 }, (_, i) => ({ label: `n${i}`, value: 'v' }))]) {
    assert.equal(parse({ extras }).success, false, JSON.stringify(extras).slice(0, 40));
  }
});

const commitmentRow = (id, space, extra = {}) => ({ id, space_id: space, proposed_by: ME, signed_by: null, title: 'T', detail: null, change_request: null, revision: 1, request_revision: 0, signed_at: null, proposer_name: null, signer_name: null, created_at: '2026-12-20T00:00:00Z', ...extra });

test('repo: los compromisos se escriben solo con las funciones de la base y dentro del espacio activo', async () => {
  const client = world();
  client.tables.commitments = [commitmentRow('aqui', B), commitmentRow('alla', A)];
  const repo = await SupabaseRepo.create();
  await repo.proposeCommitment({ spaceId: B, title: 'T', detail: null });
  await repo.editCommitment({ id: 'aqui', revision: 2, requestRevision: 1, title: 'U', detail: 'd' });
  await repo.requestCommitmentChange('aqui', 2, 'otra hora');
  await repo.signCommitment('aqui', 2);
  await repo.withdrawCommitment('aqui');
  assert.deepEqual(client.log.filter((q) => q.op === 'rpc').map((q) => [q.table, q.payload]), [
    ['rpc:propose_commitment', { p_space: B, p_title: 'T', p_detail: null }],
    ['rpc:edit_commitment', { p_id: 'aqui', p_revision: 2, p_request_revision: 1, p_title: 'U', p_detail: 'd' }],
    ['rpc:request_commitment_change', { p_id: 'aqui', p_revision: 2, p_message: 'otra hora' }],
    ['rpc:sign_commitment', { p_id: 'aqui', p_revision: 2 }],
    ['rpc:withdraw_commitment', { p_id: 'aqui' }],
  ]);
  assert.deepEqual(writes(client), [], 'nunca se escribe la tabla directo');

  const before = client.log.length;
  for (const op of [
    () => repo.editCommitment({ id: 'alla', revision: 1, requestRevision: 0, title: 'U', detail: null }),
    () => repo.signCommitment('alla', 1),
    () => repo.requestCommitmentChange('alla', 1, 'x'),
    () => repo.withdrawCommitment('alla'),
  ]) await assert.rejects(op(), (e) => e.userMessage === 'Ese compromiso ya no existe.');
  await assert.rejects(repo.proposeCommitment({ spaceId: A, title: 'T', detail: null }), (e) => e.userMessage === STALE_SPACE);
  await assert.rejects(repo.saveProfileCard({ spaceId: A, fields: {}, extras: null, extrasBase: null }), (e) => e.userMessage === STALE_SPACE);
  assert.deepEqual(client.log.slice(before).filter((q) => q.op === 'rpc'), []);
});

test('repo: en pausa no se llama ninguna función de compromisos ni de la ficha', async () => {
  const client = world({ pauses: [{ space_id: B, user_id: 'bea' }] });
  client.tables.commitments = [commitmentRow('aqui', B)];
  const repo = await SupabaseRepo.create();
  for (const op of [
    () => repo.proposeCommitment({ spaceId: B, title: 'T', detail: null }),
    () => repo.signCommitment('aqui', 1),
    () => repo.withdrawCommitment('aqui'),
    () => repo.saveProfileCard({ spaceId: B, fields: { food: 'x' }, extras: null, extrasBase: null }),
  ]) await assert.rejects(op(), (e) => e.userMessage === PAUSED_SPACE);
  assert.deepEqual(client.log.filter((q) => q.op === 'rpc'), []);
});

test('repo: compromisos y fichas se leen del espacio activo; la ficha se guarda con su función', async () => {
  const client = world();
  client.tables.commitments = [commitmentRow('aqui', B, { proposed_by: 'bea' }), commitmentRow('alla', A, { proposed_by: 'ana' }), commitmentRow('sellado', B, { signed_at: 'x', signed_by: ME })];
  client.tables.profile_cards = [{ space_id: B, user_id: 'bea', birthday: null, fields: { food: 'Sopa' }, extras: [] }, { space_id: A, user_id: 'ana', birthday: null, fields: {}, extras: [] }];
  const repo = await SupabaseRepo.create();
  assert.deepEqual((await repo.listCommitments()).map((c) => c.id), ['aqui', 'sellado']);
  assert.deepEqual(await repo.pendingCommitments(), { toSign: 1, toReview: 0 });
  assert.deepEqual(await repo.listProfileCards(), [{ userId: 'bea', birthday: null, fields: { food: 'Sopa' }, extras: [] }]);
  await repo.saveProfileCard({ spaceId: B, fields: { food: 'x' }, extras: null, extrasBase: null });
  assert.deepEqual(client.log.at(-1).payload, { p_space: B, p_fields: { food: 'x' }, p_extras: null, p_extras_base: null });
});

test('repo: el aviso de Inicio no tumba la pantalla si la tabla falla', async () => {
  const client = world();
  const from = client.from;
  const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? (res) => res({ data: null, error: { code: 'PGRST205' } }) : () => chain) });
  client.from = (table) => (table === 'commitments' ? chain : from(table));
  assert.equal(await (await SupabaseRepo.create()).pendingCommitments(), null);
});

// ---- La vista previa aplica las mismas reglas que la base.

const previewAs = async (who) => {
  globalThis.fake = { client: null, cookie: undefined, jar: { noticas_preview_user: who }, pushes: [], sent: [] };
  return PreviewRepo.create();
};
const said = (text) => (e) => text.test(e.userMessage);

test('vista previa: un compromiso se propone, se cambia, se firma la versión leída y queda sellado', async () => {
  resetPreview('empty');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const { id } = await ivan.proposeCommitment({ spaceId, title: 'Hablar', detail: null });
  await assert.rejects(ivan.signCommitment(id, 1), said(/son de la otra persona/));

  const laura = await previewAs('laura');
  const edit = (repo, title, revision = 1, requestRevision = 0) => repo.editCommitment({ id, revision, requestRevision, title, detail: null });
  await assert.rejects(edit(laura, 'Mío'), said(/Solo quien lo propuso/));
  await assert.rejects(laura.withdrawCommitment(id), said(/Solo quien lo propuso/));
  await laura.requestCommitmentChange(id, 1, 'Antes de dormir');
  assert.deepEqual(await laura.pendingCommitments(), { toSign: 0, toReview: 0 });

  await previewAs('ivan');
  assert.deepEqual(await ivan.pendingCommitments(), { toSign: 0, toReview: 1 });
  await assert.rejects(edit(ivan, 'Sin haber leído el pedido'), said(/Te pidieron un cambio/));
  assert.equal((await ivan.listCommitments())[0].changeRequest, 'Antes de dormir');
  await edit(ivan, 'Hablar antes de dormir', 1, 1);
  await assert.rejects(edit(ivan, 'Sobre un texto viejo', 1, 1), said(/El texto cambió/));

  await previewAs('laura');
  assert.equal((await laura.listCommitments())[0].changeRequest, null);
  await assert.rejects(laura.signCommitment(id, 1), said(/El texto cambió/));
  await laura.signCommitment(id, 2);
  await laura.signCommitment(id, 2);
  const [sealed] = await laura.listCommitments();
  assert.deepEqual([sealed.proposerName, sealed.signerName], ['Iván', 'Laura']);
  assert.ok(sealed.signedAt);

  for (const who of ['ivan', 'laura']) {
    const repo = await previewAs(who);
    for (const op of [
      () => repo.editCommitment({ id, revision: 2, requestRevision: 1, title: 'x', detail: null }),
      () => repo.withdrawCommitment(id),
      () => repo.requestCommitmentChange(id, 2, 'x'),
    ]) await assert.rejects(op(), said(/ya está firmado/));
  }
  const exported = await (await previewAs('ivan')).exportData();
  assert.equal(exported.commitments.length, 1);
});

test('vista previa: compromisos y fichas respetan la pausa, la pareja y el espacio', async () => {
  resetPreview('demo');
  const laura = await previewAs('laura');
  const spaceId = (await laura.getViewer()).spaceId;
  const pending = (await laura.listCommitments()).find((c) => !c.signedAt);

  const sam = await previewAs('extrano');
  await assert.rejects(sam.listCommitments());
  await sam.createSpace();
  assert.deepEqual(await sam.listCommitments(), []);
  assert.deepEqual(await sam.listProfileCards(), []);
  await assert.rejects(sam.signCommitment(pending.id, 1), said(/ya no existe/));
  const own = (await sam.getViewer()).spaceId;
  await assert.rejects(sam.proposeCommitment({ spaceId: own, title: 'x', detail: null }), said(/la otra persona/));
  await sam.saveProfileCard({ spaceId: own, fields: { food: 'Pan' }, extras: null, extrasBase: null });
  assert.equal((await sam.listProfileCards()).length, 1);

  await previewAs('laura');
  await laura.pauseSpace(spaceId);
  for (const op of [
    () => laura.proposeCommitment({ spaceId, title: 'x', detail: null }),
    () => laura.withdrawCommitment(pending.id),
    () => laura.saveProfileCard({ spaceId, fields: { food: 'x' }, extras: null, extrasBase: null }),
  ]) await assert.rejects(op(), (e) => e.userMessage === PAUSED_SPACE);
  assert.ok((await laura.listCommitments()).length);
});

test('vista previa: cada quien escribe solo su ficha; guardar una parte no pisa el resto', async () => {
  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const other = async () => (await ivan.listProfileCards()).find((c) => c.userId === PREVIEW_USERS.laura.id);
  const before = await other();
  await ivan.saveProfileCard({ spaceId, fields: { food: '', fruit: 'Lulo', birthday: '1994-07-02' }, extras: null, extrasBase: null });
  const mine = (await ivan.listProfileCards()).find((c) => c.userId === PREVIEW_USERS.ivan.id);
  assert.deepEqual(mine.fields, { color: 'Azul', fruit: 'Lulo' });
  assert.equal(mine.birthday, '1994-07-02');
  assert.deepEqual(await other(), before);
  assert.deepEqual((await ivan.exportData()).profile_cards.map((c) => c.userId), [PREVIEW_USERS.ivan.id]);
});

test('nosotros: lo inventado se junta con lo que se cambió desde otro lado', async () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((label) => ({ label, value: label }));
  const b2 = { label: 'b', value: 'nuevo' };
  // Se agregó `c` en otro teléfono mientras este formulario tenía [a, b].
  assert.deepEqual(mergeExtras([a, b, c], [a, b], [a, b, d]), [a, b, d, c]);
  // Quitar aquí quita; lo quitado en otro lado y sin tocar aquí no vuelve.
  assert.deepEqual(mergeExtras([a, b, c], [a, b], [b]), [b, c]);
  assert.deepEqual(mergeExtras([a], [a, b], [a, b]), [a]);
  // Lo cambiado en otro lado se respeta; lo cambiado aquí, también.
  assert.deepEqual(mergeExtras([a, b2], [a, b], [a, b]), [a, b2]);
  assert.deepEqual(mergeExtras([a, b], [a, b], [a, b2]), [a, b2]);
  // Sin saber qué se había visto, no se quita nada.
  assert.deepEqual(mergeExtras([a], [], [d]), [d, a]);

  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const save = (extras, extrasBase) => ivan.saveProfileCard({ spaceId, fields: {}, extras, extrasBase });
  const mine = async () => (await ivan.listProfileCards()).find((card) => card.userId === PREVIEW_USERS.ivan.id).extras;
  await save([a], []);
  await save([b], []);
  assert.deepEqual(await mine(), [b, a]);
  const eight = Array.from({ length: 8 }, (_, i) => ({ label: `n${i}`, value: 'v' }));
  await save([b, a, ...eight], [b, a]);
  await assert.rejects(save([b, a, c], [b, a]), said(/más de 10/));
  assert.equal((await mine()).length, 10);
});

// ---- Acciones

function usActions(overrides = {}) {
  const calls = [];
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { id: 'nueva' }; };
  const repo = Object.fromEntries(['proposeCommitment', 'editCommitment', 'withdrawCommitment', 'requestCommitmentChange', 'signCommitment', 'saveProfileCard'].map((n) => [n, record(n)]));
  globalThis.fake = { client: null, cookie: B, pushes: [], sent: [], revalidated: [], requestHeaders: { 'x-forwarded-for': '203.0.113.90' }, repo: { ...repo, ...overrides } };
  return calls;
}

test('acción: compromisos y ficha validan antes de tocar el repositorio', async () => {
  const calls = usActions();
  assert.equal((await proposeCommitmentAction({ spaceId: UUID, title: '' })).ok, false);
  assert.equal((await editCommitmentAction({ id: 'x', title: 't' })).ok, false);
  assert.equal((await editCommitmentAction({ id: UUID, title: 't' })).ok, false, 'sin lo que se vio no se edita');
  assert.equal((await withdrawCommitmentAction('x')).ok, false);
  assert.equal((await requestCommitmentChangeAction({ id: UUID, revision: 1, message: '' })).ok, false);
  assert.equal((await signCommitmentAction({ id: UUID })).ok, false, 'sin versión no se firma');
  assert.equal((await saveProfileCardAction({ spaceId: UUID, fields: { clave: 'x' } })).ok, false);
  assert.equal((await saveProfileCardAction(null)).ok, false);
  assert.deepEqual(calls, []);

  assert.deepEqual(await signCommitmentAction({ id: UUID, revision: 3, signedAt: '2000-01-01', signedBy: 'otra' }), { ok: true });
  assert.deepEqual(calls, [['signCommitment', UUID, 3]], 'de la firma solo viajan el id y la versión leída');
  assert.deepEqual(await proposeCommitmentAction({ spaceId: UUID, title: ' Hola ' }), { ok: true, id: 'nueva' });
});

test('acción: si firmar falla por un texto cambiado, la pantalla se repinta con el nuevo', async () => {
  const { RepoError } = await import('../../lib/data/repo.ts');
  usActions({ signCommitment: async () => { throw new RepoError('stale', 'El texto cambió mientras lo leías.'); } });
  assert.deepEqual(await signCommitmentAction({ id: UUID, revision: 1 }), { ok: false, error: 'El texto cambió mientras lo leías.' });
  assert.equal(globalThis.fake.revalidated.length, 1);
});

// ------------------------------------------- Tienes pendiente y «Pensé en ti»

test('pendientes: una fila por tipo, con su enlace; sin nada (o sin poder cargarlo) no hay filas', () => {
  assert.deepEqual(pendingRows(null, null), []);
  assert.deepEqual(pendingRows({ count: 0, latestId: null }, { toSign: 0, toReview: 0 }), []);
  assert.deepEqual(pendingRows({ count: 1, latestId: 'n1' }, { toSign: 1, toReview: 1 }), [
    { kind: 'notes', text: '1 notica sin abrir', href: '/notica/n1' },
    { kind: 'sign', text: '1 compromiso espera tu firma', href: '/compromisos' },
    { kind: 'review', text: 'Te pidieron un cambio en 1 compromiso', href: '/compromisos' },
  ]);
  assert.deepEqual(pendingRows({ count: 3, latestId: 'n1' }, { toSign: 2, toReview: 2 }).map((r) => [r.text, r.href]), [
    ['3 noticas sin abrir', '/noticas?ver=recibidas'],
    ['2 compromisos esperan tu firma', '/compromisos'],
    ['Te pidieron cambios en 2 compromisos', '/compromisos'],
  ]);
  assert.deepEqual(pendingRows(null, { toSign: 1, toReview: 0 }).map((r) => r.kind), ['sign']);
});

test('pendientes: el número cuenta compromisos, solo cuando se puede responder', () => {
  assert.equal(commitmentCount(null), 0);
  assert.equal(commitmentCount({ toSign: 2, toReview: 1 }), 3);
  assert.equal(badgeLabel(1), '1 compromiso pendiente');
  assert.equal(badgeLabel(4), '4 compromisos pendientes');
  const partner = { id: 'b', displayName: 'Bea' };
  assert.equal(commitmentsActionable({ partner, space: { paused: false } }), true);
  assert.equal(commitmentsActionable({ partner, space: { paused: true } }), false);
  assert.equal(commitmentsActionable({ partner: null, space: { paused: false } }), false);
});

test('pendientes: entre el número del layout y el de una página manda el leído más tarde', () => {
  const layout = badgeReading(1, 100);
  assert.equal(freshest(layout, null).count, 1);
  assert.equal(freshest(layout, badgeReading(0, 200)).count, 0);
  assert.equal(freshest(layout, badgeReading(5, 50)).count, 1, 'una página vieja del caché no pisa al layout');
});

test('«Pensé en ti»: el día empieza a la medianoche de Bogotá', () => {
  // 04:59:59.999Z todavía es el día anterior en Bogotá; a las 05:00Z empieza el nuevo.
  assert.equal(startOfDayInBogota(new Date('2026-03-10T04:59:59.999Z')), '2026-03-09T05:00:00.000Z');
  assert.equal(startOfDayInBogota(new Date('2026-03-10T05:00:00.000Z')), '2026-03-10T05:00:00.000Z');
  assert.equal(startOfDayInBogota(new Date('2026-03-10T23:59:00.000Z')), '2026-03-10T05:00:00.000Z');
  assert.equal(startOfDayInBogota(new Date('2027-01-01T02:00:00.000Z')), '2026-12-31T05:00:00.000Z');
  assert.equal(formatTimes(1), '1 vez');
  assert.equal(formatTimes(2), '2 veces');
});

test('repo: sin abrir son las entregadas, propias y sin lectura; las programadas no cuentan', async () => {
  const client = world();
  const to = (id, delivered_at, extra = {}) => ({ id, space_id: B, recipient_id: ME, status: 'sent', delivered_at, ...extra });
  client.tables.notes = [
    to('nueva', '2020-03-01T00:00:00Z', { note_reads: [] }),
    to('leida', '2020-02-01T00:00:00Z', { note_reads: [{ user_id: ME }] }),
    to('vieja', '2020-01-01T00:00:00Z', { note_reads: [] }),
    to('programada', '2999-01-01T00:00:00Z', { note_reads: [] }),
    to('sobre-sin-fecha', '2020-01-01T00:00:00Z', { note_kind: 'abre_cuando', scheduled_at: null, note_reads: [] }),
    to('sobre-cumplido', '2019-01-01T00:00:00Z', { note_kind: 'abre_cuando', scheduled_at: '2019-01-01T00:00:00Z', note_reads: [] }),
    to('borrador', null, { status: 'draft' }),
    to('otro-espacio', '2020-01-01T00:00:00Z', { space_id: A }),
    to('enviada-por-mi', '2020-01-01T00:00:00Z', { recipient_id: 'bea' }),
  ];
  assert.deepEqual(await (await SupabaseRepo.create()).unreadNotes(), { count: 3, latestId: 'nueva' });
});

test('repo: «Pensé en ti» cuenta solo lo recibido de la pareja, sin bajar filas', async () => {
  const client = world();
  const nudge = (created_at, extra = {}) => ({ space_id: B, from_user: 'bea', to_user: ME, created_at, ...extra });
  client.tables.nudges = [
    nudge('2026-03-09T12:00:00.000Z'),
    nudge('2026-03-10T05:00:00.000Z'),
    nudge('2026-03-10T09:00:00.000Z'),
    nudge('2026-03-10T09:00:00.000Z', { from_user: ME, to_user: 'bea' }),
    nudge('2026-03-10T09:00:00.000Z', { space_id: A, from_user: 'ana' }),
  ];
  const calls = [];
  const from = client.from;
  client.from = (table) => {
    const builder = from(table);
    if (table !== 'nudges') return builder;
    return new Proxy(builder, { get: (t, prop) => (prop === 'select' ? (...args) => { calls.push(args); return t.select(...args); } : t[prop]) });
  };
  const repo = await SupabaseRepo.create();
  assert.equal(await repo.countNudges(), 3);
  assert.equal(await repo.countNudges('2026-03-10T05:00:00.000Z'), 2);
  assert.deepEqual(calls[0][1], { count: 'exact', head: true });
});

test('repo: si las cuentas fallan no hay número (ni cero ni error)', async () => {
  const failures = [
    (res) => res({ data: null, count: null, error: { code: '57014' } }),
    // Como un 404 sin cuerpo en una petición HEAD: ni error ni cuenta.
    (res) => res({ data: null, count: null, error: null }),
    (_res, rej) => rej(new TypeError('fetch failed')),
  ];
  for (const then of failures) {
    const client = world();
    const from = client.from;
    const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? (res, rej) => new Promise((ok, ko) => then(ok, ko)).then(res, rej) : () => chain) });
    client.from = (table) => (['nudges', 'commitments', 'notes'].includes(table) ? chain : from(table));
    const repo = await SupabaseRepo.create();
    assert.equal(await repo.countNudges(), null);
    assert.equal(await repo.unreadNotes(), null);
    const commitments = await repo.pendingCommitments();
    // Sin error ni filas, la lista vacía es una respuesta válida.
    assert.ok(commitments === null || commitmentCount(commitments) === 0);
  }
});

test('vista previa: mismas cuentas que Supabase (sin abrir, «Pensé en ti» y sin pareja)', async () => {
  resetPreview('demo', { nudges: { today: 2, before: 3 } });
  globalThis.fake = { jar: { noticas_preview_user: 'laura' }, cookie: undefined };
  const laura = await PreviewRepo.create();
  // Dos pendientes: ni la programada de Iván (llega en 9 horas) ni el sobre sin fecha.
  assert.equal((await laura.unreadNotes()).count, 2);
  assert.equal((await laura.listSealed()).length, 1);
  assert.equal(await laura.countNudges(), 5);
  assert.equal(await laura.countNudges(startOfDayInBogota()), 2);
  const { latestId } = await laura.unreadNotes();
  await laura.markRead(latestId);
  assert.equal((await laura.unreadNotes()).count, 1);

  globalThis.fake = { jar: { noticas_preview_user: 'ivan' }, cookie: undefined };
  assert.equal(await (await PreviewRepo.create()).countNudges(), 0, 'los que uno manda no cuentan');

  globalThis.fake = { jar: { noticas_preview_user: 'extrano' }, cookie: undefined };
  const sam = await PreviewRepo.create();
  await sam.createSpace();
  assert.equal(await sam.countNudges(), null);
  resetPreview('demo');
});

// ---------------------------------------------------- Playlist reactions, listens and news

const SONG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SPACE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('canciones: el comentario queda en una línea, cuenta puntos de código y vacío es quitarlo', () => {
  assert.equal(songCommentSchema.parse('  Me encantó \n\n mucho  '), 'Me encantó mucho');
  for (const empty of ['', '   ', '\n\t', null]) assert.equal(songCommentSchema.parse(empty), null);
  assert.equal(Array.from(songCommentSchema.parse('😀'.repeat(SONG_COMMENT_MAX))).length, 140);
  assert.equal(songCommentSchema.safeParse('😀'.repeat(141)).success, false);
  assert.equal(songTargetSchema.safeParse({ spaceId: SPACE_ID, source: 'note', id: SONG_ID }).success, true);
  for (const bad of [{ spaceId: SPACE_ID, source: 'memory', id: SONG_ID }, { spaceId: SPACE_ID, source: 'note', id: 'x' }, null]) {
    assert.equal(songTargetSchema.safeParse(bad).success, false);
  }
});

test('canciones: lo que llega de la base con otra forma se descarta, nunca se inventa', () => {
  const row = { source: 'dedication', song_id: 'd', user_id: 'u', reaction: 'beso', comment: null };
  assert.deepEqual(songResponsesFromJson({ feedback: [row, { ...row, reaction: 'otra' }, { ...row, source: 'x' }, null], heard: ['d', 7] }),
    { feedback: [{ source: 'dedication', songId: 'd', userId: 'u', reaction: 'beso', comment: null }], heard: ['d'] });
  for (const bad of [null, [], 'x', {}, { feedback: [] }]) assert.equal(songResponsesFromJson(bad), null);
  assert.deepEqual(playlistNewsFromJson({ new_songs: 1, new_replies: 0, checked_at: '2026-12-28T10:00:00.5+00:00' }),
    { newSongs: 1, newReplies: 0, checkedAt: '2026-12-28T10:00:00.5+00:00' });
  for (const bad of [null, [], { new_songs: '1', new_replies: 0, checked_at: 'x' }, { new_songs: 1, new_replies: -1, checked_at: 'x' }, { new_songs: 1, new_replies: 0 }]) {
    assert.equal(playlistNewsFromJson(bad), null);
  }
});

test('pendientes: las novedades de la playlist tienen sus filas, su número y su texto', () => {
  const news = { newSongs: 1, newReplies: 2, checkedAt: 'x' };
  assert.deepEqual(pendingRows(null, null, news), [
    { kind: 'songs', text: '1 canción nueva para ti', href: '/playlist' },
    { kind: 'replies', text: '2 respuestas nuevas a tus canciones', href: '/playlist' },
  ]);
  assert.deepEqual(pendingRows(null, null, { ...news, newSongs: 3, newReplies: 1 }).map((r) => r.text), ['3 canciones nuevas para ti', '1 respuesta nueva a tus canciones']);
  assert.deepEqual(pendingRows(null, null, { ...news, newSongs: 0, newReplies: 0 }), []);
  assert.equal(songCount(news), 3);
  assert.equal(songCount(null), 0);
  assert.equal(badgeLabel(1, 'songs'), '1 novedad en la playlist');
  assert.equal(badgeLabel(3, 'songs'), '3 novedades en la playlist');
});

/** world() with canned responses for the requested database functions. */
function songClient(rpc, options) {
  const client = world(options);
  const original = client.rpc;
  client.rpc = async (name, args) => {
    if (!(name in rpc)) return original(name, args);
    client.log.push({ table: `rpc:${name}`, op: 'rpc', payload: args, filters: [] });
    return rpc[name];
  };
  return client;
}
const rpcCalls = (client) => client.log.filter((q) => q.op === 'rpc').map((q) => [q.table, q.payload]);

test('repo: reacciones, comentarios, escuchas y visitas van por funciones de la base en el espacio activo', async () => {
  const client = songClient({
    song_responses: { data: { feedback: [], heard: ['d'] }, error: null },
    playlist_news: { data: { new_songs: 2, new_replies: 1, checked_at: '2026-12-28T10:00:00Z' }, error: null },
  });
  const repo = await SupabaseRepo.create();
  assert.deepEqual(await repo.songResponses([]), { feedback: [], heard: [] }, 'sin canciones no se consulta');
  assert.deepEqual(await repo.songResponses(['d']), { feedback: [], heard: ['d'] });
  assert.deepEqual(await repo.playlistNews(), { newSongs: 2, newReplies: 1, checkedAt: '2026-12-28T10:00:00Z' });
  const song = { spaceId: B, source: 'note', id: 'n' };
  await repo.setSongReaction(song, 'beso');
  await repo.setSongComment(song, null);
  await repo.markSongHeard(song);
  await repo.markPlaylistSeen(B, '2026-12-28T10:00:00Z');
  assert.deepEqual(rpcCalls(client).filter(([name]) => /song|playlist/.test(name)), [
    ['rpc:song_responses', { p_space: B, p_songs: ['d'] }],
    ['rpc:playlist_news', { p_space: B }],
    ['rpc:set_song_reaction', { p_space: B, p_source: 'note', p_song: 'n', p_reaction: 'beso' }],
    ['rpc:set_song_comment', { p_space: B, p_source: 'note', p_song: 'n', p_comment: null }],
    ['rpc:mark_song_heard', { p_space: B, p_source: 'note', p_song: 'n' }],
    ['rpc:mark_playlist_seen', { p_space: B, p_until: '2026-12-28T10:00:00Z' }],
  ]);
  assert.deepEqual(writes(client), [], 'nada escribe las tablas por su cuenta');
});

test('repo: si las lecturas nuevas fallan (p. ej. sin la migración) no se lanza nada', async () => {
  const missing = { data: null, error: { code: 'PGRST202', message: 'no existe' } };
  songClient({ song_responses: missing, playlist_news: missing, mark_song_heard: missing });
  const repo = await SupabaseRepo.create();
  assert.equal(await repo.songResponses(['d']), null);
  assert.equal(await repo.playlistNews(), null);
  await repo.markSongHeard({ spaceId: B, source: 'dedication', id: 'd' });
});

test('repo: en pausa o en otro espacio no se reacciona ni se anota la escucha', async () => {
  const client = world({ pauses: [{ space_id: B, user_id: 'bea' }] });
  const repo = await SupabaseRepo.create();
  const song = { spaceId: B, source: 'dedication', id: 'd' };
  await assert.rejects(repo.setSongReaction(song, 'beso'), (e) => e.userMessage === PAUSED_SPACE);
  await assert.rejects(repo.setSongComment(song, 'x'), (e) => e.userMessage === PAUSED_SPACE);
  await assert.rejects(repo.setSongReaction({ ...song, spaceId: A }, 'beso'), (e) => e.userMessage === STALE_SPACE);
  await repo.markSongHeard(song);
  await repo.markSongHeard({ ...song, spaceId: A });
  assert.deepEqual(rpcCalls(client).filter(([name]) => /song/.test(name)), []);
});

test('acción: las respuestas se validan antes de tocar el repositorio y escuchar no repinta', async () => {
  const calls = [];
  const log = (name) => async (...args) => { calls.push([name, ...args]); };
  globalThis.fake = { repo: { setSongReaction: log('reaction'), setSongComment: log('comment'), markSongHeard: log('heard'), markPlaylistSeen: log('seen') }, revalidated: [] };
  const song = { spaceId: SPACE_ID, source: 'dedication', id: SONG_ID };
  assert.equal((await setSongReactionAction(song, 'otra')).ok, false);
  assert.equal((await setSongReactionAction({ ...song, id: 'x' }, 'me_gusta')).ok, false);
  assert.match((await setSongCommentAction(song, 'x'.repeat(141))).error, /140 caracteres/);
  assert.equal((await markPlaylistSeenAction(SPACE_ID, 'ayer')).ok, false);
  await markSongHeardAction({ spaceId: 'x' });
  assert.deepEqual(calls, []);

  await markSongHeardAction(song);
  assert.deepEqual(globalThis.fake.revalidated, [], 'escuchar no repinta: el reproductor no se toca');
  assert.equal((await setSongReactionAction(song, null)).ok, true);
  assert.equal((await setSongCommentAction(song, '  Linda  ')).ok, true);
  assert.equal((await markPlaylistSeenAction(SPACE_ID, '2026-12-28T10:00:00.123456+00:00')).ok, true);
  assert.deepEqual(calls, [['heard', song], ['reaction', song, null], ['comment', song, 'Linda'], ['seen', SPACE_ID, '2026-12-28T10:00:00.123456+00:00']]);
  assert.equal(globalThis.fake.revalidated.length, 3);
});

test('acción: una notica y una canción aceptan las mismas seis reacciones y ninguna de las anteriores', async () => {
  const calls = [];
  const log = (name) => async (...args) => { calls.push([name, ...args]); };
  globalThis.fake = { repo: { setReaction: log('note'), setSongReaction: log('song') }, revalidated: [] };
  const song = { spaceId: SPACE_ID, source: 'note', id: SONG_ID };
  const old = ['corazon', 'abrazo', 'sonrisa', 'beso', 'ternura'];
  const current = ['me_encanta', 'me_gusta', 'me_divierte', 'me_entristece', 'me_enoja', 'me_diablito'];

  for (const bad of [...old, 'otra', '']) {
    assert.equal((await reactAction(SONG_ID, bad)).ok, false, `notica: ${bad}`);
    assert.equal((await setSongReactionAction(song, bad)).ok, false, `canción: ${bad}`);
  }
  assert.deepEqual(calls, []);

  for (const kind of [...current, null]) {
    assert.equal((await reactAction(SONG_ID, kind)).ok, true, `notica: ${kind}`);
    assert.equal((await setSongReactionAction(song, kind)).ok, true, `canción: ${kind}`);
  }
  assert.deepEqual(calls, [...current, null].flatMap((kind) => [['note', SONG_ID, kind], ['song', song, kind]]));
  // Reading keeps both the current keys and the earlier ones.
  for (const reaction of [...old, ...current]) {
    const row = { source: 'note', song_id: 'n', user_id: 'u', reaction, comment: null };
    assert.equal(songResponsesFromJson({ feedback: [row], heard: [] }).feedback[0]?.reaction, reaction);
  }
});

test('vista previa: un comentario no toca la reacción anterior de una canción y una nueva la reemplaza', async () => {
  resetPreview('demo', { retiredSongReaction: true });
  const laura = await previewAs('laura');
  const spaceId = (await laura.getViewer()).spaceId;
  const id = (await laura.listPlaylist()).entries.find((e) => e.source === 'dedication' && e.musicUrl.includes('youtube')).id;
  const song = { spaceId, source: 'dedication', id };
  const said = async (repo) => (await repo.songResponses([id])).feedback.map((f) => [f.reaction, f.comment]);
  assert.deepEqual(await said(laura), [['beso', 'La repetí tres veces.']]);

  const ivan = await previewAs('ivan');
  await tick();
  await ivan.setSongComment(song, 'La sigo repitiendo');
  assert.deepEqual(await said(ivan), [['beso', 'La sigo repitiendo']]);
  await ivan.setSongComment(song, null);
  assert.deepEqual(await said(ivan), [['beso', null]]);
  assert.deepEqual((await ivan.exportData()).song_feedback.map((f) => f.reaction), ['beso']);

  await previewAs('laura');
  await laura.markPlaylistSeen(spaceId, (await laura.playlistNews()).checkedAt);
  assert.equal((await laura.playlistNews()).newReplies, 0);

  await previewAs('ivan');
  await tick();
  await ivan.setSongReaction(song, 'me_diablito');
  await previewAs('laura');
  assert.deepEqual(await said(laura), [['me_diablito', null]]);
  assert.equal((await laura.playlistNews()).newReplies, 1);
  resetPreview('demo');
});

test('vista previa: una reacción guardada antes se sigue leyendo hasta que se cambia por una nueva', async () => {
  resetPreview('demo');
  const laura = await previewAs('laura');
  const id = (await laura.listReceived()).find((n) => n.reaction)?.id;
  assert.ok(id, 'la demo trae una notica con reacción anterior');
  assert.equal((await laura.getNote(id)).reaction, 'sonrisa');
  await laura.setReaction(id, 'me_diablito');
  assert.equal((await laura.getNote(id)).reaction, 'me_diablito');
  await laura.setReaction(id, null);
  assert.equal((await laura.getNote(id)).reaction, null);
  resetPreview('demo');
});

const tick = () => new Promise((r) => setTimeout(r, 5));

test('vista previa: lo de antes no es pendiente; una canción y una respuesta nuevas sí, hasta visitar', async () => {
  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const seen = async (repo) => { const n = await repo.playlistNews(); return [n.newSongs, n.newReplies]; };
  assert.deepEqual(await seen(ivan), [0, 0]);
  const laura = await previewAs('laura');
  assert.deepEqual(await seen(laura), [0, 0]);

  await tick();
  const { id } = await laura.createDedication({ spaceId, musicUrl: PL_YT, message: null });
  assert.deepEqual(await seen(laura), [0, 0], 'lo propio no es pendiente');
  await previewAs('ivan');
  assert.deepEqual(await seen(ivan), [1, 0]);
  await ivan.markPlaylistSeen(spaceId, (await ivan.playlistNews()).checkedAt);
  assert.deepEqual(await seen(ivan), [0, 0]);

  const song = { spaceId, source: 'dedication', id };
  await tick();
  await ivan.markSongHeard(song);
  await previewAs('laura');
  assert.deepEqual(await seen(laura), [0, 0], 'escuchar no es responder');
  assert.deepEqual((await laura.songResponses([id])).heard, [id]);
  await previewAs('ivan');
  assert.deepEqual((await ivan.songResponses([id])).heard, [], 'solo quien la puso ve que se escuchó');
  await ivan.setSongReaction(song, 'me_gusta');
  await ivan.setSongComment(song, 'Linda');
  await previewAs('laura');
  assert.deepEqual(await seen(laura), [0, 1], 'una canción con respuestas cuenta una vez');
  assert.deepEqual((await laura.songResponses([id])).feedback.map((f) => [f.reaction, f.comment]), [['me_gusta', 'Linda']]);
  await previewAs('ivan');
  await ivan.setSongReaction(song, null);
  await ivan.setSongComment(song, null);
  assert.deepEqual((await ivan.songResponses([id])).feedback, []);
});

test('vista previa: de una notica sin abrir no se lee, escribe ni cuenta nada', async () => {
  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const entry = (await ivan.listPlaylist()).entries.find((e) => e.source === 'note');
  const song = { spaceId, source: 'note', id: entry.id };
  await tick();
  await ivan.setSongComment(song, 'Escúchala');

  const laura = await previewAs('laura');
  await assert.rejects(laura.setSongReaction(song, 'me_gusta'), said(/ya no está en la playlist/));
  await laura.markSongHeard(song);
  assert.deepEqual(await laura.songResponses([entry.id]), { feedback: [], heard: [] });

  await laura.markRead(entry.id);
  assert.deepEqual((await laura.songResponses([entry.id])).feedback.map((f) => f.comment), ['Escúchala']);
  assert.equal((await laura.playlistNews()).newSongs, 0, 'la canción de una notica no cuenta como nueva');
  await laura.markSongHeard(song);
  await previewAs('ivan');
  assert.deepEqual((await ivan.songResponses([entry.id])).heard, [entry.id]);
  // Without shared read receipts, listening does not reveal that the note was opened.
  await previewAs('laura');
  await laura.setShareReads(false);
  await previewAs('ivan');
  assert.deepEqual((await ivan.songResponses([entry.id])).heard, []);

  // A changed link hides old feedback from both, but its author still downloads it.
  await previewAs('laura');
  await laura.setSongComment(song, 'Me gustó');
  await previewAs('ivan');
  await ivan.editNote({ spaceId, id: entry.id, content: 'Otra canción', musicUrl: PL_YT });
  assert.deepEqual((await ivan.songResponses([entry.id])).feedback, []);
  assert.deepEqual((await ivan.exportData()).song_feedback.map((f) => f.comment), ['Escúchala']);
  await previewAs('laura');
  assert.deepEqual((await laura.exportData()).song_feedback.map((f) => f.comment), ['Me gustó']);
});

// ---- A note can be just an image.

const PHOTO = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0]), mime: 'image/png', kind: 'drawing' };
const empty = (e) => e.userMessage === EMPTY_NOTE;

test('solo imagen: sin texto ni imagen no se envía, y no se escribe nada', async () => {
  const client = world();
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.saveNote({ ...draft, spaceId: B, content: '', send: true }, []), empty);
  await assert.rejects(repo.saveNote({ ...draft, spaceId: B, id: 'nota-b', content: '', send: true }, []), empty);
  assert.deepEqual(writes(client), []);
});

test('solo imagen: una nueva se guarda como borrador, sube la imagen y después se envía', async () => {
  const client = world();
  await (await SupabaseRepo.create()).saveNote({ ...draft, spaceId: B, content: '', send: true }, [PHOTO]);
  assert.deepEqual(writes(client).map((q) => [q.table, q.op, q.payload?.status]), [
    ['notes', 'insert', 'draft'], ['note_attachments', 'insert', undefined], ['notes', 'update', 'sent'],
  ]);
});

test('solo imagen: en una ya guardada, el texto se quita después de tener la imagen', async () => {
  const client = world();
  await (await SupabaseRepo.create()).saveNote({ ...draft, spaceId: B, id: 'nota-b', content: '', send: true }, [PHOTO]);
  const steps = writes(client);
  // The last one is the usual «send» after uploading.
  assert.deepEqual(steps.map((q) => [q.table, q.op]), [['notes', 'update'], ['note_attachments', 'insert'], ['notes', 'update'], ['notes', 'update']]);
  assert.equal('content' in steps[0].payload, false);
  assert.deepEqual([steps[2].payload, steps[3].payload], [{ content: '' }, { status: 'sent' }]);
});

test('solo imagen: con una imagen ya guardada se puede enviar sin texto', async () => {
  const client = world();
  client.tables.note_attachments = [{ id: 'd', note_id: 'nota-b', storage_path: 'notes/b/nota-b/d.png' }];
  await (await SupabaseRepo.create()).saveNote({ ...draft, spaceId: B, id: 'nota-b', content: '', send: true }, []);
  assert.deepEqual(writes(client).map((q) => [q.table, q.op, q.payload.content]), [['notes', 'update', '']]);
});

test('solo imagen: si la subida falla, no queda un borrador vacío', async () => {
  const client = world();
  client.storage.from = () => ({ upload: async () => ({ error: { message: 'sin red' } }) });
  const repo = await SupabaseRepo.create();
  await assert.rejects(repo.saveNote({ ...draft, spaceId: B, content: '', send: true }, [PHOTO]), (e) => /No pudimos subir/.test(e.userMessage));
  assert.deepEqual(writes(client).map((q) => q.op), ['insert', 'delete']);
  // With words, the draft stays, as before.
  client.log.length = 0;
  await assert.rejects(repo.saveNote({ ...draft, spaceId: B, send: true }, [PHOTO]));
  assert.deepEqual(writes(client).map((q) => q.op), ['insert']);
});

test('vista previa: una notica de solo imagen se envía, llega cerrada y abre con su imagen', async () => {
  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const input = { ...draft, spaceId, content: '', send: true };
  await assert.rejects(ivan.saveNote(input, []), empty);
  const { id } = await ivan.saveNote(input, [PHOTO]);

  const laura = await previewAs('laura');
  assert.equal((await laura.getNote(id)).hasAttachments, false, 'cerrada: ni se sabe que trae imagen');
  await laura.markRead(id);
  const opened = await laura.getNote(id);
  assert.deepEqual([opened.content, opened.hasAttachments, opened.attachments.length], ['', true, 1]);
  const { id: reply } = await laura.saveNote({ ...draft, spaceId, parentNoteId: id }, []);
  assert.deepEqual((await laura.getNote(reply)).parent, { id, excerpt: '', imageOnly: true, imageUrl: opened.attachments[0].url });
});

test('vista previa: el texto se puede quitar solo si queda una imagen', async () => {
  resetPreview('empty');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const input = { ...draft, spaceId, send: true };
  const plain = await ivan.saveNote(input, []);
  await assert.rejects(ivan.editNote({ spaceId, id: plain.id, content: '' }), empty);
  assert.equal((await ivan.getNote(plain.id)).content, 'Hola');

  const withImage = await ivan.saveNote(input, [PHOTO]);
  await ivan.editNote({ spaceId, id: withImage.id, content: '' });
  assert.equal((await ivan.getNote(withImage.id)).content, '');

  // A draft keeps its image: sending it later without words works.
  const saved = await ivan.saveNote({ ...input, content: '', send: false }, [PHOTO]);
  await ivan.saveNote({ ...input, id: saved.id, content: '' }, []);
  assert.equal((await ivan.getNote(saved.id)).status, 'sent');

  // A scheduled one cannot be emptied from the editor either.
  const later = new Date(Date.now() + 3600e3).toISOString();
  const scheduled = await ivan.saveNote({ ...input, scheduledAt: later }, []);
  await assert.rejects(ivan.saveNote({ ...input, id: scheduled.id, content: '', scheduledAt: later }, []), empty);
});

test('dibujo: lo guardado en el dispositivo se lee solo si tiene la forma esperada', () => {
  const stroke = { color: DRAW_INKS[0].color, width: DRAW_WIDTHS[0].width, points: [1, 2, 3, 4] };
  assert.deepEqual(parseStrokes(JSON.stringify([stroke])), [stroke]);
  for (const raw of [null, '', 'no es json', '{}', '[1,2]']) assert.deepEqual(parseStrokes(raw), []);
  for (const bad of [{ ...stroke, color: 'red' }, { ...stroke, width: 999 }, { ...stroke, points: [1] }, { ...stroke, points: [1, 'x'] }]) {
    assert.deepEqual(parseStrokes(JSON.stringify([bad, stroke])), [stroke]);
  }
});


// ---- Retrying a half-finished save, and taking an image off a draft.

const DRAWING = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1]), mime: 'image/png', kind: 'drawing' };
const SNAPSHOT = { ...PHOTO, kind: 'photo' };
const broken = () => {
  const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? (res) => res({ data: null, error: { message: 'sin red' } }) : () => chain) });
  return chain;
};

/** A `world()` that keeps what is inserted and uploaded, and can be told to fail. */
function remembering() {
  const client = world();
  const files = new Set();
  const fail = { upload: () => false, send: false };
  const from = client.from;
  let n = 0;
  client.from = (table) => {
    const builder = from(table);
    return new Proxy(builder, {
      get: (t, prop) => {
        if (prop === 'insert') return (row) => {
          const kept = { id: `${table}-${(n += 1)}`, ...row };
          (client.tables[table] ??= []).push(kept);
          return t.insert(kept);
        };
        if (prop === 'update') return (patch) => (fail.send && patch.status === 'sent' ? broken() : t.update(patch));
        return t[prop];
      },
    });
  };
  client.storage.from = () => ({
    upload: async (path) => {
      if (fail.upload(path)) return { error: { message: 'sin red' } };
      files.add(path);
      return { error: null };
    },
    remove: async (paths) => { paths.forEach((p) => files.delete(p)); return { error: null }; },
    createSignedUrls: async () => ({ data: [] }),
  });
  const notes = () => client.tables.notes.filter((row) => row.id.startsWith('notes-'));
  const attached = () => client.tables.note_attachments ?? [];
  const removals = () => writes(client).filter((q) => q.op === 'delete');
  return { client, files, fail, notes, attached, removals };
}

const imageNote = { ...draft, spaceId: B, content: '', send: true };
const partial = async (promise) => {
  let failure;
  await assert.rejects(promise, (e) => { failure = e; return e.name !== 'AssertionError'; });
  return failure;
};

test('reintento: si falla la segunda imagen, se sigue con el mismo borrador y no se repite ninguna', async () => {
  const w = remembering();
  const repo = await SupabaseRepo.create();
  w.fail.upload = (path) => path.endsWith('.png') && w.files.size === 1;
  const failed = await partial(repo.saveNote(imageNote, [SNAPSHOT, DRAWING]));
  assert.match(failed.userMessage, /No pudimos subir/);
  assert.deepEqual([failed.noteId, failed.imageIds], [w.notes()[0].id, [w.attached()[0].id]]);
  w.fail.upload = () => false;
  // As the composer: the same note, and only what is not stored yet.
  const done = await repo.saveNote({ ...imageNote, id: failed.noteId }, [DRAWING]);
  assert.equal(done.id, failed.noteId);
  assert.deepEqual([w.notes().length, w.notes()[0].status, w.attached().map((a) => a.attachment_type), w.files.size], [1, 'sent', ['photo', 'drawing'], 2]);
  assert.deepEqual(w.removals(), []);
});

test('reintento: si falla el envío final, se vuelve a enviar sin subir nada', async () => {
  const w = remembering();
  const repo = await SupabaseRepo.create();
  w.fail.send = true;
  const failed = await partial(repo.saveNote(imageNote, [SNAPSHOT, DRAWING]));
  assert.deepEqual([failed.imageIds.length, w.notes()[0].status], [2, 'draft']);
  w.fail.send = false;
  await repo.saveNote({ ...imageNote, id: failed.noteId }, []);
  assert.deepEqual([w.notes().length, w.notes()[0].status, w.attached().length, w.files.size], [1, 'sent', 2, 2]);
  assert.deepEqual(w.removals(), []);
});

test('guardar un borrador con imágenes guardadas las conserva', async () => {
  const w = remembering();
  const repo = await SupabaseRepo.create();
  const saved = await repo.saveNote({ ...imageNote, content: 'Borrador', send: false }, [SNAPSHOT]);
  await repo.saveNote({ ...imageNote, id: saved.id, content: 'Borrador', send: false }, []);
  await repo.saveNote({ ...imageNote, id: saved.id, content: 'Borrador', send: false }, [DRAWING]);
  await repo.saveNote({ ...imageNote, id: saved.id }, []);
  assert.deepEqual([w.attached().length, w.files.size], [2, 2]);
  assert.deepEqual(w.removals(), []);
});

test('una notica nueva nunca toca un borrador que ya existía', async () => {
  const w = remembering();
  const repo = await SupabaseRepo.create();
  const kept = await repo.saveNote({ ...imageNote, content: 'Carta larga', send: false }, [DRAWING]);
  const before = JSON.stringify([w.notes()[0], w.attached()]);
  w.client.log.length = 0;
  const other = await repo.saveNote({ ...imageNote, content: 'Buenos días' }, []);
  assert.notEqual(other.id, kept.id);
  assert.equal(JSON.stringify([w.notes()[0], w.attached()]), before);
  assert.deepEqual(writes(w.client).map((q) => [q.table, q.op]), [['notes', 'insert']]);
});

test('acción: un guardado a medias devuelve el borrador y lo que ya quedó', async () => {
  const form = new FormData();
  form.set('payload', JSON.stringify({ spaceId: SPACE_ID, content: 'Hola', paperColor: 'crema', paperStyle: 'carta', kind: 'notica', send: true }));
  const failing = (error) => { globalThis.fake = { repo: { saveNote: async () => { throw error; } }, revalidated: [] }; };
  failing(new PartialSaveError(new Error('sin red'), 'nota', ['imagen']));
  assert.deepEqual(await saveNoteAction(form), { ok: false, error: SAVE_FAILED, draft: { id: 'nota', imageIds: ['imagen'] } });
  failing(new Error('sin red'));
  assert.deepEqual(await saveNoteAction(form), { ok: false, error: SAVE_FAILED });
});

test('quitar imagen: solo de un borrador propio, y nunca en pausa', async () => {
  const seed = (options) => {
    const client = world(options);
    client.tables.notes.push(
      { id: 'borrador', space_id: B, author_id: ME, status: 'draft' },
      { id: 'programada', space_id: B, author_id: ME, status: 'sent' },
      { id: 'ajeno', space_id: B, author_id: 'bea', status: 'draft' },
    );
    client.tables.note_attachments = ['borrador', 'programada', 'ajeno'].map((note) => ({ id: `img-${note}`, note_id: note, storage_path: `notes/b/${note}/d.png` }));
    return client;
  };
  const client = seed();
  const repo = await SupabaseRepo.create();
  for (const note of ['programada', 'ajeno']) await assert.rejects(repo.removeDraftImage(note, `img-${note}`), (e) => /de tus borradores/.test(e.userMessage));
  await repo.removeDraftImage('borrador', 'img-ajeno');
  assert.deepEqual(writes(client), []);
  await repo.removeDraftImage('borrador', 'img-borrador');
  assert.deepEqual(client.removed, ['notes/b/borrador/d.png']);
  assert.deepEqual(client.tables.note_attachments.map((a) => a.id), ['img-programada', 'img-ajeno']);

  const paused = seed({ pauses: [{ space_id: B, user_id: ME }] });
  await assert.rejects((await SupabaseRepo.create()).removeDraftImage('borrador', 'img-borrador'), (e) => e.userMessage === PAUSED_SPACE);
  assert.deepEqual(writes(paused), []);
});

test('vista previa: un borrador conserva sus imágenes, otra notica no lo toca y se le pueden quitar', async () => {
  resetPreview('demo');
  const ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const input = { ...draft, spaceId, content: 'Carta larga', send: false };
  const first = await ivan.saveNote(input, [DRAWING]);
  await ivan.saveNote({ ...input, id: first.id }, []);
  const other = await ivan.saveNote({ ...input, content: 'Buenos días', send: true }, []);
  assert.notEqual(other.id, first.id);
  const kept = await ivan.getNote(first.id);
  assert.deepEqual([kept.content, kept.status, kept.attachments.map((a) => a.id)], ['Carta larga', 'draft', first.imageIds]);
  await ivan.removeDraftImage(first.id, first.imageIds[0]);
  assert.equal((await ivan.getNote(first.id)).attachments.length, 0);

  const sent = await ivan.saveNote({ ...input, send: true }, [DRAWING]);
  await assert.rejects(ivan.removeDraftImage(sent.id, sent.imageIds[0]), said(/de tus borradores/));
});

// ---- Previews of image-only notes, and draft saves on notes that already left.

const listed = (id, extra = {}) => ({ id, content: '', hasAttachments: true, authorId: ME, recipientId: 'bea', isRead: false, ...extra });
const pictures = (...noteIds) => noteIds.map((note, i) => ({ id: `img-${i}`, note_id: note, storage_path: `notes/b/${note}/${i}.png` }));

test('miniaturas: una consulta y una firma, solo para las de solo imagen que ya se pueden ver', async () => {
  const client = world();
  client.tables.note_attachments = pictures('mia', 'mia', 'abierta', 'cerrada', 'con-texto');
  const signed = [];
  client.storage.from = () => ({
    createSignedUrls: async (paths) => { signed.push(paths); return { data: paths.map((path) => ({ path, signedUrl: `https://firmada/${path}` })) }; },
  });
  const repo = await SupabaseRepo.create();
  client.log.length = 0;
  const out = await repo.withImagePreviews([
    listed('mia'),
    listed('abierta', { authorId: 'bea', recipientId: ME, isRead: true }),
    listed('cerrada', { authorId: 'bea', recipientId: ME }),
    listed('con-texto', { content: 'Hola' }),
  ]);
  assert.deepEqual(out.map((n) => n.previewUrl), ['https://firmada/notes/b/mia/0.png', 'https://firmada/notes/b/abierta/2.png', undefined, undefined]);
  assert.deepEqual(signed, [['notes/b/mia/0.png', 'notes/b/abierta/2.png']]);
  const reads = client.log.filter((q) => q.table === 'note_attachments');
  assert.deepEqual([reads.length, reads[0].filters[0][2]], [1, ['mia', 'abierta']]);

  client.log.length = 0;
  await repo.withImagePreviews([listed('cerrada', { authorId: 'bea', recipientId: ME }), listed('x', { content: 'Hola' })]);
  assert.deepEqual([client.log.filter((q) => q.table === 'note_attachments').length, signed.length], [0, 1]);
});

test('miniaturas: si la firma falla, la lista queda como estaba', async () => {
  const client = world();
  client.tables.note_attachments = pictures('mia');
  const repo = await SupabaseRepo.create();
  const notes = [listed('mia')];
  for (const createSignedUrls of [async () => ({ data: null, error: { message: 'sin red' } }), async () => { throw new Error('sin red'); }]) {
    client.storage.from = () => ({ createSignedUrls });
    assert.deepEqual(await repo.withImagePreviews(notes), notes);
  }
});

test('guardar borrador: no toca una notica enviada ni programada, que sí se siguen pudiendo editar', async () => {
  const w = remembering();
  w.client.tables.notes.push(
    mine({ id: 'programada', space_id: B, content: 'Para luego', delivered_at: '2999-01-01T00:00:00Z' }),
    mine({ id: 'pendiente', space_id: B, content: 'Sin enviar', status: 'draft', delivered_at: null }),
  );
  const repo = await SupabaseRepo.create();
  for (const id of ['nota-b', 'programada']) {
    w.client.log.length = 0;
    await assert.rejects(repo.saveNote({ ...draft, spaceId: B, id, content: 'Otra cosa', send: false }, [DRAWING]), (e) => e.userMessage === ALREADY_SENT);
    assert.deepEqual(writes(w.client), []);
  }
  assert.equal(w.files.size, 0);

  await repo.saveNote({ ...draft, spaceId: B, id: 'programada', content: 'Cambiada', send: true }, []);
  await repo.editNote({ spaceId: B, id: 'nota-b', content: 'Editada' });
  const text = (id) => w.client.tables.notes.find((n) => n.id === id).content;
  assert.deepEqual([text('programada'), text('nota-b')], ['Cambiada', 'Editada']);

  // A draft still saves, and only while it is a draft: the update says so itself.
  w.client.log.length = 0;
  await repo.saveNote({ ...draft, spaceId: B, id: 'pendiente', content: 'Más', send: false }, []);
  const [update] = writes(w.client);
  assert.ok(update.filters.some(([op, column, value]) => op === 'eq' && column === 'status' && value === 'draft'));
  assert.equal(text('pendiente'), 'Más');
});

test('vista previa: la miniatura llega al abrir, y guardar borrador no toca lo enviado', async () => {
  resetPreview('empty');
  let ivan = await previewAs('ivan');
  const spaceId = (await ivan.getViewer()).spaceId;
  const input = { ...draft, spaceId, content: '', send: true };
  const { id } = await ivan.saveNote(input, [PHOTO]);
  const [own] = await ivan.withImagePreviews(await ivan.listSent());
  assert.match(own.previewUrl, /^data:image\//);

  const laura = await previewAs('laura');
  const [closed] = await laura.withImagePreviews(await laura.listReceived());
  assert.deepEqual([closed.id, closed.previewUrl ?? null], [id, null]);
  await laura.markRead(id);
  const [open] = await laura.withImagePreviews(await laura.listReceived());
  assert.equal(open.previewUrl, own.previewUrl);

  ivan = await previewAs('ivan');
  const later = new Date(Date.now() + 3600e3).toISOString();
  const scheduled = await ivan.saveNote({ ...input, content: 'Para luego', scheduledAt: later }, []);
  for (const noteId of [id, scheduled.id]) {
    const before = JSON.stringify(await ivan.getNote(noteId));
    await assert.rejects(ivan.saveNote({ ...input, id: noteId, content: 'Otra', send: false }, [DRAWING]), (e) => e.userMessage === ALREADY_SENT);
    assert.equal(JSON.stringify(await ivan.getNote(noteId)), before);
  }
  await ivan.saveNote({ ...input, id: scheduled.id, content: 'Cambiada', scheduledAt: later }, []);
  assert.equal((await ivan.getNote(scheduled.id)).content, 'Cambiada');
});
