import type { Metadata } from "next";
import { privatePageRobots } from "@/lib/site-seo";
export const metadata: Metadata = {
  title: "إدارة المتجر",
  description: "صفحة خاصة بإدارة شيكولانا.",
  robots: privatePageRobots,
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
