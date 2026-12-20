import { serveImageResult } from "@/lib/gateway/image-storage";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return serveImageResult(id);
}
