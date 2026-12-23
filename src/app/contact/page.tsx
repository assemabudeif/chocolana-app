import type { Metadata } from "next";
import InfoPagesView from "@/components/storefront/InfoPagesView";

export const metadata: Metadata = {
  title: "تواصل مع شيكولانا",
  description: "تواصل مع شيكولانا في ملوي، المنيا، عبر صفحتها الرسمية على فيسبوك.",
  alternates: { canonical: "/contact" },
  robots: { index: true, follow: true },
};

export default function ContactPage() {
  return <InfoPagesView page="contact" />;
}
