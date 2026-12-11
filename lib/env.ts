export const supabaseConfig = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

/**
 * Modo vista previa: datos de ejemplo en memoria para desarrollo y QA
 * visual. Solo se activa con NOTICAS_PREVIEW=1, sin Supabase configurado
 * y nunca en un despliegue de producción de Vercel.
 */
export function isPreviewMode(): boolean {
  return (
    process.env.NOTICAS_PREVIEW === "1" &&
    !supabaseConfig.url &&
    process.env.VERCEL_ENV !== "production"
  );
}

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseConfig.url && supabaseConfig.anonKey);
}
