import { ImagePlayground } from "@/components/image-playground";
import { getImagePlayground } from "@/lib/playground";

export default async function ImageStudioPage() {
  const { models, keys, isAdmin } = await getImagePlayground();
  return <ImagePlayground models={models} keys={keys} isAdmin={isAdmin} />;
}
