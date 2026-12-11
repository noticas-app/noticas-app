import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { isPreviewMode, isSupabaseConfigured } from "@/lib/env";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage() {
  const preview = isPreviewMode();
  const configured = isSupabaseConfigured();
  if (preview || configured) {
    const repo = await getRepo();
    if (await repo.getViewer()) redirect("/inicio");
  }
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <LoginForm preview={preview} configured={configured} />
    </main>
  );
}
