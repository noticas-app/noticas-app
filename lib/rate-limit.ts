import "server-only";

// Límite en memoria por instancia (ventana deslizante). Es una segunda
// barrera: los límites fuertes viven en la base de datos (triggers) y en
// Supabase Auth (envío de códigos). En serverless cada instancia tiene su
// propia memoria; documentado en SECURITY.md.
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear();
  return true;
}
