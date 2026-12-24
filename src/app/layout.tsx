import type { Metadata, Viewport } from "next";
import { El_Messiri, IBM_Plex_Sans_Arabic, Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import FloatingWhatsApp from "@/components/shared/FloatingWhatsApp";
import { siteName, siteUrl } from "@/lib/site-seo";

const arabicDisplay = El_Messiri({ subsets: ["arabic", "latin"], weight: ["500", "600", "700"], variable: "--font-ar-display-loaded", display: "swap" });
const arabicBody = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-ar-loaded", display: "swap" });
const englishDisplay = Playfair_Display({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-en-display-loaded", display: "swap" });
const englishBody = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-en-loaded", display: "swap" });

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
export const viewport: Viewport = { themeColor: "#F7D9E0", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl" suppressHydrationWarning className={[arabicDisplay.variable, arabicBody.variable, englishDisplay.variable, englishBody.variable].join(" ")}>
    <body>
      {children}
      <FloatingWhatsApp />
    </body>
  </html>;
}
