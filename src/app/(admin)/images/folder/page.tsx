import { asc } from "drizzle-orm";
import { cookies } from "next/headers";
import { ImageFolder } from "@/components/image-folder";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { ADMIN_IMAGE_OWNER_ID, listUserImages } from "@/lib/gateway/image-storage";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

export default async function ImageFolderPage() {
  const session = await verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) {
    return <ImageFolder initialItems={[]} initialCursor={null} storageAvailable={false} isAdmin={false} />;
  }

  if (session.role === "admin") {
    const [folder, userRows] = await Promise.all([
      listUserImages({ limit: 24 }),
      db.select({ id: users.id, name: users.name }).from(users).orderBy(asc(users.name)),
    ]);
    return (
      <ImageFolder
        initialItems={folder.items}
        initialCursor={folder.nextCursor}
        storageAvailable={folder.storageAvailable}
        isAdmin={true}
        users={[{ id: ADMIN_IMAGE_OWNER_ID, name: "管理员" }, ...userRows]}
      />
    );
  }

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
