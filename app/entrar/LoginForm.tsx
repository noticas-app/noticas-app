"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { previewSignInAction, sendCodeAction, verifyCodeAction } from "@/app/actions";
import { IconBack } from "@/components/icons";
import { LogoMark } from "@/components/Logo";
import { GoogleButton } from "./GoogleButton";

const field = "mt-1.5 block min-h-12 w-full rounded-md border border-ink/15 bg-paper px-3.5 text-[1.05rem] outline-none focus:border-ink/45";

export function LoginForm({ preview, configured, emailLogin, invited, oauthError }: {
  preview: boolean; configured: boolean; emailLogin: boolean; invited: boolean; oauthError: string | null;
}) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="flex w-full max-w-[25rem] flex-col gap-8">
      <Link href="/" className="press -ml-2 inline-flex min-h-11 w-fit items-center gap-1 rounded-full px-2 text-ink-soft hover:text-ink">
        <IconBack size={20} /> Volver
      </Link>
      <div className="paper paper-crema px-7 pb-8 pt-9">
        <LogoMark size={32} />
        <h1 className="mt-4 text-[2rem] font-[440] leading-tight">Entrar</h1>
        {invited && <p className="mt-3 text-[0.98rem]" data-testid="invited-hint">Te invitaron a un rinconcito. Entra para ver la invitación.</p>}

        {preview ? (
          <div className="mt-5 flex flex-col gap-3">
            <p className="text-[0.95rem] text-ink-soft">Estás en la vista previa: datos de ejemplo en memoria, sin cuentas reales.</p>
            {(["ivan", "laura"] as const).map((who) => (
              <form key={who} action={() => previewSignInAction(who)}>
                <button className="press min-h-12 w-full rounded-full bg-ink px-5 text-paper" data-testid={`preview-${who}`}>
                  Entrar como {who === "ivan" ? "Iván" : "Laura"}
                </button>
              </form>
            ))}
            <form action={() => previewSignInAction("extrano")}>
              <button className="press min-h-11 w-full rounded-full px-5 text-[0.92rem] text-ink-soft underline underline-offset-4" data-testid="preview-extrano">
                Probar como alguien nuevo
              </button>
            </form>
          </div>
        ) : !configured ? (
          <p className="mt-4 text-[0.98rem]">Noticas todavía no está conectada a su base de datos. Revisa el README para configurarla.</p>
        ) : (
          <>
            <div className="mt-5 flex flex-col gap-4">
              <p className="text-[0.98rem] text-ink-soft">Si es tu primera vez, tu cuenta se crea al entrar con Google.</p>
              <GoogleButton initialError={oauthError} />
            </div>
            {emailLogin && <p className="mt-5 border-t border-ink/15 pt-3 text-center text-[0.92rem] text-ink-soft">o con tu correo</p>}
            {!emailLogin ? null : step === "email" ? (
              <form
                className="mt-5 flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  start(async () => {
                    const r = await sendCodeAction(email);
                    if (r.ok) setStep("code");
                    else setError(r.error);
                  });
                }}
              >
                <p className="text-[0.98rem] text-ink-soft">Si ya tienes cuenta, escribe tu correo y te mandamos un código para entrar.</p>
                <label className="text-[0.95rem]">Tu correo
                  <input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
                </label>
                {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
                <button disabled={pending} className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60">
                  {pending ? "Enviando…" : "Enviarme un código"}
                </button>
              </form>
            ) : (
              <form
                className="mt-5 flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  start(async () => {
                    const r = await verifyCodeAction(email, code);
                    if (r && !r.ok) setError(r.error);
                  });
                }}
              >
                <p className="text-[0.98rem] text-ink-soft">Si tu correo tiene una cuenta, te llegó un código. Escríbelo aquí.</p>
                <label className="text-[0.95rem]">Código
                  <input
                    required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={10}
                    value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    className={`${field} tracking-[0.3em] tabular-nums`}
                  />
                </label>
                {error && <p role="alert" className="text-[0.92rem] text-terracota-ink">{error}</p>}
                <button disabled={pending} className="press min-h-12 rounded-full bg-terracota-ink px-5 font-medium text-paper disabled:opacity-60">
                  {pending ? "Entrando…" : "Entrar"}
                </button>
                <button type="button" onClick={() => { setStep("email"); setCode(""); }} className="text-[0.92rem] text-ink-soft underline underline-offset-4">
                  Usar otro correo
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
