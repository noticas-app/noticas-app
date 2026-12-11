import { IconSeen, IconSent } from "@/components/icons";
import { receiptLabel, type Receipt } from "@/lib/receipts";

/**
 * Marca discreta para quien escribió: un visto (enviada) o dos en el color
 * de acento (vista). La discreción viene del tamaño y del trazo fino, no de
 * un contraste bajo: los dos colores son planos (sin opacidad) y pasan 3:1
 * sobre todos los papeles y el fondo (ink-meta ≥ 5:1, terracota-ink ≥ 4,5:1).
 * La hora exacta va solo en el título y en el texto para lectores de pantalla;
 * no usa color como única señal (cambia la forma) ni animación.
 */
export function ReadReceipt({ receipt, size = 14 }: { receipt: Receipt; size?: number }) {
  const label = receiptLabel(receipt);
  const seen = receipt.state === "seen";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-testid="read-receipt"
      data-state={receipt.state}
      className={`inline-flex shrink-0 items-center ${seen ? "text-terracota-ink" : "text-ink-meta"}`}
    >
      {seen ? <IconSeen size={size} /> : <IconSent size={size} />}
    </span>
  );
}
