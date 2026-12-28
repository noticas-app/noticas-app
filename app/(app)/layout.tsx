import { redirect } from "next/navigation";
import { Fragment } from "react";
import { AnnouncementDialog } from "@/components/AnnouncementDialog";
import { AppShell } from "@/components/AppShell";
import { LiveUpdates } from "@/components/LiveUpdates";
import { SpaceBanner } from "@/components/SpaceBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { SpaceSwitcher } from "@/components/SpaceSwitcher";
import { ToastProvider } from "@/components/Toast";
import { getRepo } from "@/lib/data";
import { supabaseConfig } from "@/lib/env";
import { badgeReading, commitmentCount, songCount } from "@/lib/pending";
import { getPending } from "@/lib/pending-server";
import { getSensory } from "@/lib/sensory-server";
import { readPendingInvite } from "@/lib/space-cookies";
import { formatLongDate } from "@/lib/time";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const repo = await getRepo();
  const viewer = await repo.getViewer();
  if (!viewer) {
    if (!(await repo.isAuthenticated())) redirect("/entrar");
    redirect((await readPendingInvite()) ? "/unirme" : "/empezar");
  }
  // El aviso ya llegó con la sesión de getViewer(): no cuesta otra consulta.
  const [sealed, announcement, prefs, pending] = await Promise.all([repo.listSealed(), repo.getAnnouncement(), getSensory(), getPending()]);
  const { space } = viewer;
  const day = (iso: string | null) => (iso ? formatLongDate(iso) : null);

  return (
    <ToastProvider>
      <AppShell preview={repo.mode === "preview"} vales={prefs.vales} badges={{ commitments: badgeReading(commitmentCount(pending.commitments), pending.at), songs: badgeReading(songCount(pending.songs), pending.at) }} switcher={<SpaceSwitcher spaces={viewer.spaces} spaceId={viewer.spaceId} />}>
        <OfflineBanner />
        <SpaceBanner
          spaceId={space.id}
          partnerName={space.partner?.displayName ?? "la otra persona"}
          paused={space.paused}
          pausedByMe={space.pausedByMe}
          pausedByPartner={space.pausedByPartner}
          partnerLeaves={day(space.partnerLeavesAt)}
          accountDeletes={day(viewer.accountDeletesAt)}
          deletion={space.deletion && { mine: space.deletion.mine, date: day(space.deletion.purgeAfter) }}
        />
        {/* Al cambiar de espacio se descarta el estado de las pantallas. */}
        <Fragment key={viewer.spaceId}>{children}</Fragment>
      </AppShell>
      <AnnouncementDialog announcement={announcement} />
      <LiveUpdates
        key={viewer.spaceId}
        mode={repo.mode}
        userId={viewer.me.id}
        spaceId={viewer.spaceId}
        supabaseUrl={supabaseConfig.url}
        supabaseAnonKey={supabaseConfig.anonKey}
        nextUnlockAt={sealed[0]?.deliveredAt ?? null}
        // eslint-disable-next-line react-hooks/purity -- la hora de este pintado en el servidor
        serverNow={Date.now()}
      />
    </ToastProvider>
  );
}
