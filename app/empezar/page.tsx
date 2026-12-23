import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/actions";
import { AccountDeletion } from "@/components/AccountDeletion";
import { HiddenSpaces } from "@/components/HiddenSpaces";
import { IconBack } from "@/components/icons";
import { LogoMark } from "@/components/Logo";
import { SignOutForm } from "@/components/SignOutForm";
import { ToastProvider } from "@/components/Toast";
import { getRepo } from "@/lib/data";
import { formatLongDate } from "@/lib/time";
import { SpaceStart } from "./SpaceStart";

export const metadata: Metadata = { title: "Empezar" };

/** Bienvenida de quien no tiene espacio, y puerta para agregar otro. */
export default async function StartPage({ searchParams }: { searchParams: Promise<{ codigo?: string | string[] }> }) {
  const repo = await getRepo();
  const account = await repo.getAccount();
  if (!account) redirect("/entrar");
  const hasSpaces = Boolean(await repo.getViewer());
  const badLink = (await searchParams).codigo === "invalido";

  return (
    <ToastProvider>
      <main className="grid min-h-dvh place-items-center px-6 py-14">
        <div className="flex w-full max-w-[25rem] flex-col gap-6" data-testid="onboarding">
          {hasSpaces && (
            <Link href="/inicio" className="press -ml-2 inline-flex min-h-11 w-fit items-center gap-1 rounded-full px-2 text-ink-soft hover:text-ink">
              <IconBack size={20} /> Volver
            </Link>
          )}
          <div className="paper paper-crema flex flex-col gap-5 px-7 pb-8 pt-9">
            <LogoMark size={32} />
            {badLink && <p role="alert" className="text-[0.95rem] text-terracota-ink">Ese enlace de invitación está incompleto. Escribe el código aquí.</p>}
            <SpaceStart hasSpaces={hasSpaces} />
          </div>
          {!hasSpaces && (
            <>
              <HiddenSpaces spaces={account.hidden} />
              <AccountDeletion deletesOn={account.deletesAt ? formatLongDate(account.deletesAt) : null} />
              <SignOutForm action={signOutAction} className="self-center">
                <button className="press min-h-11 rounded-full px-4 text-[0.92rem] text-ink-soft underline underline-offset-4" data-testid="onboarding-sign-out">
                  Salir
                </button>
              </SignOutForm>
            </>
          )}
        </div>
      </main>
    </ToastProvider>
  );
}
