import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getRepo } from "@/lib/data";
import { emailLoginEnabled, isPreviewMode, isSupabaseConfigured } from "@/lib/env";
import { oauthErrorMessage } from "@/lib/oauth-errors";
import { readPendingInvite } from "@/lib/space-cookies";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const preview = isPreviewMode();
  const configured = isSupabaseConfigured();
  const invited = Boolean(await readPendingInvite());
  if (preview || configured) {
    const repo = await getRepo();
    if (await repo.isAuthenticated()) redirect(invited ? "/unirme" : (await repo.getViewer()) ? "/inicio" : "/empezar");
  }
  const oauthError = oauthErrorMessage((await searchParams).error);
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <LoginForm preview={preview} configured={configured} emailLogin={emailLoginEnabled} invited={invited} oauthError={oauthError} />
    </main>
  );
}
