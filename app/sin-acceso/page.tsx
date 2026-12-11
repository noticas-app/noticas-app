import type { Metadata } from "next";
import { signOutAction } from "@/app/actions";
import { LogoMark } from "@/components/Logo";

export const metadata: Metadata = { title: "Rinconcito privado" };

export default function NoAccessPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="paper paper-crema flex max-w-sm flex-col gap-4 px-7 pb-8 pt-9" data-testid="no-access">
        <LogoMark size={32} />
        <h1 className="text-[1.8rem] font-[440] leading-tight">Este rinconcito es privado</h1>
        <p className="text-ink-soft">Tu cuenta no tiene acceso a ningún espacio de Noticas. Si crees que es un error, pídele a quien te invitó que lo revise.</p>
        <form action={signOutAction}>
          <button className="press min-h-12 w-full rounded-full bg-ink px-5 text-paper">Salir</button>
        </form>
      </div>
    </main>
  );
}
