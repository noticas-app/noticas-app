import type { SupabaseClient } from "@supabase/supabase-js";

// Purga de lo que ya cumplió su plazo. Recibe el cliente de administración para
// poder probarse sin un proyecto real. La base vuelve a comprobar cada fecha
// bajo bloqueo (purge_due_space / purge_due_account): aquí solo se proponen
// candidatos, así que repetir la purga o cortarla a la mitad no rompe nada.

const BUCKET = "noticas";
const PAGE = 100;
const BATCH = 100;
const PREFIX = /^(notes|memories)\/[0-9a-f-]{36}(\/[0-9a-f-]{36})?$/;

async function listFiles(admin: SupabaseClient, folder: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from(BUCKET).list(folder, { limit: PAGE, offset });
    if (error) throw error;
    for (const entry of data ?? []) {
      const path = `${folder}/${entry.name}`;
      // Las carpetas llegan sin id.
      if (entry.id === null) files.push(...(await listFiles(admin, path)));
      else files.push(path);
    }
    if ((data?.length ?? 0) < PAGE) return files;
  }
}

/** Borra los archivos anotados. Una carpeta que falle queda para la próxima vez. */
export async function drainStoragePurges(admin: SupabaseClient) {
  let files = 0;
  let failed = 0;
  const { data, error } = await admin.from("storage_purges").select("prefix").order("created_at").limit(BATCH);
  if (error) return { files, failed: 1 };
  for (const { prefix } of (data ?? []) as { prefix: string }[]) {
    try {
      if (!PREFIX.test(prefix)) throw new Error("unexpected prefix");
      const paths = await listFiles(admin, prefix);
      for (let i = 0; i < paths.length; i += PAGE) {
        const removed = await admin.storage.from(BUCKET).remove(paths.slice(i, i + PAGE));
        if (removed.error) throw removed.error;
      }
      const done = await admin.from("storage_purges").delete().eq("prefix", prefix);
      if (done.error) throw done.error;
      files += paths.length;
    } catch {
      failed++;
    }
  }
  return { files, failed };
}

async function purgeDue(admin: SupabaseClient, table: string, column: string, rpc: string, argument: string) {
  let purged = 0;
  let failed = 0;
  const { data, error } = await admin.from(table).select(column)
    .lte("purge_after", new Date().toISOString()).order("purge_after").limit(BATCH);
  if (error) return { purged, failed: 1 };
  for (const row of (data ?? []) as unknown as Record<string, string>[]) {
    const result = await admin.rpc(rpc, { [argument]: row[column] });
    if (result.error) failed++;
    else if (result.data === true) purged++;
  }
  return { purged, failed };
}

export async function runPurge(admin: SupabaseClient) {
  const spaces = await purgeDue(admin, "space_deletions", "space_id", "purge_due_space", "p_space");
  const accounts = await purgeDue(admin, "account_deletions", "user_id", "purge_due_account", "p_user");
  // Después de las filas: así lo recién purgado se limpia en la misma pasada.
  const storage = await drainStoragePurges(admin);
  return {
    spaces: spaces.purged,
    accounts: accounts.purged,
    files: storage.files,
    failed: spaces.failed + accounts.failed + storage.failed,
  };
}
