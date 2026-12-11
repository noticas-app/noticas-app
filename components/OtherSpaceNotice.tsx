import Link from "next/link";
import { switchSpaceAction } from "@/app/actions";

/**
 * Lo pedido pertenece a otro espacio propio. No se muestra aquí, bajo la
 * persona equivocada: primero hay que cambiar de espacio.
 */
export function OtherSpaceNotice({ title, spaceId, partnerName, noteId, to }: {
  title: string; spaceId: string; partnerName: string | null; noteId?: string; to?: string;
}) {
  return (
    <div className="paper paper-crema flex max-w-md flex-col gap-4 p-6" data-testid="other-space">
      <h1 className="text-[1.5rem] font-[440] leading-tight">{title}</h1>
      <p className="text-ink-soft">
        Es de tu espacio {partnerName ? `con ${partnerName}` : "que todavía espera a alguien"}. Cambia de espacio para verlo.
      </p>
      <form action={switchSpaceAction}>
        <input type="hidden" name="spaceId" value={spaceId} />
        {noteId && <input type="hidden" name="nota" value={noteId} />}
        {to && <input type="hidden" name="a" value={to} />}
        <button className="press min-h-12 w-full rounded-full bg-ink px-5 text-paper" data-testid="switch-and-open">
          {partnerName ? `Ir al espacio con ${partnerName}` : "Ir a ese espacio"}
        </button>
      </form>
      <Link href="/inicio" className="press min-h-11 self-center text-[0.92rem] text-ink-soft underline underline-offset-4">Quedarme aquí</Link>
    </div>
  );
}
