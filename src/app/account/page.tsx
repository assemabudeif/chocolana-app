import type { Metadata } from "next";
import AccountPortal from "@/components/account/AccountPortal";

export const metadata: Metadata = {
  title: "حسابي | Account",
  description: "حساب العميل وعناوين التوصيل في شيكولانا. Chocolana customer account and Mallawi addresses.",
};

export default function AccountPage() {
  return <AccountPortal />;
}
