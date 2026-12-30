import { motion } from "motion/react";
import { useState } from "react";
import { useCalm } from "@/components/Sensory";
import { feel } from "@/lib/feel";
import { isChoosable, REACTION_EMOJI, REACTION_LABEL, REACTIONS, type ReactionKind, type StoredReaction } from "@/lib/types";

/**
 * The reaction buttons of a note or a playlist song. A reaction stored before the
 * current ones has no button: it is only shown, until another one is chosen.
 */
export function ReactionPicker({ value, onPick, label, testIdPrefix = "" }: {
  value: StoredReaction | null;
  /** The new reaction, or null when the pressed one is tapped again. */
  onPick: (next: ReactionKind | null) => void;
  /** Accessible name of the group of buttons. */
  label: string;
  testIdPrefix?: "" | "song-";
}) {
  const reduce = useCalm();
  const [justReacted, setJustReacted] = useState<ReactionKind | null>(null);
  const previous = value && !isChoosable(value) ? value : null;

  const pick = (kind: ReactionKind) => {
    const next = value === kind ? null : kind;
    if (next) { feel("sello"); setJustReacted(next); }
    onPick(next);
  };

  return (
    <div className="@container flex flex-col gap-3">
      {previous && (
        <p className="text-[0.92rem] text-ink-soft" data-testid={`${testIdPrefix}previous-reaction`}>
          Tu reacción: <span aria-hidden="true">{REACTION_EMOJI[previous]} </span>{REACTION_LABEL[previous]}
        </p>
      )}
      {/* 3x2; with large text it drops to two columns, or one if two would split a word (rem follows the text size). */}
      <div className="grid max-w-md grid-cols-1 gap-2 @min-[7.25rem]:grid-cols-2 @min-[19rem]:grid-cols-3" role="group" aria-label={label}>
        {REACTIONS.map((k) => {
          const active = value === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => pick(k)}
              aria-pressed={active}
              className={`press flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-[14px] border py-1.5 shadow-[0_1px_0_rgb(84_62_40/.08)] ${active ? "border-terracota-ink bg-mantequilla/70 text-ink" : "border-ink/12 bg-paper/80 text-ink-soft hover:text-ink"}`}
              data-testid={`${testIdPrefix}react-${k}`}
            >
              {/* Como un sello de tinta: cae un poquito girado y se asienta. */}
              <motion.span
                key={active ? "on" : "off"}
                initial={active && justReacted === k && !reduce ? { scale: 1.35, rotate: -14, opacity: 0.4 } : false}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", duration: 0.32, bounce: 0.25 }}
                className="grid place-items-center"
              >
                <span aria-hidden="true" className="text-[1.6rem] leading-none">{REACTION_EMOJI[k]}</span>
              </motion.span>
              <span className="max-w-full px-px text-center text-[0.72rem] leading-tight [overflow-wrap:anywhere]">{REACTION_LABEL[k]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
