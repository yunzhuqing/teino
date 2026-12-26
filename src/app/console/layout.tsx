import { AppShell } from "@/components/app-shell";
import { requireAdminPage } from "@/lib/auth";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage();
  return <AppShell variant="console">{children}</AppShell>;
}
