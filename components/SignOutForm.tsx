"use client";

import { clearDrafts } from "@/lib/drafts";

/**
 * Cualquier salida de la sesión: antes borra lo que quedó sin guardar en este
 * dispositivo. La acción va directa en el formulario, así que sin JavaScript
 * también cierra la sesión.
 */
export function SignOutForm({ action, className, children }: { action: () => Promise<void>; className?: string; children: React.ReactNode }) {
  return (
    <form action={action} onSubmit={clearDrafts} className={className}>
      {children}
    </form>
  );
}
