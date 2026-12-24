import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import FloatingWhatsApp from "@/components/shared/FloatingWhatsApp";
import { ToastProvider } from "@/components/shared/ToastProvider";
import { siteName, siteUrl } from "@/lib/site-seo";

const arabicDisplay = localFont({
  src: [
    { path: "./fonts/el-messiri-arabic-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/el-messiri-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/el-messiri-arabic-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/el-messiri-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/el-messiri-arabic-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./fonts/el-messiri-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-ar-display-loaded",
  display: "swap",
});

const arabicBody = localFont({
  src: [
    { path: "./fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-arabic-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./fonts/ibm-plex-sans-arabic-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-ar-loaded",
  display: "swap",
});

const englishDisplay = localFont({
  src: [
    { path: "./fonts/playfair-display-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/playfair-display-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-en-display-loaded",
  display: "swap",
});

const englishBody = localFont({
  src: [
    { path: "./fonts/plus-jakarta-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-en-loaded",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: siteName, template: "%s | Chocolana" },
  description: "شيكولانا، متجر الشوكولاتة والهدايا في ملوي. Chocolana chocolate & gift store in Mallawi.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/img/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/img/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};
export const viewport: Viewport = { themeColor: "#F9D3DB", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl" suppressHydrationWarning className={[arabicDisplay.variable, arabicBody.variable, englishDisplay.variable, englishBody.variable].join(" ")}>
    <body>
      <ToastProvider>
        {children}
        <FloatingWhatsApp />
      </ToastProvider>
    </body>
  </html>;
}
