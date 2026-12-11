import type { Metadata } from "next";
import { IlluTicket } from "@/components/illustrations";
import { getRepo } from "@/lib/data";
import { VoucherBook } from "./VoucherBook";

export const metadata: Metadata = { title: "Vales de cariño" };

export default async function VouchersPage() {
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const vouchers = await repo.listVouchers();
  const partner = viewer.partner?.displayName ?? "la otra persona";
  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2.15rem] font-[420] leading-tight">Vales de cariño</h1>
          <p className="mt-2 max-w-prose text-ink-soft">
            Pequeños detalles para regalarse. {partner} decide cuándo usar los que le das, y tú los que te da. Sin fechas de vencimiento ni cuentas.
          </p>
        </div>
        <IlluTicket size={84} className="hidden shrink-0 sm:block" />
      </header>
      <VoucherBook
        spaceId={viewer.spaceId}
        meId={viewer.me.id}
        partnerName={partner}
        hasPartner={Boolean(viewer.partner)}
        paused={viewer.space.paused}
        received={vouchers.filter((v) => v.recipientId === viewer.me.id)}
        given={vouchers.filter((v) => v.authorId === viewer.me.id)}
      />
    </div>
  );
}
