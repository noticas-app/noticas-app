import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { isPreviewMode, isSupabaseConfigured } from "@/lib/env";
import { oauthErrorMessage } from "@/lib/oauth-errors";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const preview = isPreviewMode();
  const configured = isSupabaseConfigured();
  if (preview || configured) {
    const repo = await getRepo();
    if (await repo.getViewer()) redirect("/inicio");
  }
  const oauthError = oauthErrorMessage((await searchParams).error);
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <LoginForm preview={preview} configured={configured} oauthError={oauthError} />
    </main>
  );
}
