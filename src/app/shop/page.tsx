import type { Metadata } from "next";
import Storefront from "@/components/storefront/Storefront";

export const metadata: Metadata = {
  title: "المتجر",
  robots: { index: false, follow: false },
};

export default function ShopPage() {
  return <Storefront mode="shop" />;
}
