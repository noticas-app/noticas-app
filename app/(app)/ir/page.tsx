import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OtherSpaceNotice } from "@/components/OtherSpaceNotice";
import { getRepo } from "@/lib/data";
import { spaceDestination } from "@/lib/space-cookies";

export const metadata: Metadata = { title: "Otro espacio" };

/**
 * Destino de los avisos: si el aviso es del espacio activo (o de ninguno
 * propio) sigue de largo; si es de otro, pide cambiar antes de mostrarlo.
 */
export default async function GoPage({ searchParams }: { searchParams: Promise<{ espacio?: string | string[]; a?: string | string[] }> }) {
  const { espacio, a } = await searchParams;
  const to = typeof a === "string" ? a : "inicio";
  const repo = await getRepo();
  const viewer = (await repo.getViewer())!;
  const target = viewer.spaces.find((s) => s.id === espacio);
  if (!target || target.id === viewer.spaceId) redirect(spaceDestination(to));

  return <OtherSpaceNotice title="Hay algo nuevo en otro espacio" spaceId={target.id} partnerName={target.partner?.displayName ?? null} to={to} />;
}
