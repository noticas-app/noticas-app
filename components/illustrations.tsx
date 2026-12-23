import type { SVGProps } from "react";
import type { Stamp } from "@/lib/types";
import type { Ambient } from "@/lib/sensory";

/*
 * Ilustraciones originales de Noticas: trazo de bolígrafo (1.6), puntas
 * redondeadas, rellenos planos con la paleta de papel. Nada de corazones
 * flotando: objetos cotidianos de dos personas que se están conociendo.
 * Todas son decorativas (aria-hidden) y desaparecen si la persona apaga
 * la decoración.
 */

type P = SVGProps<SVGSVGElement> & { size?: number };
const line = { stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const stroke = { ...line, fill: "none" } as const;

function Svg({ size = 120, viewBox = "0 0 120 100", className = "", children, ...p }: P & { viewBox?: string }) {
  const [, , w, h] = viewBox.split(" ").map(Number);
  return (
    <svg width={size} height={(size * h) / w} viewBox={viewBox} aria-hidden="true" className={`illu text-ink ${className}`} {...p}>
      {children}
    </svg>
  );
}

/** Taza de café con vapor: estados vacíos de vales y bienvenida. */
export function IlluCup(p: P) {
  return (
    <Svg {...p}>
      <path d="M20 84c22 7 58 7 80 0" {...stroke} />
      <path d="M33 44c-1 16 2 30 12 36 9 5 21 5 30 0 10-6 13-20 12-36z" fill="#e8bfc5" opacity=".75" />
      <path d="M33 44c-1 16 2 30 12 36 9 5 21 5 30 0 10-6 13-20 12-36" {...stroke} />
      <ellipse cx="60" cy="44" rx="27" ry="5.5" fill="#fffdf7" {...line} />
      <path d="M86.5 52c11-3 15 4 12 11-2 6-8 8-15 7" {...stroke} />
      <path d="M50 35c-5-6 0-11 0-16s-4-8-1-13M63 33c-4-5 1-9 0-14" {...stroke} opacity=".55" />
    </Svg>
  );
}

/** Sobre con estampilla y sello: notas programadas, 404. */
export function IlluEnvelope(p: P) {
  return (
    <Svg {...p}>
      <path d="M13 31l94-3 2 57-97 2z" fill="#f3ecdd" />
      <path d="M13 31l94-3 2 57-97 2z" {...stroke} />
      <path d="M13 31l47 31 47-34" {...stroke} />
      <path d="M12 87l36-27M109 85L74 59" {...stroke} opacity=".5" />
      <rect x="84" y="35" width="16" height="19" rx="1" fill="#d5e2cf" {...line} strokeDasharray="2 2" />
      <circle cx="60" cy="62" r="7" fill="#b97963" />
      <path d="M57 62.5c1.5-2.5 4.5-2.5 6 0" stroke="#fffdf7" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </Svg>
  );
}

/** Matica en su matera: guardadas vacías, recuerdos. */
export function IlluPlant(p: P) {
  return (
    <Svg {...p}>
      <path d="M42 60h36l-5 28H47z" fill="#b97963" opacity=".55" />
      <path d="M42 60h36l-5 28H47z M40 60h40" {...stroke} />
      <path d="M60 60c0-12 0-22 2-32" {...stroke} />
      <path d="M61 44c-12-2-20-10-21-20 10 0 19 7 21 20z" fill="#d5e2cf" {...line} />
      <path d="M62 36c4-10 13-15 22-14-1 10-9 16-22 14z" fill="#d5e2cf" {...line} />
      <path d="M61 52c7-5 15-5 20-1-6 5-14 5-20 1z" fill="#d5e2cf" {...line} />
    </Svg>
  );
}

/** Post-it con lápiz: inicio vacío, editor. */
export function IlluPencilNote(p: P) {
  return (
    <Svg {...p}>
      <g transform="rotate(-6 55 52)">
        <rect x="28" y="20" width="56" height="58" rx="1" fill="#f5e6a8" />
        <path d="M28 20h56v58H28z" {...stroke} />
        <path d="M36 36c10-2 22-2 36-1M36 46c8 1 18 0 28-1" {...stroke} opacity=".45" />
      </g>
      <path d="M78 74l22-30 6 4-22 30-8 3z" fill="#fffdf7" {...line} />
      <path d="M100 44l3-4c1-2 4-1 5 1 1 1 1 3 0 4l-2 3" fill="#b97963" {...line} />
      <path d="M76 81l2-6 5 3z" fill="#37332f" />
    </Svg>
  );
}

/** Cámara instantánea con foto saliendo: álbum vacío. */
export function IlluCamera(p: P) {
  return (
    <Svg {...p}>
      <rect x="22" y="24" width="76" height="50" rx="9" fill="#d7e3ef" {...line} />
      <circle cx="60" cy="49" r="15" fill="#fffdf7" {...line} />
      <circle cx="60" cy="49" r="7" fill="#37332f" opacity=".85" />
      <circle cx="63" cy="46" r="2" fill="#fffdf7" />
      <rect x="80" y="30" width="10" height="7" rx="1.5" fill="#f5e6a8" {...line} />
      <path d="M30 30h12" {...stroke} />
      <path d="M38 74l2 18h40l2-18" fill="#fffefa" {...line} />
      <path d="M43 77h34v10H43z" fill="#ece5d8" />
    </Svg>
  );
}

/** Avioncito de papel en el piso: sin conexión. */
export function IlluPlaneGrounded(p: P) {
  return (
    <Svg {...p}>
      <path d="M14 82c30-3 62-3 92 0" {...stroke} strokeDasharray="1 6" />
      <path d="M30 74l60-20-38 26z" fill="#fffdf7" {...line} />
      <path d="M52 80l4-10 34-16" {...stroke} />
      <path d="M56 70l-4 10" {...stroke} />
      <path d="M78 30c0-6 6-9 10-6 2-5 10-5 12 1 5 0 7 6 3 9H80c-2 0-3-2-2-4z" fill="#e3d9ed" {...line} />
    </Svg>
  );
}

/** Papel arrugado: errores. */
export function IlluCrumpled(p: P) {
  return (
    <Svg {...p}>
      <path d="M38 30l20-8 24 6 10 20-6 22-22 10-24-4-10-20z" fill="#fffdf7" {...line} />
      <path d="M58 22l-4 24 26 6M54 46l-14 26M54 46l20 30M30 56l24-10M82 28l-2 24 12-4" {...stroke} opacity=".45" />
      <path d="M18 88c28-4 56-4 84 0" {...stroke} strokeDasharray="1 6" />
    </Svg>
  );
}

/** Cajita de cartón: planes y guardadas. */
export function IlluBox(p: P) {
  return (
    <Svg {...p}>
      <path d="M26 46l34-10 34 10v34l-34 10-34-10z" fill="#e9d9bd" {...line} />
      <path d="M26 46l34 10 34-10M60 56v34" {...stroke} />
      <path d="M26 46l-8-12 34-10 8 12M94 46l8-12-34-10-8 12" fill="#f3e8d2" {...line} />
      <path d="M48 30c4-10 14-12 18-6" {...stroke} opacity=".5" />
    </Svg>
  );
}

/** Tiquete: vales vacíos. */
export function IlluTicket(p: P) {
  return (
    <Svg {...p}>
      <g transform="rotate(-8 60 50)">
        <path d="M18 32h84v14a6 6 0 000 12v14H18V58a6 6 0 000-12z" fill="#f5e6a8" {...line} />
        <path d="M40 34v36" {...stroke} strokeDasharray="3 3" />
        <path d="M50 46c10-1 26-1 40 0M50 56c8 1 18 0 26-1" {...stroke} opacity=".55" />
        <circle cx="29" cy="52" r="5" fill="#b97963" opacity=".75" />
      </g>
    </Svg>
  );
}

/** Disco de vinilo saliendo de su funda: playlist vacía. */
export function IlluRecord(p: P) {
  return (
    <Svg {...p}>
      <g transform="rotate(-4 50 52)">
        <rect x="18" y="22" width="64" height="64" rx="2" fill="#d7e3ef" {...line} />
        <path d="M28 40c8-2 16-2 24 0M28 50c6 1 14 0 20 0" {...stroke} opacity=".55" />
      </g>
      <circle cx="76" cy="54" r="26" fill="#37332f" {...line} />
      <circle cx="76" cy="54" r="17" fill="none" stroke="#fffdf7" strokeWidth="1" opacity=".25" />
      <circle cx="76" cy="54" r="9" fill="#e8bfc5" {...line} />
      <circle cx="76" cy="54" r="1.8" fill="#fffdf7" />
    </Svg>
  );
}

/** Hoja firmada con su sello de lacre: compromisos. */
export function IlluPact(p: P) {
  return (
    <Svg {...p}>
      <g transform="rotate(-4 56 50)">
        <path d="M30 14h54v72H30z" fill="#fffdf7" {...line} />
        <path d="M40 28c10-2 22-1 34-1M40 38c10 1 24 0 34 0M40 48c8-1 16 0 24 0" {...stroke} opacity=".45" />
        <path d="M38 70c3-6 6-6 7 0s5 4 8-2M62 70c2-5 5-7 7-2s5 3 9-1" {...stroke} />
        <path d="M37 76h19M61 76h18" {...stroke} opacity=".45" />
      </g>
      <circle cx="86" cy="66" r="13" fill="#b97963" {...line} />
      <circle cx="86" cy="66" r="7" fill="none" stroke="#fffdf7" strokeWidth="1.3" opacity=".75" />
      <path d="M78 77l-4 15 8-5 5 7 2-16" fill="#e8bfc5" {...line} />
    </Svg>
  );
}

/** Dos fichas, una sobre otra: nosotros. */
export function IlluTwo(p: P) {
  return (
    <Svg {...p}>
      <g transform="rotate(-9 42 50)">
        <rect x="16" y="24" width="50" height="62" rx="2" fill="#d5e2cf" {...line} />
        <circle cx="41" cy="44" r="9" fill="#fffdf7" {...line} />
        <path d="M28 70c8 1 18 0 26-1M31 78c6 0 12 0 19-1" {...stroke} opacity=".5" />
      </g>
      <g transform="rotate(7 78 50)">
        <rect x="54" y="18" width="50" height="62" rx="2" fill="#f5e6a8" {...line} />
        <circle cx="79" cy="38" r="9" fill="#fffdf7" {...line} />
        <path d="M66 64c8 1 18 0 26-1M69 72c6 0 12 0 19-1" {...stroke} opacity=".5" />
      </g>
    </Svg>
  );
}

/* ------------------------------------------------------------------
   Ambientaciones: una marca pequeña junto al saludo.
   ------------------------------------------------------------------ */
export function AmbientMark({ ambient, size = 72 }: { ambient: Ambient; size?: number }) {
  const hills = (
    <>
      <path d="M0 52c10-8 18-12 28-10 8 2 12 6 20 4 8-2 14-10 24-8 10 2 14 8 24 10v12H0z" fill="#d5e2cf" opacity=".9" />
      <path d="M0 52c10-8 18-12 28-10 8 2 12 6 20 4 8-2 14-10 24-8 10 2 14 8 24 10" {...stroke} />
    </>
  );
  return (
    <Svg size={size} viewBox="0 0 96 64" data-ambient-mark={ambient}>
      {ambient === "amanecer" && (
        <>
          <path d="M30 48a18 18 0 0136 0z" fill="#f5e6a8" {...line} />
          <path d="M48 20v-6M28 28l-4-4M68 28l4-4M20 42h-6M76 42h6" {...stroke} opacity=".6" />
          {hills}
        </>
      )}
      {ambient === "dia" && (
        <>
          <circle cx="40" cy="28" r="12" fill="#f5e6a8" {...line} />
          <path d="M40 9v-4M40 51v-4M21 28h-4M63 28h-4M27 15l-3-3M53 41l3 3M53 15l3-3" {...stroke} opacity=".55" />
          <path d="M58 44c0-5 5-8 9-5 2-4 9-4 10 1 4 0 6 5 3 7H60c-2 0-3-1-2-3z" fill="#fffdf7" {...line} />
        </>
      )}
      {ambient === "atardecer" && (
        <>
          <circle cx="54" cy="42" r="14" fill="#e8bfc5" {...line} />
          <path d="M18 22l4 3 4-3M30 16l3 2 3-2" {...stroke} opacity=".6" />
          {hills}
        </>
      )}
      {ambient === "luna" && (
        <>
          <path d="M50 10a20 20 0 1016 32A16 16 0 0150 10z" fill="#f5e6a8" {...line} />
          <path d="M20 16v6M17 19h6M78 12v4M76 14h4M84 34v4M82 36h4" {...stroke} opacity=".6" />
        </>
      )}
    </Svg>
  );
}

/* ------------------------------------------------------------------
   Estampillas postales con borde troquelado.
   ------------------------------------------------------------------ */
const STAMP_BG: Record<Exclude<Stamp, "ninguna">, string> = {
  cafe: "#e8bfc5", hoja: "#d5e2cf", luna: "#e3d9ed", sol: "#f5e6a8", pajaro: "#d7e3ef", montana: "#d5e2cf",
};

function stampMotif(kind: Exclude<Stamp, "ninguna">) {
  switch (kind) {
    case "cafe":
      return <><path d="M14 20c0 7 2 11 7 12s9-1 10-6l1-6z" fill="#fffdf7" {...line} strokeWidth={1.3} /><path d="M32 22c4-1 5 3 2 5" {...stroke} strokeWidth={1.3} /><path d="M20 15c-2-2 1-4 0-6M25 15c-2-2 1-4 0-6" {...stroke} strokeWidth={1.1} opacity=".6" /></>;
    case "hoja":
      return <><path d="M12 32c0-12 8-20 22-22 0 14-8 22-22 22z" fill="#fffdf7" {...line} strokeWidth={1.3} /><path d="M12 32c6-6 12-12 18-18" {...stroke} strokeWidth={1.1} /></>;
    case "luna":
      return <><path d="M26 9a12 12 0 1010 19A10 10 0 0126 9z" fill="#fffdf7" {...line} strokeWidth={1.3} /><path d="M12 12v3M10.5 13.5h3" {...stroke} strokeWidth={1.1} /></>;
    case "sol":
      return <><circle cx="22" cy="21" r="7" fill="#fffdf7" {...line} strokeWidth={1.3} /><path d="M22 8v3M22 31v3M9 21h3M32 21h3M13 12l2 2M29 28l2 2M31 12l-2 2" {...stroke} strokeWidth={1.1} /></>;
    case "pajaro":
      return <><path d="M10 24c4-6 10-8 16-6 3-4 7-4 9-2l-3 2c1 7-6 12-14 11-4 0-7-2-8-5z" fill="#fffdf7" {...line} strokeWidth={1.3} /><circle cx="30" cy="17.5" r=".9" fill="currentColor" /><path d="M16 24c3 1 6 0 8-3" {...stroke} strokeWidth={1.1} /></>;
    case "montana":
      return <><path d="M6 32l9-13 6 7 6-11 11 17z" fill="#fffdf7" {...line} strokeWidth={1.3} /><path d="M27 15l2 4" {...stroke} strokeWidth={1.1} /></>;
  }
}

export function PostageStamp({ kind, size = 46, className = "", uid = "" }: { kind: Stamp; size?: number; className?: string; uid?: string }) {
  if (kind === "ninguna") return null;
  const id = `st-${kind}-${uid}`;
  // Borde troquelado: un rectángulo al que se le muerden círculos en el borde.
  const holes: React.ReactNode[] = [];
  for (let x = 2; x <= 42; x += 4) { holes.push(<circle key={`t${x}`} cx={x} cy={0} r={1.6} />, <circle key={`b${x}`} cx={x} cy={48} r={1.6} />); }
  for (let y = 2; y <= 46; y += 4) { holes.push(<circle key={`l${y}`} cx={0} cy={y} r={1.6} />, <circle key={`r${y}`} cx={44} cy={y} r={1.6} />); }
  return (
    <svg width={size} height={(size * 48) / 44} viewBox="0 0 44 48" aria-hidden="true" className={`stamp text-ink ${className}`}>
      <defs>
        <mask id={id}>
          <rect width="44" height="48" fill="#fff" />
          <g fill="#000">{holes}</g>
        </mask>
      </defs>
      <g mask={`url(#${id})`}>
        <rect width="44" height="48" fill="#fffdf7" />
        <rect x="4" y="4" width="36" height="40" fill={STAMP_BG[kind]} />
        <g transform="translate(0 3)">{stampMotif(kind)}</g>
      </g>
    </svg>
  );
}

/** Matasellos: aro doble con el nombre y el día, tinta terracota. */
export function Postmark({ label, size = 74, className = "", uid = "" }: { label: string; size?: number; className?: string; uid?: string }) {
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 120 74" aria-hidden="true" className={`postmark ${className}`}>
      <defs><path id={`pm-arc-${uid}`} d="M14 37a23 23 0 0146 0" /></defs>
      <g fill="none" stroke="currentColor" strokeWidth="1.4">
        <circle cx="37" cy="37" r="30" />
        <circle cx="37" cy="37" r="24" />
        <path d="M70 26c8-4 14 4 22 0s14 4 22 0M70 37c8-4 14 4 22 0s14 4 22 0M70 48c8-4 14 4 22 0s14 4 22 0" />
      </g>
      <text fontSize="7.5" fill="currentColor" letterSpacing="1.2" fontFamily="var(--font-sans)">
        <textPath href={`#pm-arc-${uid}`} startOffset="50%" textAnchor="middle">NOTICAS</textPath>
      </text>
      <text x="37" y="44" fontSize="9" textAnchor="middle" fill="currentColor" fontFamily="var(--font-sans)">{label}</text>
    </svg>
  );
}

/** Firma dibujada (trazo SVG validado en el servidor). */
export function Signature({ path, label, className = "" }: { path: string; label: string; className?: string }) {
  return (
    <svg viewBox="0 0 300 100" className={`signature h-9 w-auto ${className}`} role="img" aria-label={`Firma de ${label}`}>
      <path d={path} fill="none" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Placeholder ilustrado para recuerdos sin foto (estable por id). */
export function MemoryArt({ seed, size = 150 }: { seed: string; size?: number }) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const pick = Math.abs(h) % 4;
  const Comp = [IlluCup, IlluPlant, IlluEnvelope, IlluPencilNote][pick];
  return <Comp size={size} />;
}
