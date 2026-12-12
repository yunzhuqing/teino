import { handleGeminiRoute } from "@/lib/gateway/gemini-route";

export const maxDuration = 300;

export async function POST(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await context.params;
  return handleGeminiRoute(req, slug);
}
