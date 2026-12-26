import { ImageFolder } from "@/components/image-folder";
import { requireUser } from "@/lib/auth";
import { listUserImages } from "@/lib/gateway/image-storage";

export default async function WorkspaceImageFolderPage() {
  const user = await requireUser();
  const folder = await listUserImages({ userId: user.id, limit: 24 });
  return (
    <ImageFolder
      initialItems={folder.items}
      initialCursor={folder.nextCursor}
      storageAvailable={folder.storageAvailable}
      isAdmin={false}
    />
  );
}
