import type { Metadata } from "next";
import AccountPortal from "@/components/account/AccountPortal";
import { privatePageRobots } from "@/lib/site-seo";

export const metadata: Metadata = {
  title: "حسابي | Account",
  robots: privatePageRobots,
  description: "حساب العميل وعناوين التوصيل في شيكولانا. Chocolana customer account and Mallawi addresses.",
};

export default function AccountPage() {
  return <AccountPortal />;
}
