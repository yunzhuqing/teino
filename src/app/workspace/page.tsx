import { WorkspaceEntrance } from "@/components/workspace-entrance";
import { getMyWorkspaceEntrance } from "@/lib/console";

export default async function WorkspaceHomePage() {
  const { user, imageModels, recentImages, nextCursor } = await getMyWorkspaceEntrance(12);
  return (
    <WorkspaceEntrance
      userName={user.name}
      imageModels={imageModels}
      recentImages={recentImages}
      initialCursor={nextCursor}
    />
  );
}
