import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { dismissInvitationAction, switchAccountAction, switchSpaceAction } from "@/app/actions";
import { LogoMark } from "@/components/Logo";
import { SignOutForm } from "@/components/SignOutForm";
import { getRepo } from "@/lib/data";
import { readPendingInvite } from "@/lib/space-cookies";
import { JoinButton } from "./JoinButton";

export const metadata: Metadata = { title: "Invitación" };

const quiet = "press min-h-11 w-full rounded-full px-4 text-[0.95rem] text-ink-soft underline decoration-ink/30 underline-offset-4 hover:text-ink";

/** Confirmación de una invitación. Unirse exige pulsar el botón. */
export default async function JoinPage() {
  const repo = await getRepo();
  if (!(await repo.isAuthenticated())) redirect("/entrar");
  const code = await readPendingInvite();
  if (!code) redirect("/empezar");
  const invitation = await repo.previewInvitation(code);

  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <div className="paper paper-crema flex w-full max-w-[25rem] flex-col gap-5 px-7 pb-8 pt-9" data-testid="join">
        <LogoMark size={32} />
        {invitation.status === "ok" && (
          <>
            <h1 className="text-[1.8rem] font-[440] leading-tight" data-testid="join-title">{invitation.inviterName} te invita a su rinconcito</h1>
            <p className="text-ink-soft">Si aceptas, comparten un espacio de dos para dejarse noticas. No se mezcla con tus otros espacios.</p>
            <JoinButton code={code} />
            <form action={dismissInvitationAction}>
              <button className={quiet}>No, gracias</button>
            </form>
          </>
        )}
        {invitation.status === "member" && (
          <>
            <h1 className="text-[1.8rem] font-[440] leading-tight" data-testid="join-title">Ya haces parte de este espacio</h1>
            <p className="text-ink-soft">Si la invitación es para otra persona, envíale el enlace a ella.</p>
            <form action={switchSpaceAction}>
              <input type="hidden" name="spaceId" value={invitation.spaceId} />
              <input type="hidden" name="olvidar" value="invitacion" />
              <button className="press min-h-12 w-full rounded-full bg-ink px-5 text-paper">Ir a ese espacio</button>
            </form>
          </>
        )}
        {invitation.status === "invalid" && (
          <>
            <h1 className="text-[1.8rem] font-[440] leading-tight" data-testid="join-title">Esta invitación ya no sirve</h1>
            <p className="text-ink-soft">Puede que haya vencido, que ya se haya usado o que exista una más nueva. Pide otra a quien te invitó.</p>
            <form action={dismissInvitationAction}>
              <button className="press min-h-12 w-full rounded-full bg-ink px-5 text-paper" data-testid="dismiss-invite">Entendido</button>
            </form>
          </>
        )}
        <SignOutForm action={switchAccountAction} className="border-t border-ink/15 pt-3">
          <button className={quiet}>Entrar con otra cuenta</button>
        </SignOutForm>
      </div>
    </main>
  );
}
