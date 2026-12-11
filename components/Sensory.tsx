"use client";

import { MotionConfig, useReducedMotionConfig } from "motion/react";
import { useEffect } from "react";
import { ambientAt } from "@/lib/sensory";

/**
 * Aplica las preferencias sensoriales a Motion y mantiene la ambientación
 * al día si la app se queda abierta (cada 5 minutos).
 */
export function SensoryRoot({ calm, ambient, children }: { calm: boolean; ambient: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!ambient) return;
    const tick = () => { document.documentElement.dataset.ambient = ambientAt(); };
    const t = window.setInterval(tick, 5 * 60 * 1000);
    return () => window.clearInterval(t);
  }, [ambient]);
  return <MotionConfig reducedMotion={calm ? "always" : "user"}>{children}</MotionConfig>;
}

/** true si hay que reducir el movimiento (sistema o preferencia de la app). */
export function useCalm() {
  return Boolean(useReducedMotionConfig());
}
