import { tapePattern } from "@/components/paper";
import { formatDateOnly } from "@/lib/time";

export type Answer = { label: string; value: string; date?: boolean };

/** Una hoja de la ficha: el nombre del grupo y lo que hay escrito. */
export function CardSheet({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`hoja-${id}`} className="paper paper-crema flex flex-col gap-4 p-5 pt-7" style={{ ["--r" as string]: "0deg" }} data-testid={`card-${id}`}>
      <span className="tape" data-pattern={tapePattern(id)} />
      <h2 id={`hoja-${id}`} className="font-serif text-[1.25rem] leading-snug">{title}</h2>
      {children}
    </section>
  );
}

export function Answers({ answers }: { answers: Answer[] }) {
  return (
    <dl className="flex flex-col gap-3">
      {answers.map((a, i) => (
        <div key={`${i}:${a.label}`}>
          <dt className="text-[0.85rem] text-ink-soft">{a.label}</dt>
          <dd className="whitespace-pre-line break-words text-[1.05rem]">{a.date ? formatDateOnly(a.value) : a.value}</dd>
        </div>
      ))}
    </dl>
  );
}
