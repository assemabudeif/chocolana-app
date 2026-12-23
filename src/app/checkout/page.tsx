import type { Metadata } from "next";
import CheckoutPageView from "@/components/storefront/CheckoutPageView";

export const metadata: Metadata = {
  title: "إتمام الطلب",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return <CheckoutPageView />;
}
