import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { LiveUpdates } from "@/components/LiveUpdates";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ToastProvider } from "@/components/Toast";
import { getRepo } from "@/lib/data";
import { supabaseConfig } from "@/lib/env";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) redirect((await repo.isAuthenticated()) ? "/sin-acceso" : "/entrar");
  const sealed = await repo.listSealed();

  return (
    <ToastProvider>
      <AppShell preview={repo.mode === "preview"}>
        <OfflineBanner />
        {children}
      </AppShell>
      <LiveUpdates
        mode={repo.mode}
        userId={viewer.me.id}
        supabaseUrl={supabaseConfig.url}
        supabaseAnonKey={supabaseConfig.anonKey}
        nextUnlockAt={sealed[0]?.deliveredAt ?? null}
      />
    </ToastProvider>
  );
}
