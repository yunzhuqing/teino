import { handleImageRequest } from "@/lib/gateway/images";

export const maxDuration = 300;

export function POST(req: Request) {
  return handleImageRequest(req, "generations");
}
