import { AppShell } from "@/components/app-shell";
import { requireUserPage } from "@/lib/auth";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUserPage();
  return (
    <AppShell variant="console" account={user.email ?? user.name}>
      {children}
    </AppShell>
  );
}
