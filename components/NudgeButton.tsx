"use client";

import { motion } from "motion/react";
import { useCalm } from "@/components/Sensory";
import { useState, useTransition } from "react";
import { nudgeAction } from "@/app/actions";
import { useToast } from "./Toast";

/**
 * «Pensé en ti»: un gesto discreto. Quien lo recibe ve cuántas veces fue (las de
 * hoy en Inicio, el total en Recuerdos); no hay lista ni historial en pantalla.
 */
export function NudgeButton({ spaceId, partnerName }: { spaceId: string; partnerName: string }) {
  const [pending, start] = useTransition();
  const [sent, setSent] = useState(false);
  const toast = useToast();
  const reduce = useCalm();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await nudgeAction(spaceId);
          if (r.ok) {
            setSent(true);
            toast(`Listo. A ${partnerName} le llegó tu «Pensé en ti».`);
            setTimeout(() => setSent(false), 2400);
          } else toast(r.error, "error");
        })
      }
      className="press group relative inline-flex min-h-11 items-center gap-2 rounded-full border border-ink/15 bg-paper px-4 py-2 text-[0.92rem] shadow-[var(--paper-shadow)] disabled:opacity-60"
      data-testid="nudge"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <motion.path
          d="M12 19.4c-4.9-3.2-8-6.3-8-9.6 0-2.6 1.9-4.3 4.1-4.3 1.6 0 3 .9 3.9 2.4.9-1.5 2.3-2.4 3.9-2.4 2.2 0 4.1 1.7 4.1 4.3 0 3.3-3.1 6.4-8 9.6z"
          stroke="var(--color-terracota-ink)"
          strokeWidth="1.75"
          strokeLinecap="round"
          fill={sent ? "var(--color-terracota)" : "transparent"}
          initial={false}
          animate={sent && !reduce ? { pathLength: [0, 1], scale: [0.92, 1] } : { pathLength: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}
          style={{ transformOrigin: "center" }}
        />
      </svg>
      Pensé en ti
    </button>
  );
}
