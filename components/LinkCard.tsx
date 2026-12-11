import { describeLink, splitHost } from "@/lib/link";
import { IconLink } from "./icons";

/**
 * Tarjeta de cualquier enlace que no se incrusta (Instagram, un artículo, un
 * enlace de música sin reproductor…). Es solo texto y un enlace: NO consulta el
 * sitio (ni favicon ni Open Graph) y el navegador no le habla hasta que la
 * persona toca «Abrir enlace», que abre una pestaña nueva.
 *
 * Contra el phishing, lo que se ve sale de `URL.hostname` (un IDN parecido a
 * otro sitio aparece como `xn--…`), nunca de un texto que escriba quien envía,
 * y en los sitios que no reconocemos se avisa de que el enlace sale de Noticas.
 * El host NUNCA se recorta (un «…verify-session.…evil.xyz» escondería el dominio real): se parte en
 * varias líneas y su dominio (las dos o tres últimas etiquetas) va resaltado.
 */
export function LinkCard({ url, host, label, path }: { url: string; host: string; label: string | null; path: string }) {
  const { prefix, domain } = splitHost(host);
  return (
    <div
      className="mt-6 flex flex-col gap-3 rounded-[14px] border border-ink/12 bg-paper/80 p-3.5 shadow-[0_1px_0_rgb(84_62_40/.08)]"
      data-testid="link-card"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-line text-ink-meta" aria-hidden="true">
          <IconLink size={22} />
        </span>
        <div className="min-w-0 flex-1 leading-snug">
          <p className="text-[1rem] text-ink-meta [overflow-wrap:anywhere]" data-testid="link-host">
            {prefix}<strong className="font-semibold text-ink" data-testid="link-domain">{domain}</strong>
          </p>
          <p className="text-[0.85rem] text-ink-meta [overflow-wrap:anywhere]" data-testid="link-detail">
            {[label, path].filter(Boolean).join(" · ") || "Enlace"}
          </p>
        </div>
      </div>
      {!label && <p className="text-[0.8rem] text-ink-meta" data-testid="link-external-note">Enlace externo: se abre fuera de Noticas.</p>}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="press inline-flex min-h-11 w-full items-center justify-center rounded-full bg-terracota-ink px-5 text-[0.95rem] font-medium text-paper hover:brightness-110 sm:w-auto sm:self-start"
        data-testid="link-open"
      >
        Abrir enlace<span className="visually-hidden"> de {host} (se abre en una pestaña nueva)</span>
      </a>
    </div>
  );
}

/** La tarjeta de un enlace guardado (null si no es válido). */
export function LinkCardFor({ url }: { url: string }) {
  const d = describeLink(url);
  return d ? <LinkCard url={url.trim()} host={d.host} label={d.label} path={d.path} /> : null;
}
