import Link from "next/link";
import { IlluEnvelope } from "@/components/illustrations";

export default function NotFound() {
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6">
      <div className="flex max-w-sm flex-col items-start gap-4" data-testid="not-found">
        <IlluEnvelope size={120} />
        <h1 className="text-[1.9rem] font-[440] leading-tight">Aquí no hay ninguna notica</h1>
        <p className="text-ink-soft">Puede que todavía no sea su momento, que ya no exista o que no sea para ti.</p>
        <Link href="/inicio" className="press min-h-11 rounded-full bg-ink px-5 py-2.5 text-paper">Volver al inicio</Link>
      </div>
    </main>
  );
}
