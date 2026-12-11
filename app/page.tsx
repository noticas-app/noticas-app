import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { isPreviewMode, isSupabaseConfigured } from "@/lib/env";
import { Welcome } from "./Welcome";

export default async function WelcomePage() {
  if (isPreviewMode() || isSupabaseConfigured()) {
    const repo = await getRepo();
    if (await repo.isAuthenticated()) redirect((await repo.getViewer()) ? "/inicio" : "/empezar");
  }
  return <Welcome />;
}
