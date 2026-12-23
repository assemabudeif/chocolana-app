import type { Metadata } from "next";
import InfoPagesView from "@/components/storefront/InfoPagesView";

export const metadata: Metadata = {
  title: "الأسئلة الشائعة",
  description: "إجابات عن التسوق والطلب والاستلام وحساب العميل في شيكولانا، ملوي.",
  alternates: { canonical: "/faq" },
  robots: { index: true, follow: true },
};

export default function FaqPage() {
  return <InfoPagesView page="faq" />;
}
