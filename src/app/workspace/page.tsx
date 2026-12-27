import { WorkspaceEntrance } from "@/components/workspace-entrance";
import { getMyWorkspaceEntrance } from "@/lib/console";

export default async function WorkspaceHomePage() {
  const { user, imageModels, recentImages } = await getMyWorkspaceEntrance(1);
  return (
    <WorkspaceEntrance
      userName={user.name}
      imageModels={imageModels}
      latestImage={recentImages[0] ?? null}
    />
  );
}
