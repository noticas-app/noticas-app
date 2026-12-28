/**
 * The finger drawing of the composer: vector strokes on a fixed 4:5 sheet, so
 * nothing depends on the size or density of the screen. It is rotated, resized
 * and exported from the same numbers.
 */
export const SHEET_WIDTH = 1000;
export const SHEET_HEIGHT = 1250;
export const SHEET_COLOR = "#fffdf7";

export const DRAW_INKS = [
  { color: "#37332f", label: "Grafito" },
  { color: "#2b4a78", label: "Azul" },
  { color: "#2e7d4f", label: "Verde" },
  { color: "#d1537e", label: "Rosa" },
  { color: "#b4432f", label: "Rojo" },
] as const;

/** Thickness in sheet units. */
export const DRAW_WIDTHS = [
  { width: 6, label: "Fino" },
  { width: 14, label: "Medio" },
  { width: 30, label: "Grueso" },
] as const;

/** `points` is a flat list: x1, y1, x2, y2… */
export type Stroke = { color: string; width: number; points: number[] };

function isStroke(value: unknown): value is Stroke {
  const s = value as Partial<Stroke> | null;
  return !!s && DRAW_INKS.some((i) => i.color === s.color) && DRAW_WIDTHS.some((w) => w.width === s.width)
    && Array.isArray(s.points) && s.points.length >= 2 && s.points.length % 2 === 0 && s.points.every((n) => Number.isFinite(n));
}

/** Strokes kept on this device. Anything unreadable counts as no drawing. */
export function parseStrokes(raw: string | null): Stroke[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter(isStroke) : [];
  } catch {
    return [];
  }
}

/** Paints one stroke in sheet units (the context is already scaled). */
export function paintStroke(ctx: CanvasRenderingContext2D, { color, width, points: p }: Stroke) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (p.length === 2) {
    ctx.arc(p[0], p[1], width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(p[0], p[1]);
  // Curves through the midpoints: a finger draws smoother than its samples.
  for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  ctx.stroke();
}

export function paintSheet(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  ctx.fillStyle = SHEET_COLOR;
  ctx.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  for (const stroke of strokes) paintStroke(ctx, stroke);
}

/**
 * The finished drawing, always the same size whatever the screen: a PNG of
 * 1000 × 1250 stays well under the upload limit. Browser only.
 */
export function sheetToPng(strokes: Stroke[]): string {
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  paintSheet(canvas.getContext("2d")!, strokes);
  return canvas.toDataURL("image/png");
}
