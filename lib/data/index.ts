import "server-only";
import { cache } from "react";
import { isPreviewMode } from "../env";
import type { Repo } from "./repo";

/** Un repositorio por petición. */
export const getRepo = cache(async (): Promise<Repo> => {
  if (isPreviewMode()) {
    const { PreviewRepo } = await import("./preview-repo");
    return PreviewRepo.create();
  }
  const { SupabaseRepo } = await import("./supabase-repo");
  return SupabaseRepo.create();
});

export { RepoError } from "./repo";
