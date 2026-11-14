import { ImagePlayground } from "@/components/image-playground";
import { getImagePlayground } from "@/lib/playground";

export default async function ImageEditPage() {
  const { models, keys } = await getImagePlayground();
  return <ImagePlayground mode="edit" models={models} keys={keys} />;
}
