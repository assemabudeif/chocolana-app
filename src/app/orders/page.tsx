import type { Metadata } from "next";
import OrdersShell from "@/components/storefront/OrdersShell";

export const metadata: Metadata = {
  title: "طلباتي",
  robots: { index: false, follow: false },
};

export default function OrdersPage() {
  return <OrdersShell />;
}
