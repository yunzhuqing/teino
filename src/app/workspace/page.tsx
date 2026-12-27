import { WorkspaceEntrance } from "@/components/workspace-entrance";
import { getMyWorkspaceEntrance } from "@/lib/console";

export default async function WorkspaceHomePage() {
  const { user, balance, imageModels, recentImages, hasMoreImages } = await getMyWorkspaceEntrance(12);
  return (
    <WorkspaceEntrance
      userName={user.name}
      balance={balance}
      imageModels={imageModels}
      recentImages={recentImages}
      hasMoreImages={hasMoreImages}
    />
  );
}
