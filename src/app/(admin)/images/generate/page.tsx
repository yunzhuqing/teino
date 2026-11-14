import { ImagePlayground } from "@/components/image-playground";
import { getImagePlayground } from "@/lib/playground";

export default async function ImageGeneratePage() {
  const { models, keys } = await getImagePlayground();
  return <ImagePlayground mode="generate" models={models} keys={keys} />;
}
