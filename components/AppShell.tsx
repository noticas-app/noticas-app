"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { feel } from "@/lib/feel";
import { IconHome, IconMemories, IconNotes, IconPen, IconProfile } from "./icons";
import { LinkPending } from "./LinkPending";
import { Wordmark } from "./Logo";

const NAV = [
  { href: "/inicio", label: "Inicio", Icon: IconHome },
  { href: "/noticas", label: "Noticas", Icon: IconNotes },
  { href: "/recuerdos", label: "Recuerdos", Icon: IconMemories },
  { href: "/perfil", label: "Perfil", Icon: IconProfile },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/noticas") return pathname.startsWith("/noticas") || pathname.startsWith("/notica/") || pathname.startsWith("/guardadas");
  if (href === "/recuerdos") return pathname.startsWith("/recuerdos") || pathname.startsWith("/vales") || pathname.startsWith("/playlist");
  return pathname.startsWith(href);
}

/**
 * Detecta el teclado en pantalla comparando el alto visible con el mayor
 * alto visto (funciona en iOS, donde el teclado tapa, y en Android, donde
 * encoge la página). Con el teclado abierto se oculta la navegación.
 */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let max = vv.height;
    const check = () => {
      max = Math.max(max, vv.height);
      const editing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, [contenteditable]");
      setOpen(editing && vv.height < max * 0.78);
    };
    vv.addEventListener("resize", check);
    window.addEventListener("focusin", check);
    window.addEventListener("focusout", () => setTimeout(check, 50));
    return () => { vv.removeEventListener("resize", check); window.removeEventListener("focusin", check); };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.keyboard = open ? "open" : "closed";
  }, [open]);
  return open;
}

/** Subrayado a mano para el destino activo. */
function Scribble({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 8" className={`h-2 w-11 ${className}`} aria-hidden="true">
      <path className="nav-scribble" d="M2 5.5c9-3.2 19-3.6 28-2.2 8 1.2 17 1.1 28-1.6" fill="none" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function AppShell({ children, preview, switcher }: { children: React.ReactNode; preview: boolean; switcher: React.ReactNode }) {
  const pathname = usePathname();
  const writing = pathname.startsWith("/escribir");
  const keyboard = useKeyboardOpen();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">

      {/* Escritorio: columna lateral tranquila, como el borde de un cuaderno. */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-8 px-7 py-9 lg:flex">
        <Link href="/inicio" className="press w-fit" aria-label="Noticas, inicio">
          <Wordmark />
        </Link>
        <Link
          href="/escribir"
          className="press inline-flex items-center gap-2 self-start rounded-full bg-terracota-ink px-5 py-3 text-[0.95rem] font-medium text-paper shadow-[0_8px_18px_-10px_rgb(139_79_60/.8)] hover:bg-[#7a4433]"
        >
          <IconPen size={20} /> Dejar una notica
          <LinkPending />
        </Link>
        <nav aria-label="Principal">
          <ul className="flex flex-col gap-1">
            {NAV.map(({ href, label, Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`press group relative flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[0.98rem] ${active ? "text-ink" : "text-ink-soft hover:text-ink"}`}
                  >
                    <Icon size={20} />
                    <span className="relative">
                      {label}
                      {active && <Scribble className="absolute -bottom-2 left-0" />}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <p className="mt-auto max-w-[11rem] font-serif text-[0.95rem] italic leading-snug text-ink-soft">Un poquito de nosotros.</p>
      </aside>

      <main id="contenido" tabIndex={-1} className={`mx-auto outline-none w-full max-w-[64rem] px-5 pt-[calc(1.25rem+env(safe-area-inset-top,0px))] sm:px-8 lg:px-12 lg:pt-10 ${writing ? "pb-10" : "pb-[calc(7.5rem+var(--safe-bottom))] lg:pb-16"}`}>
        {preview && (
          <p className="mb-5 w-fit rounded-full border border-dashed border-ink/35 px-3 py-0.5 text-[0.72rem] text-ink-soft" role="note" data-testid="preview-ribbon">
            Vista previa con datos de ejemplo
          </p>
        )}
        {/* Al escribir no se cambia de espacio: la hoja ya dice para quién es. */}
        {!writing && <div className="mb-5">{switcher}</div>}
        {children}
      </main>

      {/* Móvil: una tira de papel con cuatro destinos y un post-it para escribir. */}
      {!writing && !keyboard && (
        <nav aria-label="Principal" className="nav-strip fixed inset-x-0 bottom-0 z-40 pb-[var(--safe-bottom)] lg:hidden" data-testid="bottom-nav">
          <ul className="mx-auto grid max-w-md grid-cols-5 items-end px-2 pt-2">
            {NAV.slice(0, 2).map((item) => <NavItem key={item.href} {...item} active={isActive(pathname, item.href)} />)}
            <li className="flex justify-center">
              <Link
                href="/escribir"
                aria-label="Dejar una notica"
                onClick={() => feel("tap")}
                className="press group relative -mt-6 mb-1.5 grid size-[3.6rem] -rotate-3 place-items-center rounded-[2px] bg-mantequilla text-ink shadow-[0_1px_1px_rgb(84_62_40/.1),0_12px_12px_-10px_rgb(84_62_40/.5)]"
                data-testid="fab-write"
              >
                <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[22%] bg-black/[.035]" />
                <IconPen size={24} />
                <LinkPending />
              </Link>
            </li>
            {NAV.slice(2).map((item) => <NavItem key={item.href} {...item} active={isActive(pathname, item.href)} />)}
          </ul>
        </nav>
      )}
    </div>
  );
}

function NavItem({ href, label, Icon, active }: { href: string; label: string; Icon: (p: { size?: number }) => React.ReactNode; active: boolean }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`press flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1 text-[0.74rem] ${active ? "text-ink" : "text-ink-soft"}`}
      >
        <Icon size={22} />
        <span className="relative">
          {label}
          <Scribble className={`absolute -bottom-2 left-1/2 -translate-x-1/2 transition-opacity duration-200 ${active ? "opacity-100" : "opacity-0"}`} />
        </span>
      </Link>
    </li>
  );
}
