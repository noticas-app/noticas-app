import type { SVGProps } from "react";
import type { ReactionKind } from "@/lib/types";

// Iconos dibujados para Noticas: trazo de 1.75, puntas redondeadas, un
// poquito irregulares, como hechos con bolígrafo.
type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 24): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
});

export const IconHome = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4 10.6 12 4.2l8 6.4" /><path d="M6 9.4V19.6c3.9.3 8 .3 12 0V9.4" /><path d="M10 19.5v-4.8c1.4-.2 2.7-.2 4 0v4.8" /></svg>
);
export const IconNotes = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M7.6 4.3c4.2-.3 8.4-.3 12.6.1.3 4.5.3 8.6 0 12.2l-3.6 3.6c-3 .2-6 .2-9 0-.3-5.3-.3-10.6 0-15.9z" /><path d="M16.6 20.2c0-1.4 0-2.6.1-3.7 1.2.1 2.4.1 3.5.1" /><path d="M4 7.6c-.2 4.4-.1 8.4.2 12.1" /></svg>
);
export const IconMemories = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M5.2 4.4c4.6-.4 9.1-.4 13.6 0 .3 5.2.3 10.4 0 15.4-4.5.4-9 .4-13.6 0-.3-5.1-.3-10.2 0-15.4z" /><path d="M7.6 6.8c2.9-.2 5.8-.2 8.8 0 .2 2.7.2 5.2 0 7.6-2.9.2-5.8.2-8.8 0-.2-2.5-.2-5 0-7.6z" /><path d="M8.6 17.3h4.6" /></svg>
);
export const IconProfile = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 12.3c2.1 0 3.6-1.7 3.6-3.9S14.1 4.6 12 4.6 8.4 6.2 8.4 8.4s1.5 3.9 3.6 3.9z" /><path d="M5 19.6c1.2-3.3 3.8-5 7-5s5.8 1.7 7 5" /></svg>
);
export const IconPen = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4.6 19.4c.3-1.6.7-3.1 1.2-4.4L15.9 4.9c1-.9 2.3-.8 3.1.1.9.9.9 2.2 0 3.1L8.9 18.2c-1.3.5-2.7.9-4.3 1.2z" /><path d="M14.3 6.6l3.1 3.1" /></svg>
);
export const IconBack = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M14.6 5.6 8.4 12l6.2 6.4" /></svg>
);
export const IconClose = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M6.4 6.2l11.2 11.6M17.6 6.2 6.4 17.8" /></svg>
);
export const IconPin = ({ size, filled, ...p }: P & { filled?: boolean }) => (
  <svg {...base(size)} {...p}><path d="M7 4.4c3.4-.3 6.7-.3 10 0v15.4l-5-3.6-5 3.6V4.4z" fill={filled ? "currentColor" : "none"} /></svg>
);
export const IconReply = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M9.6 6.2 4.6 11l5 4.8" /><path d="M4.8 11c5.4-.2 9.6.3 12.2 2.4 1.7 1.4 2.5 3.4 2.5 5.6" /></svg>
);
export const IconArchive = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4 5.2c5.3-.3 10.7-.3 16 0v3.4c-5.3.3-10.7.3-16 0V5.2z" /><path d="M5.4 8.8v10.4c4.4.3 8.8.3 13.2 0V8.8" /><path d="M10 12.4h4" /></svg>
);
export const IconTrash = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4.8 6.8h14.4" /><path d="M9.4 6.6V4.5c1.7-.2 3.5-.2 5.2 0v2.1" /><path d="M6.6 7l.8 12.6c3.1.3 6.1.3 9.2 0L17.4 7" /></svg>
);
export const IconPhoto = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4.4 5.6c5.1-.3 10.1-.3 15.2 0 .3 4.3.3 8.6 0 12.8-5.1.3-10.1.3-15.2 0-.3-4.2-.3-8.5 0-12.8z" /><path d="M4.6 16.2l4.6-4.4 3.6 3.2 2.4-2.2 4.2 3.8" /><circle cx="15.4" cy="9.2" r="1.3" /></svg>
);
export const IconMusic = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M9.2 17.4V6.1c3.3-.7 6.5-1.3 9.6-1.7v11.1" /><ellipse cx="7" cy="17.5" rx="2.3" ry="1.9" /><ellipse cx="16.6" cy="15.6" rx="2.3" ry="1.9" /></svg>
);
export const IconDraw = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4.4 16.6c2.4-3.2 4.2-8.6 6.4-8.4 2.3.2-.6 7.3 1.6 7.6 2.3.3 3.6-7.4 5.8-7.2 1.7.2 1.3 3.6 1.4 5.4" /></svg>
);
export const IconClock = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 20c4.4 0 8-3.6 8-8s-3.6-8-8-8-8 3.6-8 8 3.6 8 8 8z" /><path d="M12 7.6V12l2.8 1.9" /></svg>
);
export const IconEye = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M2.8 12c2.4-4 5.5-6 9.2-6s6.8 2 9.2 6c-2.4 4-5.5 6-9.2 6s-6.8-2-9.2-6z" /><circle cx="12" cy="12" r="2.6" /></svg>
);
// Marcas de «enviada» (un visto) y «vista» (dos), pequeñas y de trazo fino.
export const IconSent = ({ size, ...p }: P) => (
  <svg {...base(size)} strokeWidth={2} {...p}><path d="M5.2 12.8l4.4 4.2L18.8 7.4" /></svg>
);
export const IconSeen = ({ size, ...p }: P) => (
  <svg {...base(size)} strokeWidth={2} {...p}><path d="M2.6 12.8l4.2 4.2 8.2-8.6" /><path d="M11.4 15.6l1.2 1.4 8.8-9.2" /></svg>
);
// Reproducir: un triángulo suave, relleno (se lee bien aunque sea pequeño).
export const IconPlay = ({ size, ...p }: P) => (
  <svg {...base(size)} fill="currentColor" strokeWidth={1.4} {...p}><path d="M8.6 5.6c-.1-.9.8-1.4 1.5-.9l8.6 5.9c.7.5.7 1.4 0 1.9l-8.6 5.9c-.7.5-1.6 0-1.5-.9V5.6z" /></svg>
);
// Marcas de proveedor: siluetas simples de una sola tinta, no los logotipos oficiales.
export const IconYouTube = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4 8.2c0-1.5 1-2.6 2.5-2.7 3.4-.2 7.6-.2 11 0 1.5.1 2.5 1.2 2.5 2.7v7.6c0 1.5-1 2.6-2.5 2.7-3.4.2-7.6.2-11 0C5 18.4 4 17.3 4 15.8V8.2z" /><path d="M10.2 9.4v5.2l4.4-2.6-4.4-2.6z" fill="currentColor" /></svg>
);
export const IconSpotify = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><circle cx="12" cy="12" r="8.4" /><path d="M7.6 9.6c3.1-.9 6.4-.6 9 .9" /><path d="M8 12.6c2.6-.7 5.2-.5 7.5.8" /><path d="M8.6 15.4c2-.5 4-.3 5.8.6" /></svg>
);
// Enlace: dos eslabones de trazo suave.
export const IconLink = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.1 1.1" /><path d="M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.1-1.1" /></svg>
);
export const IconTikTok = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M13.6 4.4v10.2a3.3 3.3 0 1 1-3.3-3.3" /><path d="M13.6 4.4c.3 2.3 1.9 3.8 4.2 4" /></svg>
);
export const IconSpark = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 4.2c.5 3.9 2.6 6.4 6.6 7.4-4 1-6.1 3.5-6.6 7.4-.5-3.9-2.6-6.4-6.6-7.4 4-1 6.1-3.5 6.6-7.4z" /></svg>
);

// Compromisos: una hoja con sello.
export const IconPact = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M13.4 20H6.2c-.3-5.4-.3-10.6 0-16 3.9-.3 7.7-.3 11.6 0 .2 2.6.2 5.1.1 7.6" /><path d="M9.2 8.4h5.6M9.2 11.8h4" /><circle cx="17" cy="16.4" r="3" /><path d="M15.6 19.2l-.6 2.4 2-1 2 1-.6-2.4" /></svg>
);
// Nosotros: dos personas.
export const IconUs = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M8.4 11.2a2.9 2.9 0 1 0 0-5.8 2.9 2.9 0 0 0 0 5.8z" /><path d="M3.4 19c.8-2.9 2.7-4.4 5-4.4s4.2 1.5 5 4.4" /><path d="M16 11.6a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" /><path d="M15.6 14.5c2.4-.2 4.2 1.2 5 3.9" /></svg>
);

// Reacciones: cinco gestos, sin contadores.
export function ReactionIcon({ kind, size = 26, filled = false }: { kind: ReactionKind; size?: number; filled?: boolean }) {
  const fill = filled ? "currentColor" : "none";
  const props = base(size);
  switch (kind) {
    case "corazon":
      return <svg {...props}><path d="M12 19.4c-4.9-3.2-8-6.3-8-9.6 0-2.6 1.9-4.3 4.1-4.3 1.6 0 3 .9 3.9 2.4.9-1.5 2.3-2.4 3.9-2.4 2.2 0 4.1 1.7 4.1 4.3 0 3.3-3.1 6.4-8 9.6z" fill={fill} /></svg>;
    case "abrazo":
      return <svg {...props}><circle cx="12" cy="6.6" r="2.4" fill={fill} /><path d="M4.4 11.6c2.6 3.6 4.9 5.4 7.6 5.4s5-1.8 7.6-5.4" /><path d="M7.4 20c1.4-1 3-1.5 4.6-1.5s3.2.5 4.6 1.5" /></svg>;
    case "sonrisa":
      return <svg {...props}><path d="M12 20c4.4 0 8-3.6 8-8s-3.6-8-8-8-8 3.6-8 8 3.6 8 8 8z" fill={filled ? "currentColor" : "none"} fillOpacity={filled ? 0.18 : 0} /><path d="M8.4 13.6c1 1.6 2.2 2.3 3.6 2.3s2.6-.7 3.6-2.3" /><path d="M9.2 9.6v.4M14.8 9.6v.4" strokeWidth={2.2} /></svg>;
    case "beso":
      return <svg {...props}><path d="M3.8 12.2c2.4-2.6 4.9-4 6.6-3.6.6.1 1.1.5 1.6 1 .5-.5 1-.9 1.6-1 1.7-.4 4.2 1 6.6 3.6-2.4 2.5-5.1 3.9-8.2 3.9s-5.8-1.4-8.2-3.9z" fill={fill} fillOpacity={filled ? 0.9 : 0} /><path d="M3.8 12.2c5.4.5 10.9.5 16.4 0" stroke={filled ? "var(--color-paper)" : "currentColor"} /></svg>;
    case "ternura":
      return <svg {...props}><path d="M12 20.2v-7.6" /><path d="M12 13c-.4-3.4-2.6-5.4-6.4-5.6.1 3.6 2.4 5.6 6.4 5.6z" fill={fill} fillOpacity={filled ? 0.5 : 0} /><path d="M12 11.4c.5-3.6 2.8-5.8 6.6-6-.2 3.8-2.6 5.9-6.6 6z" fill={fill} fillOpacity={filled ? 0.5 : 0} /></svg>;
  }
}
