import { Clapperboard } from "lucide-react";
import { ComingSoon } from "@/components/ui";

export default function VideoGeneratePage() {
  return <ComingSoon title="视频生成" description="用文字描述或参考图片生成视频" icon={<Clapperboard className="size-5" />} />;
}
