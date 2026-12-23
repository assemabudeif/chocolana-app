import type { Metadata } from "next";
import CartPageView from "@/components/storefront/CartPageView";

export const metadata: Metadata = {
  title: "سلة التسوق",
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return <CartPageView />;
}
