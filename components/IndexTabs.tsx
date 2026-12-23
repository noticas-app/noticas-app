"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * Pestañas tipo separador de archivador. En pantallas angostas se deslizan;
 * cada borde se desvanece mientras haya más pestañas por ver de ese lado, y la
 * activa siempre queda a la vista.
 */
export function IndexTabs({ tabs, label = "Secciones de noticas" }: { tabs: { href: string; label: string; active: boolean }[]; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [end, setEnd] = useState(false);
  const [start, setStart] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const check = () => {
      setEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
      setStart(el.scrollLeft <= 4);
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => { el.removeEventListener("scroll", check); window.removeEventListener("resize", check); };
  }, []);
  return (
    <nav aria-label={label} className="-mx-5 sm:mx-0">
      <div ref={ref} className="index-tabs overflow-x-auto px-5 sm:px-0" data-end={end} data-start={start}>
        <ul className="flex w-max items-end gap-1 border-b border-ink/15">
          {tabs.map((t) => (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={t.active ? "page" : undefined}
                className={`press relative -mb-px inline-flex min-h-11 items-center rounded-t-[10px] border px-4 text-[0.95rem] ${
                  t.active
                    ? "border-ink/15 border-b-ground bg-ground font-medium text-ink"
                    : "border-transparent text-ink-soft hover:text-ink"
                }`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
