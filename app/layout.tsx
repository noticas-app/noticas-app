import type { Metadata, Viewport } from "next";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/figtree";
import "@fontsource/kalam/400.css";
import "@fontsource/kalam/700.css";
import "./globals.css";
import { cookies } from "next/headers";
import { ServiceWorker } from "@/components/ServiceWorker";
import { SensoryRoot } from "@/components/Sensory";
import { ambientAt, parseSensory, SENSORY_COOKIE } from "@/lib/sensory";

export const metadata: Metadata = {
  title: { default: "Noticas", template: "%s · Noticas" },
  description: "Un poquito de nosotros.",
  applicationName: "Noticas",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/favicon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Noticas", statusBarStyle: "default" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  themeColor: "#f7f4ed",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // En Android el teclado encoge la página en vez de taparla.
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const prefs = parseSensory((await cookies()).get(SENSORY_COOKIE)?.value);
  return (
    <html
      lang="es-CO"
      data-ambient={prefs.ambient ? ambientAt() : undefined}
      data-decor={prefs.decor ? undefined : "off"}
      data-motion={prefs.motion === "calma" ? "calma" : undefined}
      data-sound={prefs.sound ? "on" : "off"}
      data-haptics={prefs.haptics ? "on" : "off"}
      suppressHydrationWarning
    >
      <body>
        <SensoryRoot calm={prefs.motion === "calma"} ambient={prefs.ambient}>
          {children}
        </SensoryRoot>
        <ServiceWorker />
      </body>
    </html>
  );
}
