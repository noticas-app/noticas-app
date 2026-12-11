import { redirect } from "next/navigation";

/** Ruta anterior al registro abierto: quien no tiene espacio ahora empieza en /empezar. */
export default function NoAccessPage() {
  redirect("/empezar");
}
