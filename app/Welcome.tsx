"use client";

import { motion } from "motion/react";
import { useCalm } from "@/components/Sensory";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/Logo";

export function Welcome() {
  const reduce = useCalm();
  // La animación del papel que se despliega solo se ve la primera vez.
  const [firstVisit, setFirstVisit] = useState(false);
  useEffect(() => {
    try {
      if (!localStorage.getItem("noticas:visto")) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de localStorage
        setFirstVisit(true);
        localStorage.setItem("noticas:visto", "1");
      }
    } catch {}
  }, []);
  const animate = firstVisit && !reduce;

  return (
    <main className="grid min-h-dvh place-items-center px-6 py-14">
      <div className="flex w-full max-w-[25rem] flex-col items-center gap-10">
        <motion.div
          key={animate ? "unfold" : "static"}
          initial={animate ? { rotateX: -82, opacity: 0, y: 18 } : false}
          animate={{ rotateX: 0, opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1], delay: 0.15 }}
          style={{ transformPerspective: 1000, transformOrigin: "50% 0%" }}
          className="w-full"
        >
          <div className="paper paper-mantequilla paper-curl relative w-full rotate-[-1.4deg] px-8 pb-10 pt-12">
            <span className="tape" />
            {animate && (
              <motion.span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-ink/15"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.5, delay: 0.85 }}
              />
            )}
            <LogoMark size={40} />
            <h1
              className="mt-6 text-[3.4rem] font-[460] leading-[0.95]"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1, "opsz" 144', letterSpacing: "-0.025em" }}
            >
              Noticas
            </h1>
            <p className="hand mt-3 text-[1.6rem] leading-tight text-ink">Un poquito de nosotros.</p>
            <p className="mt-8 max-w-[26ch] font-serif text-[1.12rem] leading-relaxed" style={{ fontVariationSettings: '"SOFT" 50' }}>
              Un lugar para dejar esas cositas que a veces pensamos y no siempre decimos.
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={animate ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1], delay: animate ? 0.95 : 0 }}
          className="w-full"
        >
          <Link
            href="/entrar"
            className="press flex min-h-14 w-full items-center justify-center rounded-full bg-terracota-ink px-6 text-[1.05rem] font-medium text-paper shadow-[0_12px_24px_-12px_rgb(139_79_60/.85)] hover:bg-[#7a4433]"
            data-testid="enter"
          >
            Entrar a nuestro rinconcito
          </Link>
        </motion.div>
      </div>
    </main>
  );
}
