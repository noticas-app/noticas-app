"use client";

import { useId } from "react";
import { extractLink } from "@/lib/link";
import { LinkHint } from "./LinkHint";

/**
 * El campo «Enlace» del editor y de la edición de una notica entregada. Si lo que se pega trae más texto
 * (lo que mandan los botones de compartir: «Mira esto https://vm.tiktok.com/ZM… ¡qué risa!»), se queda solo
 * con el primer https:// y sin la puntuación del final: al pegar, al cambiar y al salir del campo.
 * El motivo del error lo decide quien lo usa (`linkProblem`) y aquí solo se muestra; el aviso de lo que se
 * detectó va fuera de la etiqueta.
 */
export function LinkField({
  value, onChange, problem, label = "Enlace", testId, className = "",
  placeholder = "Pega un enlace: canción, TikTok, Instagram…", hint = true,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Por qué no sirve el enlace, o null. */
  problem: string | null;
  label?: string;
  testId: string;
  className?: string;
  placeholder?: string;
  /** Con `false` no se muestra lo que se detectó (quien lo usa pone su propia línea). */
  hint?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={className}>
      <label htmlFor={id} className="text-[0.92rem]">{label}</label>
      <input
        id={id}
        type="url"
        inputMode="url"
        value={value}
        onChange={(e) => onChange(extractLink(e.target.value))}
        onBlur={(e) => onChange(extractLink(e.target.value.trim()))}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          const link = extractLink(pasted);
          if (link !== pasted) { e.preventDefault(); onChange(link); }
        }}
        placeholder={placeholder}
        aria-invalid={problem !== null}
        aria-describedby={problem ? errorId : undefined}
        className="mt-1.5 block min-h-12 w-full rounded-md border border-line bg-paper px-3.5 text-[1rem] outline-none focus:border-ink/40 aria-invalid:border-terracota-ink"
        data-testid={testId}
      />
      {problem && <p id={errorId} className="mt-1 text-[0.85rem] text-terracota-ink" data-testid="link-problem">{problem}</p>}
      {hint && <LinkHint value={problem ? "" : value} />}
    </div>
  );
}
