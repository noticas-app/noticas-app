"use client";

import { useSyncExternalStore } from "react";
import { IlluPlaneGrounded } from "./illustrations";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="paper paper-mantequilla p-postit sticky top-2 z-40 mb-5 flex items-center gap-3 px-4 py-2.5 text-[0.92rem]" data-testid="offline-banner">
      <IlluPlaneGrounded size={46} className="shrink-0" />
      <span>Por ahora estamos sin conexión. Puedes seguir escribiendo; nada se pierde.</span>
    </div>
  );
}
