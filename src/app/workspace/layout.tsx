import { AppShell } from "@/components/app-shell";
import { requireUserPage } from "@/lib/auth";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUserPage();
  return (
    <AppShell variant="workspace" account={user.email ?? user.name}>
      {children}
    </AppShell>
  );
}
