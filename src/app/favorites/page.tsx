import type { Metadata } from "next";
import FavoritesShell from "@/components/storefront/FavoritesShell";

export const metadata: Metadata = {
  title: "المفضلة",
  robots: { index: false, follow: false },
};

export default function FavoritesPage() {
  return <FavoritesShell />;
}
