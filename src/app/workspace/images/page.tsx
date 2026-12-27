import { ImagePlayground } from "@/components/image-playground";
import { parseUserImageKey } from "@/lib/gateway/image-storage";
import { parseFolderImageRefs } from "@/lib/image-upload";
import { getImagePlayground } from "@/lib/playground";

export default async function ImageStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[]; prompt?: string | string[] }>;
}) {
  const [{ models, keys }, params] = await Promise.all([getImagePlayground(), searchParams]);
  const initialImageKeys = parseFolderImageRefs(params.ref).filter((key) => parseUserImageKey(key) !== null);
  const rawPrompt = Array.isArray(params.prompt) ? params.prompt[0] : params.prompt;
  const initialPrompt = typeof rawPrompt === "string" ? rawPrompt.trim().slice(0, 1000) : "";
  return <ImagePlayground models={models} keys={keys} initialImageKeys={initialImageKeys} initialPrompt={initialPrompt} />;
}
