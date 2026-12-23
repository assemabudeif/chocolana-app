import type { Metadata } from "next";
import InfoPagesView from "@/components/storefront/InfoPagesView";

export const metadata: Metadata = {
  title: "عن شيكولانا",
  description: "تعرف على شيكولانا، متجر شوكولاتة وسناكس وهدايا في ملوي، المنيا.",
  alternates: { canonical: "/about" },
  robots: { index: true, follow: true },
};

export default function AboutPage() {
  return <InfoPagesView page="about" />;
}
