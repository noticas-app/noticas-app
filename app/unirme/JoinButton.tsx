"use client";

import { useState, useTransition } from "react";
import { acceptInvitationAction } from "@/app/actions";

export function JoinButton({ code }: { code: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => {
          setError(null);
          const r = await acceptInvitationAction(code);
          if (r && !r.ok) setError(r.error);
        })}
        className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60"
        data-testid="accept-invite"
      >
        {pending ? "Un momento…" : "Unirme"}
      </button>
      {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
    </div>
  );
}
