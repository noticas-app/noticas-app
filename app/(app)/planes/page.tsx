import type { Metadata } from "next";
import { IlluPencilNote } from "@/components/illustrations";
import { getRepo } from "@/lib/data";
import { PlansBox } from "./PlansBox";

export const metadata: Metadata = { title: "Cajita de planes" };

export default async function PlansPage() {
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const plans = await repo.listPlans();
  return (
    <div className="flex max-w-3xl flex-col gap-7">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2.15rem] font-[420] leading-tight">Cajita de planes</h1>
          <p className="mt-2 max-w-prose text-ink-soft">Cositas que les gustaría hacer, sin afán.</p>
        </div>
        <IlluPencilNote size={84} className="hidden shrink-0 sm:block" />
      </header>
      <PlansBox spaceId={viewer.spaceId} paused={viewer.space.paused} plans={plans} meId={viewer.me.id} />
    </div>
  );
}
