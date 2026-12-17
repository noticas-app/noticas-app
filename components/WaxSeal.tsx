import { LogoMark } from "./Logo";

/**
 * Sello de lacre en dos mitades: con `broken` se parte (ver paper.css). Es un
 * adorno; el botón que lo rompe lo pone quien lo usa.
 */
export function WaxSeal({ size = 36, broken = false }: { size?: number; broken?: boolean }) {
  return (
    <span className="wax-seal" style={{ width: size, height: size }} data-broken={broken || undefined} aria-hidden="true">
      {(["left", "right"] as const).map((side) => (
        <span key={side} className="wax-half" data-side={side}>
          <LogoMark size={Math.round(size * 0.55)} className="opacity-90 [&_path]:stroke-[#fffdf7]" />
        </span>
      ))}
    </span>
  );
}
