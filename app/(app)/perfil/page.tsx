import type { Metadata } from "next";
import { HiddenSpaces } from "@/components/HiddenSpaces";
import { InvitePanel } from "@/components/InvitePanel";
import { SpaceControls } from "@/components/SpaceControls";
import { getRepo } from "@/lib/data";
import { SignaturePad } from "@/components/SignaturePad";
import { getSensory } from "@/lib/sensory-server";
import { formatLongDate } from "@/lib/time";
import { AccountSection, NotificationSettings, ProfileForm } from "./ProfileClient";
import { SensorySettings } from "./SensorySettings";

export const metadata: Metadata = { title: "Perfil" };

export default async function ProfilePage() {
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const [prefs, sensory] = await Promise.all([repo.getPreferences(), getSensory()]);

  return (
    <div className="flex max-w-2xl flex-col gap-12">
      <header>
        <h1 className="text-[2.15rem] font-[420] leading-tight">{viewer.me.displayName}</h1>
        <p className="mt-1 text-ink-soft">{viewer.partner ? `Compartes este rinconcito con ${viewer.partner.displayName}.` : viewer.space.neverPaired ? "Tu rinconcito espera a la otra persona." : "La otra persona ya no está en este espacio."}</p>
      </header>

      {viewer.canInvite && (
        <section aria-labelledby="invitar" className="flex flex-col gap-3">
          <h2 id="invitar" className="text-[1.35rem] font-[450]">Invitar</h2>
          <div className="max-w-md"><InvitePanel spaceId={viewer.spaceId} /></div>
        </section>
      )}

      <ProfileForm displayName={viewer.me.displayName} handwriting={viewer.me.handwriting} shareReads={viewer.me.shareReads} />

      <section aria-labelledby="firma" className="flex flex-col gap-3">
        <h2 id="firma" className="text-[1.35rem] font-[450]">Tu firma</h2>
        <p className="-mt-1 text-[0.92rem] text-ink-soft">Va al final de tus noticas. Si no dibujas una, firmas con tu nombre en letra manuscrita.</p>
        <div className="max-w-md"><SignaturePad name={viewer.me.displayName} current={viewer.me.signaturePath} /></div>
      </section>

      <SensorySettings initial={sensory} />
      <NotificationSettings initial={prefs} vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} partnerName={viewer.partner?.displayName ?? "la otra persona"} />

      <section aria-labelledby="instalar" className="flex flex-col gap-3">
        <h2 id="instalar" className="text-[1.35rem] font-[450]">Tenerla en la pantalla de inicio</h2>
        <div className="grid gap-4 text-[0.95rem] sm:grid-cols-2">
          <div className="paper paper-crema p-5">
            <p className="font-medium">En iPhone</p>
            <p className="mt-1 text-ink-soft">Abre Noticas en Safari, toca Compartir y luego «Añadir a pantalla de inicio». Las notificaciones funcionan desde iOS 16.4 cuando la abres desde ese icono.</p>
          </div>
          <div className="paper paper-crema p-5">
            <p className="font-medium">En Android</p>
            <p className="mt-1 text-ink-soft">Abre Noticas en Chrome, toca el menú ⋮ y elige «Instalar app» o «Agregar a la pantalla principal».</p>
          </div>
        </div>
      </section>

      <SpaceControls
        key={viewer.spaceId}
        spaceId={viewer.spaceId}
        partnerName={viewer.partner?.displayName ?? null}
        paused={viewer.space.paused}
        pausedByMe={viewer.space.pausedByMe}
        deletion={viewer.space.deletion && {
          mine: viewer.space.deletion.mine,
          date: viewer.space.deletion.purgeAfter ? formatLongDate(viewer.space.deletion.purgeAfter) : null,
        }}
      />

      <HiddenSpaces spaces={viewer.hidden} />

      <AccountSection deletesOn={viewer.accountDeletesAt ? formatLongDate(viewer.accountDeletesAt) : null} />
    </div>
  );
}
