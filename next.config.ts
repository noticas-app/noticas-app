import type { NextConfig } from "next";

// Cabeceras de seguridad. La CSP permite solo el propio origen y el
// proyecto de Supabase (REST, Auth, Realtime y Storage firmado). Los únicos
// marcos permitidos son los reproductores de YouTube (sin cookies), Spotify y
// TikTok (player/v1), y solo se crean cuando la persona toca «Reproducir» en una
// notica. Los demás enlaces (Instagram, etc.) son tarjetas: nunca se incrustan.
const PLAYER_ORIGINS = ["https://www.youtube-nocookie.com", "https://open.spotify.com", "https://www.tiktok.com"];
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseHost = supabaseUrl ? new URL(supabaseUrl).host : "";
const isDev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  // Next.js necesita scripts inline para hidratar; 'unsafe-eval' solo en desarrollo.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${supabaseHost ? ` https://${supabaseHost}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${supabaseHost ? ` https://${supabaseHost} wss://${supabaseHost}` : ""}`,
  `frame-src ${PLAYER_ORIGINS.join(" ")}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

// Permisos que los reproductores necesitan, delegables solo a ellos. El resto
// de la política (cámara, micrófono, ubicación) sigue cerrada.
const playerFeatures = ["autoplay", "encrypted-media", "fullscreen", "picture-in-picture", "clipboard-write"]
  .map((f) => `${f}=(self ${PLAYER_ORIGINS.map((o) => `"${o}"`).join(" ")})`)
  .join(", ");

const nextConfig: NextConfig = {
  // Decisión: la app es 100 % privada y dinámica (todo depende de la
  // sesión), así que no usamos Cache Components ni prefetch parcial.
  cacheComponents: false,
  poweredByHeader: false,
  experimental: {
    // Foto (≤ 8 MB, ya reducida en el navegador) + dibujo.
    serverActions: { bodySizeLimit: "9mb" },
  },
  images: {
    // /_next/image no pide sesión y cada variante nueva (ancho × calidad × URL)
    // se transforma y se guarda, con cuota en el plan Hobby de Vercel. Por eso
    // solo hay lo que SongPreview usa: la portada de YouTube (92vw en móvil,
    // 36rem en escritorio, hasta 3x) y la de Spotify (112 px, hasta 3x), una
    // sola calidad y un caché largo (una portada casi nunca cambia).
    deviceSizes: [640, 828, 1200],
    imageSizes: [128, 256, 384],
    qualities: [75],
    minimumCacheTTL: 31 * 24 * 60 * 60,
    // Portadas de las canciones (oEmbed). Las pide el servidor de Next, no el
    // navegador: así la persona solo habla con nuestro origen. Misma lista que
    // THUMBNAIL_RULES en lib/song.ts (una prueba las mantiene alineadas).
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**", search: "" },
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi_webp/**", search: "" },
      { protocol: "https", hostname: "i.scdn.co", pathname: "/image/**", search: "" },
      { protocol: "https", hostname: "mosaic.scdn.co", pathname: "/**", search: "" },
      { protocol: "https", hostname: "**.spotifycdn.com", pathname: "/image/**", search: "" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: `camera=(), microphone=(), geolocation=(), interest-cohort=(), ${playerFeatures}` },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
