import type { CSSProperties } from "react";
import { ArrowDown, Bot, Clapperboard, ImagePlus, LayoutTemplate, Network, Table2 } from "lucide-react";
import { ButterflyParticleHero } from "@/components/butterfly-particle-hero";
import { StudioShowcaseVisual } from "@/components/studio-showcase-visual";
import { LoginForm } from "./login-form";

const CAPABILITIES = [
  { icon: Network, title: "AI 网关", desc: "多协议互转、标签隔离、优先级分层与自动故障转移" },
  { icon: ImagePlus, title: "图片创作", desc: "文生图、多图参考编辑与 1K–8K 多画幅高精度生成" },
  { icon: Clapperboard, title: "视频生成", desc: "分镜脚本与参考图驱动的多镜头动态视频合成" },
  { icon: LayoutTemplate, title: "页面生成", desc: "自然语言生成响应式交互网页、着陆页与组件系统" },
  { icon: Table2, title: "表格生成", desc: "自动生成结构化数据表、公式计算与可视化分析视图" },
  { icon: Bot, title: "Agent 智能体", desc: "自主规划、工具调用、多步骤执行与结果自动交付" },
] as const;

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#09090b] text-stone-100">
      {/* 全屏黑曜石冰晶蝶翼 × 粒子碎裂重组 Hero（致敬 Ice Fracture Hero 构图） */}
      <section className="relative isolate flex min-h-[96svh] w-full flex-col justify-between overflow-hidden bg-[#09090b]">
        {/* 极克制工作室径向暗场光晕 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-20 bg-[radial-gradient(62%_52%_at_50%_38%,rgba(34,38,40,0.78)_0%,rgba(13,15,16,0.92)_58%,#09090b_100%)]"
        />

        {/* 顶部极简三段式导航栏 */}
        <header className="relative z-30 mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-6 sm:px-8">
          <a href="#" className="inline-flex items-center gap-2.5 text-stone-100 transition hover:opacity-90">
            <span className="flex size-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06]">
              <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="1.7" aria-hidden>
                <path d="M12 12C9.5 6.5 4.5 5 3.5 8.5c-.8 2.8 1.5 5.2 4.5 5.5-2.2.8-3.2 3-1.8 4.8 1.4 1.8 4.4.4 5.8-3.8 1.4 4.2 4.4 5.6 5.8 3.8 1.4-1.8.4-4-1.8-4.8 3-.3 5.3-2.7 4.5-5.5C19.5 5 14.5 6.5 12 12Z" />
              </svg>
            </span>
            <span className="font-display text-xs font-semibold tracking-[0.22em] text-stone-100 uppercase">TEINO</span>
          </a>

          <nav aria-label="平台能力" className="hidden items-center gap-7 text-xs text-stone-400 md:flex">
            <a href="#capabilities" className="transition hover:text-stone-100">
              AI 网关
            </a>
            <a href="#capabilities" className="transition hover:text-stone-100">
              图片 · 视频
            </a>
            <a href="#capabilities" className="transition hover:text-stone-100">
              页面 · 表格
            </a>
            <a href="#capabilities" className="transition hover:text-stone-100">
              Agent
            </a>
          </nav>

          <a
            href="#workspace-login"
            className="text-xs font-medium text-stone-300 transition hover:text-white"
          >
            登录工作台
          </a>
        </header>

        {/* 前景 3D 冰晶蝶翼 + 粒子碎裂画布（覆盖于大标题第一行之前，营造光学折射景深） */}
        <div className="pointer-events-none absolute inset-0 z-20">
          <ButterflyParticleHero />
        </div>

        {/* 中央巨幅海报级排版与双胶囊按钮 */}
        <div className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-end px-5 pb-16 pt-44 text-center sm:px-8 sm:pb-20 sm:pt-56">
          <h1 className="relative z-10 font-display text-[clamp(2.5rem,7.2vw,5.4rem)] leading-[1.06] font-semibold tracking-[-0.035em] text-[#ecece8] select-none">
            <span className="block">一念破界，</span>
            <span className="block">万象皆可生成。</span>
          </h1>

          <p className="relative z-30 mx-auto mt-6 max-w-md text-xs leading-relaxed text-stone-400 sm:text-sm">
            集多供应商 AI 网关与图片、视频、页面、表格、Agent 创作于一体。
            <br className="hidden sm:inline" />
            点击画布可即时触发冰晶蝶翼碎裂与粒子重组。
          </p>

          <div className="relative z-30 mt-7 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#workspace-login"
              className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#f4f1ea] px-6 py-2.5 text-xs font-semibold text-[#09090b] shadow-[0_10px_30px_-10px_rgba(255,255,255,0.4)] transition duration-200 hover:-translate-y-px hover:bg-white sm:text-sm"
            >
              登录工作台
            </a>
            <a
              href="#capabilities"
              className="inline-flex cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-6 py-2.5 text-xs font-medium text-stone-200 backdrop-blur-md transition duration-200 hover:border-white/30 hover:bg-white/[0.09] hover:text-white sm:text-sm"
            >
              探索能力矩阵
            </a>
          </div>
        </div>

        {/* 底部 SCROLL 微标 */}
        <a
          href="#capabilities"
          className="relative z-30 mx-auto mb-5 flex flex-col items-center gap-2 text-[10px] tracking-[0.26em] text-stone-500 uppercase transition hover:text-stone-300"
        >
          <span>SCROLL</span>
          <span className="h-6 w-px bg-gradient-to-b from-stone-400/75 to-transparent" />
        </a>
      </section>

      {/* 下半屏 1：全模态六大能力动态交互演示 */}
      <section id="capabilities" className="relative border-t border-white/8 bg-[#0c0e0e] py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="mb-10 flex flex-col items-start justify-between gap-4 md:flex-row md:items-end">
            <div>
              <div className="font-mono text-[11px] font-medium tracking-[0.2em] text-teal-400 uppercase">
                MULTIMODAL STUDIO &amp; GATEWAY
              </div>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-stone-100 sm:text-3xl">
                一个引擎，驱动六大 AI 能力
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-stone-400">
              底层以高可用多模型网关统一路由和计费，上层开箱即用图片、视频、页面、表格与 Agent 创作工作台。
            </p>
          </div>

          <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
            <div className="min-w-0">
              <StudioShowcaseVisual defaultTab="images" autoCycle />
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {CAPABILITIES.map(({ icon: Icon, title, desc }, idx) => (
                <div
                  key={title}
                  className="animate-rise group rounded-2xl border border-white/8 bg-white/[0.03] p-4 transition duration-200 hover:border-teal-400/30 hover:bg-white/[0.055]"
                  style={{ "--stagger": idx } as CSSProperties}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-teal-500/12 text-teal-300 ring-1 ring-teal-400/20">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-stone-100">{title}</div>
                      <p className="mt-0.5 text-xs leading-relaxed text-stone-400">{desc}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 下半屏 2：暖矿石象牙登录工作台入口（无缝衔接到登录后的暖色工作空间） */}
      <section
        id="workspace-login"
        className="relative border-t border-white/8 bg-gradient-to-b from-[#111515] via-[#151a19] to-[#0b0d0d] py-20 sm:py-24"
      >
        <div className="mx-auto grid max-w-5xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
          <div className="min-w-0 space-y-4">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.2em] text-amber-300/90 uppercase">
              <ArrowDown className="size-3.5" />
              TEINO WORKSPACE
            </div>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-stone-100">
              进入你的 AI 创作与控制台
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-stone-400">
              登录后即可管理个人 API Keys、查看可用模型与实时价格、分析 token 费用明细，并直接开启图片、视频、页面、表格与 Agent 创作。
            </p>
            <div className="flex flex-wrap gap-2 pt-2 font-mono text-[11px] text-stone-400">
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">OpenAI · Anthropic · Gemini</span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">Images · Videos · Pages · Sheets · Agent</span>
            </div>
          </div>

          <div className="glass-strong w-full min-w-0 p-7 text-stone-900 sm:p-8">
            <div className="mb-6 space-y-1">
              <div className="font-mono text-[11px] font-medium tracking-wider text-teal-700 uppercase">Sign In</div>
              <h3 className="font-display text-xl font-semibold tracking-tight text-stone-950">登录工作台</h3>
              <p className="text-xs text-stone-500">使用已分配的邮箱和密码进入系统</p>
            </div>
            <LoginForm next={next ?? ""} />
          </div>
        </div>
      </section>
    </div>
  );
}
