import { cookies } from "next/headers";
import { SidebarLayout, type NavVariant } from "@/components/sidebar";
import { SIDEBAR_COLLAPSED_COOKIE } from "@/lib/sidebar-cookie";

export async function AppShell({ variant, account, children }: { variant: NavVariant; account?: string; children: React.ReactNode }) {
  const collapsed = (await cookies()).get(SIDEBAR_COLLAPSED_COOKIE)?.value === "1";
  return (
    <SidebarLayout variant={variant} account={account} defaultCollapsed={collapsed}>
      {children}
    </SidebarLayout>
  );
}
