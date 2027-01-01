import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Arabic } from "next/font/google";
import Script from "next/script";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { LanguageProvider } from "@/providers/LanguageProvider";
import { PomodoroProvider } from "@/providers/PomodoroProvider"; // 👈 استيراد بومودورو
import { TooltipProvider } from "@/components/ui/Tooltip";
import { ToastProvider } from "@/components/ui/Toast";
import { PushClientFallbackProvider } from "@/providers/PushClientFallbackProvider";
import { AdminPaymentChime } from "@/components/pwa/AdminPaymentChime";
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration";
import { TroubleWatch } from "@/components/pwa/TroubleWatch";
import { SecurityGuard } from "@/components/security/SecurityGuard";
import { SplashScreen } from "@/components/layout/SplashScreen";
import { PERF_TIER_SCRIPT } from "@/lib/perf-tier";
import { STORAGE_SHIM_SCRIPT } from "@/lib/storage-shim";
import { TRANSLATION_GUARD_SCRIPT } from "@/lib/translation-guard";
import { EARLY_TROUBLE_SCRIPT } from "@/lib/trouble-early";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
// The Copilots' Arabic and Darija — replies, bubbles, composer (app/copilot-calm.css): fetched only when Arabic text is on screen.
const arabic = Noto_Sans_Arabic({ subsets: ["arabic"], display: "swap", preload: false, variable: "--font-arabic" });

/** Shown with a link to MedArt (WhatsApp, Messenger, Telegram…). Cropped to a square by some: what matters is in the middle. */
const SHARE_IMAGE = {
  url: "https://www.medartai.com/images/brand/share-1200x630.jpg",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "MedArt AI — Transforme tes cours. Domine tes examens.",
};

export const metadata: Metadata = {
  title: "Med Art AI — Réussis tes études de santé en Algérie",
  description:
    "Transforme tes cours de Médecine, Pharmacie et Chirurgie Dentaire en explications détaillées, résumés, pièges, mnémotechniques, cas cliniques et QCMs grâce à l'IA.",
  manifest: "/manifest.json",
  // Generated from public/logo.png's emblem (the wordmark is unreadable at
  // icon sizes):
  //  - favicon.ico (16/32/48) + a 192px PNG: transparent, square, multiples
  //    of 48px at stable crawlable URLs — what Google Search requires to show
  //    the favicon instead of the generic globe.
  //  - apple-touch-icon: iOS ignores the manifest and fills transparency
  //    with black, so it gets its own opaque, full-bleed 180px icon.
  // The previous icon-192/512.png had a solid white square baked in.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  // No title nor description here: each page's own ones are used.
  openGraph: { type: "website", siteName: "MedArt AI", locale: "fr_DZ", images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", images: [SHARE_IMAGE] },
};

// interactiveWidget: "resizes-content" makes Android Chrome shrink the layout
// viewport (and therefore h-dvh) when the on-screen keyboard opens, instead
// of leaving it full-height under a keyboard that just overlaps the bottom of
// the page. iOS Safari ignores this property — pages with a fixed action bar
// near a text input still need their own visualViewport listener as a
// fallback there (see e.g. the Notes and Assistant pages).
// viewportFit "cover" is what makes every env(safe-area-inset-*) in this app
// non-zero on iOS — without it they all silently resolve to 0.
// Two fingers enlarge any page, up to 5x (never below 1x): small text must
// stay within reach of every eye. Nothing zooms by accident: double-tap does
// nothing (touch-action, app/globals.css), and on iOS a field being typed in
// is not zoomed into (IOS_FIELD_ZOOM_SCRIPT below).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

/**
 * Supabase's origin. The browser talks to it straight away on most pages
 * (session check, then files), and on a slow connection opening that
 * connection — DNS, TCP, TLS — costs several round trips before the first
 * byte; preconnecting starts it while the page itself still loads.
 */
const SUPABASE_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return null;
  }
})();

/**
 * An inline script at the end of <head>. It does nothing itself: its place is what counts. The browser may not run it
 * before the stylesheets above it have arrived, so it doesn't open <body> before then either — and until <body> opens,
 * Chrome holds back the scripts, which can wait, and leaves the connection to the stylesheet, which the first display
 * depends on. Without it, some twenty script files shared a phone's bandwidth with that stylesheet: on a slow 4G
 * connection the first visit stayed blank for one to two seconds longer. Nothing starts later because of it: the first
 * inline script of <body> already waited for the stylesheets.
 */
const STYLES_FIRST_SCRIPT = "/* stylesheets first */";

/**
 * iOS zooms by itself into a field whose text is under 16 px, and stays there. A maximum scale of 1 stops that, and only
 * that: two fingers still enlarge the page in Safari whatever the page says, where other browsers would refuse them.
 * Hence the two values. Looked at again on every touch: moving to another page puts a new <meta> in place.
 */
const IOS_FIELD_ZOOM_SCRIPT = `(function () {
  try {
    if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
    var hold = function () {
      var meta = document.querySelector('meta[name="viewport"]');
      if (meta && meta.content.indexOf("maximum-scale=5") !== -1) meta.content = meta.content.replace("maximum-scale=5", "maximum-scale=1");
    };
    hold();
    document.addEventListener("touchstart", hold, { capture: true, passive: true });
  } catch (e) {}
})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // data-release: the version this page was loaded with, given with an error report (lib/trouble-report.ts).
    <html lang="fr" data-release={process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7)} suppressHydrationWarning>
      <head>
        {SUPABASE_ORIGIN && (
          <>
            {/* crossOrigin "anonymous": supabase-js's requests are CORS without credentials, and use that connection pool. */}
            <link rel="preconnect" href={SUPABASE_ORIGIN} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={SUPABASE_ORIGIN} />
          </>
        )}
        <script dangerouslySetInnerHTML={{ __html: EARLY_TROUBLE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: STYLES_FIRST_SCRIPT }} />
      </head>
      <body className={`${inter.variable} ${arabic.variable} font-sans antialiased`}>
        {/* Blocked, disabled or full localStorage/sessionStorage can't crash the app (lib/storage-shim.ts). First, before any app code. */}
        <Script id="medart-storage-shim" strategy="beforeInteractive">
          {STORAGE_SHIM_SCRIPT}
        </Script>
        {/* A page translated by the browser (Google Translate, Safari) can't crash React into the error screen (lib/translation-guard.ts). */}
        <Script id="medart-translation-guard" strategy="beforeInteractive">
          {TRANSLATION_GUARD_SCRIPT}
        </Script>
        <Script id="medart-ios-field-zoom" strategy="beforeInteractive">
          {IOS_FIELD_ZOOM_SCRIPT}
        </Script>
        {/* Low-end devices get <html data-perf="lite"> before first paint (lib/perf-tier.ts). */}
        <Script id="medart-perf-tier" strategy="beforeInteractive">
          {PERF_TIER_SCRIPT}
        </Script>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <LanguageProvider>
            <PomodoroProvider> {/* 👈 إحاطة التطبيق بالبومودورو لضمان استمراريته في الخلفية */}
              <TooltipProvider delayDuration={200}>
                <ToastProvider>
                  <TroubleWatch />
                  <ServiceWorkerRegistration />
                  <AdminPaymentChime />
                  <PushClientFallbackProvider>
                    <SecurityGuard>{children}</SecurityGuard>
                  </PushClientFallbackProvider>
                </ToastProvider>
              </TooltipProvider>
            </PomodoroProvider>
          </LanguageProvider>
        </ThemeProvider>
        <SplashScreen />
      </body>
    </html>
  );
}