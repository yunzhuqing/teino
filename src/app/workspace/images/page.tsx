import { ImagePlayground } from "@/components/image-playground";
import { parseUserImageKey } from "@/lib/gateway/image-storage";
import { parseFolderImageRefs } from "@/lib/image-upload";
import { getImagePlayground } from "@/lib/playground";

function firstQuery(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim() : "";
}

export default async function ImageStudioPage({
  searchParams,
}: {
  searchParams: Promise<{
    ref?: string | string[];
    prompt?: string | string[];
    model?: string | string[];
    aspect_ratio?: string | string[];
    resolution?: string | string[];
  }>;
}) {
  const [{ models, keys }, params] = await Promise.all([getImagePlayground(), searchParams]);
  const initialImageKeys = parseFolderImageRefs(params.ref).filter((key) => parseUserImageKey(key) !== null);
  const initialPrompt = firstQuery(params.prompt).slice(0, 1000);
  const requestedModel = firstQuery(params.model);
  const initialModel = models.some((m) => m.name === requestedModel) ? requestedModel : undefined;
  const initialAspectRatio = firstQuery(params.aspect_ratio) || undefined;
  const initialResolution = firstQuery(params.resolution) || undefined;
  return (
    <ImagePlayground
      models={models}
      keys={keys}
      initialImageKeys={initialImageKeys}
      initialPrompt={initialPrompt}
      initialModel={initialModel}
      initialAspectRatio={initialAspectRatio}
      initialResolution={initialResolution}
    />
  );
}
