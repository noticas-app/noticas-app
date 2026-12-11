"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { createSpaceAction, enterCodeAction } from "@/app/actions";
import { InvitePanel } from "@/components/InvitePanel";
import type { Invitation } from "@/lib/types";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-ink/15 bg-paper px-3.5 text-[1.05rem] uppercase tracking-[0.12em] outline-none focus:border-ink/45";

export function SpaceStart({ hasSpaces }: { hasSpaces: boolean }) {
  const [created, setCreated] = useState<{ spaceId: string; invitation: Invitation | null } | null>(null);
  const [code, setCode] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (created) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[1.8rem] font-[440] leading-tight">Tu espacio está listo</h1>
        <InvitePanel spaceId={created.spaceId} initial={created.invitation} />
        <Link href="/inicio" className="press flex min-h-12 items-center justify-center rounded-full border border-ink/20 px-5" data-testid="go-to-space">
          Ir a mi espacio
        </Link>
      </div>
    );
  }

  return (
    <>
      <div>
        <h1 className="text-[1.8rem] font-[440] leading-tight">{hasSpaces ? "Otro espacio" : "Empecemos"}</h1>
        <p className="mt-2 text-ink-soft">Cada espacio es de dos personas. Lo que se escribe en uno no se ve en los demás.</p>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => start(async () => {
            setCreateError(null);
            const r = await createSpaceAction();
            if (r.ok) setCreated({ spaceId: r.spaceId, invitation: r.invitation });
            else setCreateError(r.error);
          })}
          className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60"
          data-testid="create-space"
        >
          {hasSpaces ? "Crear otro espacio" : "Crear mi espacio"}
        </button>
        {createError && <p role="alert" className="text-[0.92rem] text-terracota-ink">{createError}</p>}
      </div>

      <form
        className="flex flex-col gap-3 border-t border-ink/15 pt-5"
        onSubmit={(e) => {
          e.preventDefault();
          setCodeError(null);
          start(async () => {
            const r = await enterCodeAction(code);
            if (r && !r.ok) setCodeError(r.error);
          });
        }}
      >
        <h2 className="text-[1.2rem] font-[450]">Tengo un código</h2>
        <label className="text-[0.95rem]">Código de invitación
          <input
            required value={code} onChange={(e) => setCode(e.target.value)} maxLength={20}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX"
            className={field} data-testid="code-input"
          />
        </label>
        {codeError && <p role="alert" className="text-[0.92rem] text-terracota-ink" data-testid="code-error">{codeError}</p>}
        <button type="submit" disabled={pending} className="press min-h-12 rounded-full bg-ink px-5 text-paper disabled:opacity-60" data-testid="use-code">
          Ver la invitación
        </button>
      </form>
    </>
  );
}
