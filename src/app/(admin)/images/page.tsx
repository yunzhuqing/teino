import { ImagePlayground } from "@/components/image-playground";
import { parseUserImageKey } from "@/lib/gateway/image-storage";
import { parseFolderImageRefs } from "@/lib/image-upload";
import { getImagePlayground } from "@/lib/playground";

export default async function ImageStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[] }>;
}) {
  const [{ models, keys, isAdmin }, params] = await Promise.all([getImagePlayground(), searchParams]);
  const initialImageKeys = parseFolderImageRefs(params.ref).filter((key) => parseUserImageKey(key) !== null);
  return <ImagePlayground models={models} keys={keys} isAdmin={isAdmin} initialImageKeys={initialImageKeys} />;
}
