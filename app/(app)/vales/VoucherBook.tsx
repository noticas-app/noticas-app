"use client";

import { useState, useTransition } from "react";
import { giveVoucherAction, redeemVoucherAction, withdrawVoucherAction } from "@/app/actions";
import { IlluTicket, PostageStamp } from "@/components/illustrations";
import { useToast } from "@/components/Toast";
import { feel } from "@/lib/feel";
import { formatWhen } from "@/lib/time";
import { PAPER_COLOR_LABEL, STAMP_LABEL, STAMPS, type PaperColor, type Stamp, type Voucher } from "@/lib/types";

// Ideas sencillas para arrancar; se pueden editar o ignorar. Planes, no declaraciones.
const IDEAS = [
  "Un café, yo invito",
  "Una caminata sin afán",
  "Tú escoges la película",
  "Te cocino algo rico",
  "Te acompaño a un mandado",
  "Una tarde sin celulares",
];
const COLORS: PaperColor[] = ["mantequilla", "rosa", "salvia", "azul", "lavanda"];
const SWATCH: Record<PaperColor, string> = {
  mantequilla: "#f5e6a8", rosa: "#e8bfc5", salvia: "#d5e2cf", azul: "#d7e3ef", lavanda: "#e3d9ed", crema: "#fffdf7",
};

function VoucherTicket({ v, children, freshUse }: { v: Voucher; children?: React.ReactNode; freshUse?: boolean }) {
  return (
    <article className={`voucher paper-${v.paperColor} ${v.used ? "opacity-80" : ""}`} data-testid="voucher" data-used={v.used || undefined}>
      <div className="stub py-4">
        {v.stamp !== "ninguna" ? <PostageStamp kind={v.stamp} size={34} uid={`v-${v.id}`} /> : <span className="font-serif text-[1.3rem]">Vale</span>}
      </div>
      <div className={`relative min-h-28 px-4 py-3.5 ${v.used ? "pr-24" : "pr-5"}`}>
        <p className="meta text-[0.78rem]">Vale por</p>
        <h3 className="font-serif text-[1.2rem] leading-snug text-ink">{v.title}</h3>
        {v.detail && <p className="hand mt-1 text-[1.08rem] leading-snug text-ink">{v.detail}</p>}
        {v.used && (
          <span className="used-stamp text-[0.95rem]" data-new={freshUse || undefined}>Usado</span>
        )}
        {children}
      </div>
    </article>
  );
}

export function VoucherBook({
  spaceId, meId, partnerName, hasPartner, paused, received, given,
}: { spaceId: string; meId: string; partnerName: string; hasPartner: boolean; paused: boolean; received: Voucher[]; given: Voucher[] }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [justUsed, setJustUsed] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [color, setColor] = useState<PaperColor>("mantequilla");
  const [stamp, setStamp] = useState<Stamp>("cafe");
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  void meId;

  const give = () => {
    setError(null);
    if (!title.trim()) { setError("Ponle un nombre al vale."); return; }
    start(async () => {
      const r = await giveVoucherAction(spaceId, { title, detail: detail || null, paperColor: color, stamp });
      if (!r.ok) { setError(r.error); return; }
      feel("sello");
      setTitle(""); setDetail("");
      toast(`Listo. ${partnerName} ya tiene su vale.`);
    });
  };

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="para-ti" className="flex flex-col gap-4">
        <h2 id="para-ti" className="text-[1.35rem] font-[450]">Para ti</h2>
        {received.length === 0 ? (
          <div className="flex items-center gap-4">
            <IlluTicket size={72} />
            <p className="max-w-[30ch] font-serif text-[1.1rem] leading-snug" data-testid="empty-state">Todavía no te han regalado vales. Cuando llegue uno, lo guardas aquí.</p>
          </div>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2">
            {received.map((v) => (
              <li key={v.id}>
                <VoucherTicket v={v} freshUse={justUsed === v.id}>
                  {!v.used && !paused && (
                    confirming === v.id ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.9rem]">
                        <span>¿Lo usas ahora?</span>
                        <button type="button" disabled={pending} className="press min-h-10 rounded-full bg-ink px-4 text-paper" data-testid="confirm-use"
                          onClick={() => start(async () => {
                            const r = await redeemVoucherAction(v.id);
                            if (!r.ok) { toast(r.error, "error"); return; }
                            feel("sello"); setJustUsed(v.id); setConfirming(null);
                            toast(`Usaste tu vale. ${partnerName} se va a enterar.`);
                          })}>
                          Sí, usarlo
                        </button>
                        <button type="button" className="press min-h-10 rounded-full px-3" onClick={() => setConfirming(null)}>Todavía no</button>
                      </div>
                    ) : (
                      <button type="button" className="press mt-3 min-h-10 rounded-full border border-ink/20 bg-paper/70 px-4 text-[0.9rem] hover:border-ink/40" onClick={() => setConfirming(v.id)} data-testid="use-voucher">
                        Usar este vale
                      </button>
                    )
                  )}
                  {v.used && v.usedAt && <p className="meta mt-2 text-[0.8rem]">Lo usaste {formatWhen(v.usedAt)}</p>}
                </VoucherTicket>
              </li>
            ))}
          </ul>
        )}
      </section>

      {hasPartner && !paused && (
        <section aria-labelledby="regalar" className="flex flex-col gap-4">
          <h2 id="regalar" className="text-[1.35rem] font-[450]">Regalarle un vale a {partnerName}</h2>
          <div className="flex flex-wrap gap-2" aria-label="Ideas">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" onClick={() => setTitle(idea)} className="press min-h-10 rounded-full border border-ink/15 bg-paper/60 px-3.5 text-[0.88rem] hover:border-ink/35">
                {idea}
              </button>
            ))}
          </div>
          <label className="block text-[0.95rem]">Vale por…
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Escribe el detalle"
              className="mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40" data-testid="voucher-title" />
          </label>
          <label className="block text-[0.95rem]">Una nota corta (opcional)
            <input value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={240} placeholder="Cuándo, dónde, o nada"
              className="mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40" />
          </label>
          <fieldset>
            <legend className="mb-2 text-[0.9rem] text-ink-soft">Papel y estampilla</legend>
            <div className="flex flex-wrap items-center gap-2">
              {COLORS.map((c) => (
                <button key={c} type="button" aria-pressed={color === c} aria-label={PAPER_COLOR_LABEL[c]} onClick={() => setColor(c)}
                  className={`press size-10 rounded-[3px] shadow-[var(--paper-shadow)] ${color === c ? "ring-2 ring-ink ring-offset-2 ring-offset-ground" : ""}`} style={{ background: SWATCH[c] }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {STAMPS.filter((s) => s !== "ninguna").map((s) => (
                <button key={s} type="button" aria-pressed={stamp === s} aria-label={STAMP_LABEL[s]} onClick={() => setStamp(s)}
                  className={`press grid size-11 place-items-center rounded-md border ${stamp === s ? "border-ink bg-paper" : "border-transparent hover:border-ink/25"}`}>
                  <PostageStamp kind={s} size={26} uid={`vp-${s}`} />
                </button>
              ))}
            </div>
          </fieldset>
          {error && <p role="alert" className="rounded-md bg-rosa/60 px-4 py-3 text-[0.95rem]">{error}</p>}
          <div>
            <button type="button" disabled={pending} onClick={give} className="press min-h-12 rounded-full bg-terracota-ink px-6 font-medium text-paper disabled:opacity-60" data-testid="give-voucher">
              {pending ? "Guardando…" : "Regalar este vale"}
            </button>
          </div>
        </section>
      )}

      {given.length > 0 && (
        <section aria-labelledby="regalados" className="flex flex-col gap-4">
          <h2 id="regalados" className="text-[1.35rem] font-[450]">Los que regalaste</h2>
          <ul className="grid gap-5 sm:grid-cols-2">
            {given.map((v) => (
              <li key={v.id}>
                <VoucherTicket v={v}>
                  {v.used && v.usedAt
                    ? <p className="meta mt-2 text-[0.8rem]">{partnerName} lo usó {formatWhen(v.usedAt)}</p>
                    : !paused && (
                      <button type="button" disabled={pending} className="press mt-2 min-h-10 text-[0.85rem] text-ink-meta underline decoration-ink/30 underline-offset-4"
                        onClick={() => start(async () => { const r = await withdrawVoucherAction(v.id); toast(r.ok ? "Retiraste el vale." : r.error, r.ok ? "calm" : "error"); })}>
                        Retirar
                      </button>
                    )}
                </VoucherTicket>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
