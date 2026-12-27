import { WorkspaceEntrance } from "@/components/workspace-entrance";
import { getMyWorkspaceEntrance } from "@/lib/console";

export default async function WorkspaceHomePage() {
  const { user, balance, recentImages } = await getMyWorkspaceEntrance(12);
  return <WorkspaceEntrance userName={user.name} balance={balance} recentImages={recentImages} />;
}
