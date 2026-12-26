"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode, type SyntheticEvent } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Boxes,
  ChevronsLeft,
  Clapperboard,
  Coins,
  FolderOpen,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Server,
  Sparkles,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import { logout } from "@/lib/actions/auth";
import { SIDEBAR_COLLAPSED_COOKIE } from "@/lib/sidebar-cookie";

/** soon：入口已预留、功能尚未上线 */
type NavItem = { href: string; label: string; icon: LucideIcon; soon?: boolean };
type NavGroup = { title: string; items: NavItem[] };

/** 图片、视频入口在管理端与控制台共用同一套页面，只是路径前缀不同 */
function mediaGroups(prefix: string): NavGroup[] {
  return [
    {
      title: "图片",
      items: [
        { href: `${prefix}/images`, label: "图片创作", icon: ImagePlus },
        { href: `${prefix}/images/folder`, label: "图片文件夹", icon: FolderOpen },
      ],
    },
    {
      title: "视频",
      items: [{ href: `${prefix}/videos/generate`, label: "视频生成", icon: Clapperboard, soon: true }],
    },
  ];
}

const NAVS: Record<"admin" | "console", { home: string; subtitle: string; groups: NavGroup[] }> = {
  admin: {
    home: "/",
    subtitle: "管理后台",
    groups: [
      {
        title: "AI 网关",
        items: [
          { href: "/", label: "概览", icon: LayoutDashboard },
          { href: "/providers", label: "供应商与模型", icon: Server },
          { href: "/users", label: "用户", icon: Users },
          { href: "/keys", label: "API Keys", icon: KeyRound },
          { href: "/billing", label: "计费", icon: Coins },
          { href: "/tags", label: "标签", icon: Tags },
          { href: "/logs", label: "请求日志", icon: Activity },
          { href: "/docs", label: "接入文档", icon: BookOpen },
        ],
      },
      ...mediaGroups(""),
    ],
  },
  console: {
    home: "/console",
    subtitle: "开发者控制台",
    groups: [
      {
        title: "AI 网关",
        items: [
          { href: "/console", label: "用量", icon: LayoutDashboard },
          { href: "/console/keys", label: "API Keys", icon: KeyRound },
          { href: "/console/models", label: "模型", icon: Boxes },
          { href: "/console/logs", label: "请求明细", icon: Activity },
          { href: "/console/docs", label: "接入文档", icon: BookOpen },
        ],
      },
      ...mediaGroups("/console"),
    ],
  },
};

export type NavVariant = keyof typeof NAVS;

const WIDTH = { expanded: 240, collapsed: 72 };
/** 侧边栏宽度与内容区平移共用时长和缓动，两者的边缘才能贴着一起移动 */
const DURATION = 320;
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
/** 带一点回弹，用于高亮块和提示在菜单项之间滑动 */
const SPRING = "cubic-bezier(0.34, 1.36, 0.64, 1)";

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function matchesHref(href: string, home: string, pathname: string) {
  if (href === home) return pathname === home;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function findActiveHref(items: readonly NavItem[], home: string, pathname: string) {
  let best: string | undefined;
  for (const item of items) {
    if (matchesHref(item.href, home, pathname) && (!best || item.href.length > best.length)) {
      best = item.href;
    }
  }
  return best;
}

/** 让一个浮层滑到目标位置；浮层原本不可见时直接出现在目标处，不从上次的位置飞过来 */
function glide(el: HTMLElement, transform: string) {
  const visible = el.dataset.visible === "1";
  el.style.transition = visible ? `transform 260ms ${SPRING}, opacity 150ms` : "opacity 150ms";
  el.style.transform = transform;
  el.style.opacity = "1";
  el.dataset.visible = "1";
}

function fadeOut(el: HTMLElement | null) {
  if (!el) return;
  el.style.opacity = "0";
  el.dataset.visible = "";
}

/** 焦点仍在容器内时不收起浮层，否则用 Tab 在菜单项间移动会一闪一闪 */
function leftContainer(e: FocusEvent) {
  return !e.currentTarget.contains(e.relatedTarget as Node | null);
}

/**
 * 侧边栏 + 内容区。
 * 动画只动 transform / opacity；唯一的尺寸变化是脱离文档流的侧边栏面板宽度，只重排面板自身。
 * 内容区在切换时只重排一次，再用 FLIP 从旧位置滑到新位置，不会逐帧重排整页。
 */
export function SidebarLayout({ variant, account, defaultCollapsed, children }: { variant: NavVariant; account?: string; defaultCollapsed: boolean; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const mainRef = useRef<HTMLElement>(null);
  const mainLeft = useRef<number | null>(null);

  function toggle() {
    const main = mainRef.current;
    if (main) {
      // 先记下当前视觉位置再取消进行中的动画，连续快速切换时从当前位置接着滑
      mainLeft.current = main.getBoundingClientRect().left;
      main.getAnimations().forEach((a) => a.cancel());
    }
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COLLAPSED_COOKIE}=${next ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
  }

  useLayoutEffect(() => {
    const main = mainRef.current;
    const first = mainLeft.current;
    mainLeft.current = null;
    if (!main || first === null || reducedMotion()) return;
    const dx = first - main.getBoundingClientRect().left;
    if (dx) main.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: DURATION, easing: EASE_OUT });
  }, [collapsed]);

  return (
    // overflow-x-clip：收起时内容区从右侧滑入，不能撑出横向滚动条；clip 不会像 hidden 那样让 sticky 失效
    <div className="flex gap-6 overflow-x-clip p-4">
      <Sidebar variant={variant} account={account} collapsed={collapsed} onToggle={toggle} />
      <main ref={mainRef} className="min-w-0 flex-1 py-2 md:py-4">
        <MobileNav variant={variant} />
        {children}
      </main>
    </div>
  );
}

function Sidebar({ variant, account, collapsed, onToggle }: { variant: NavVariant; account?: string; collapsed: boolean; onToggle: () => void }) {
  const pathname = usePathname();
  const nav = NAVS[variant];
  const navRef = useRef<HTMLElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pillTop = useRef<number | null>(null);

  // 点击后立即把高亮移到目标项，不等新页面数据返回；路径一变就以真实路径为准
  const [clicked, setClicked] = useState<{ href: string; from: string } | null>(null);
  const items = nav.groups.flatMap((g) => g.items);
  const activeHref = clicked?.from === pathname ? clicked.href : findActiveHref(items, nav.home, pathname);

  // 高亮块 FLIP：新的高亮块从上一个位置滑过来
  useLayoutEffect(() => {
    const pill = navRef.current?.querySelector<HTMLElement>("[data-pill]");
    const top = pill?.parentElement?.offsetTop ?? null;
    const from = pillTop.current;
    pillTop.current = top;
    if (!pill || top === null || from === null || from === top || reducedMotion()) return;
    pill.animate([{ transform: `translateY(${from - top}px)` }, { transform: "none" }], { duration: 420, easing: SPRING });
  }, [activeHref]);

  function followHover(e: SyntheticEvent) {
    const item = (e.target as Element).closest<HTMLElement>("[data-nav-item]");
    if (item && hoverRef.current) glide(hoverRef.current, `translateY(${item.offsetTop}px)`);
  }

  // 折叠态下的名称提示：挂在面板外，不被面板的 overflow 裁掉
  function showTip(e: SyntheticEvent) {
    const target = (e.target as Element).closest<HTMLElement>("[data-tip]");
    const tip = tipRef.current;
    if (!tip || !target) return;
    if (!collapsed) return fadeOut(tip);
    const r = target.getBoundingClientRect();
    const panelRight = e.currentTarget.getBoundingClientRect().right;
    tip.textContent = target.dataset.tip ?? "";
    glide(tip, `translate(${panelRight + 10}px, ${r.top + r.height / 2}px) translateY(-50%)`);
  }

  function handleToggle() {
    fadeOut(tipRef.current);
    onToggle();
  }

  const width = collapsed ? WIDTH.collapsed : WIDTH.expanded;
  // 文字随折叠淡出、展开时依次淡入；图标位置在两种状态下完全一致，所以不会跳动
  const fade = (i: number): { className: string; style: CSSProperties } => ({
    className: `transition-[opacity,translate] duration-200 ${collapsed ? "pointer-events-none -translate-x-1 opacity-0" : "opacity-100"}`,
    style: { transitionDelay: collapsed ? "0ms" : `${80 + i * 18}ms` },
  });
  const row = "group/item relative flex h-9 w-full items-center gap-3 rounded-xl px-4 text-sm whitespace-nowrap outline-none transition-[color,background-color,scale] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-violet-500/40";
  let order = 0;

  return (
    <div data-sidebar className="sticky top-4 z-20 h-[calc(100vh-2rem)] shrink-0 max-md:hidden" style={{ width }}>
      <aside
        className="glass absolute inset-y-0 left-0 flex flex-col overflow-hidden p-3"
        style={{ width, transition: `width ${DURATION}ms ${EASE_OUT}` }}
        onPointerOver={showTip}
        onPointerLeave={() => fadeOut(tipRef.current)}
        onFocus={showTip}
        onBlur={(e) => leftContainer(e) && fadeOut(tipRef.current)}
      >
        <Link href={nav.home} data-tip="Teino" className="group/logo mb-5 flex items-center gap-2.5 px-1.5 pt-1">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-sky-500 shadow-lg shadow-violet-500/30 transition-[scale,rotate,box-shadow] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/logo:scale-105 group-hover/logo:rotate-[18deg] group-hover/logo:shadow-violet-500/50">
            <Sparkles className="size-4.5 text-white" />
          </div>
          <div className={`leading-tight whitespace-nowrap ${fade(0).className}`} style={fade(0).style}>
            <div className="text-sm font-semibold">Teino</div>
            <div className="text-[11px] text-zinc-500">{nav.subtitle}</div>
          </div>
        </Link>

        {/* isolate：高亮层用负 z-index 垫在所有菜单文字之下；-mx-1 px-1 给 ring 留出不被裁掉的空间 */}
        <nav
          ref={navRef}
          className="relative isolate -mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-1"
          onPointerOver={followHover}
          onPointerLeave={() => fadeOut(hoverRef.current)}
          onFocus={followHover}
          onBlur={(e) => leftContainer(e) && fadeOut(hoverRef.current)}
          onScroll={() => fadeOut(tipRef.current)}
        >
          <div ref={hoverRef} aria-hidden className="pointer-events-none absolute inset-x-1 top-0 -z-10 h-9 rounded-xl bg-white/60 opacity-0" />
          {nav.groups.map((group, gi) => {
            const headerOrder = order++;
            return (
              <div key={group.title} className="flex flex-col gap-1">
                {/* 标题与折叠后的分隔线占同样的高度，切换时菜单项不会上下跳 */}
                <div className={`nav-in relative shrink-0 ${gi === 0 ? "h-6" : "h-8"}`} style={{ "--i": headerOrder } as CSSProperties}>
                  <span className={`absolute bottom-1 left-4 text-[11px] font-medium tracking-wide whitespace-nowrap text-zinc-400 ${fade(headerOrder).className}`} style={fade(headerOrder).style}>
                    {group.title}
                  </span>
                  {gi > 0 ? (
                    <span className={`absolute inset-x-3 top-1/2 h-px bg-zinc-900/10 transition-[opacity,scale] duration-300 ${collapsed ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0"}`} />
                  ) : null}
                </div>
                {group.items.map(({ href, label, icon: Icon, soon }) => {
                  const active = href === activeHref;
                  const i = order++;
                  return (
                    <Link
                      key={href}
                      href={href}
                      data-nav-item
                      data-tip={soon ? `${label} · 即将上线` : label}
                      aria-current={active ? "page" : undefined}
                      onNavigate={() => setClicked({ href, from: pathname })}
                      className={`nav-in ${row} ${active ? "text-zinc-900" : "text-zinc-600 hover:text-zinc-900"}`}
                      style={{ "--i": i } as CSSProperties}
                    >
                      {active ? (
                        <span data-pill aria-hidden className="absolute inset-0 -z-10 rounded-xl bg-white/90 ring-1 ring-zinc-900/10 shadow-[0_4px_14px_-6px_rgba(15,23,42,0.25)]">
                          <span className="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-full bg-gradient-to-b from-violet-500 to-sky-400 shadow-[0_0_10px_1px] shadow-violet-500/60" />
                        </span>
                      ) : null}
                      <PendingSweep />
                      <Icon
                        className={`size-4 shrink-0 transition-[scale,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/item:scale-115 ${active ? "text-violet-600" : ""}`}
                      />
                      <span className={`truncate ${fade(i).className}`} style={fade(i).style}>
                        {label}
                      </span>
                      {soon ? (
                        <span className={`ml-auto shrink-0 rounded-md bg-zinc-900/5 px-1.5 py-0.5 text-[10px] text-zinc-500 ${fade(i).className}`} style={fade(i).style}>
                          即将上线
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="mt-2 flex flex-col gap-1 border-t border-zinc-900/5 pt-2">
          {account ? (
            <div data-tip={account} title={collapsed ? undefined : account} className="flex h-9 items-center gap-3 px-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-[11px] font-semibold text-white uppercase">
                {account[0]}
              </span>
              <span className={`truncate text-xs text-zinc-500 ${fade(order).className}`} style={fade(order).style}>
                {account}
              </span>
            </div>
          ) : null}
          <button
            type="button"
            onClick={handleToggle}
            data-tip="展开侧边栏"
            aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
            aria-expanded={!collapsed}
            className={`${row} text-zinc-600 hover:bg-white/70 hover:text-zinc-900`}
          >
            <ChevronsLeft className={`size-4 shrink-0 transition-transform duration-300 ${collapsed ? "rotate-180" : ""}`} />
            <span className={fade(order).className} style={fade(order).style}>
              收起侧边栏
            </span>
          </button>
          <form action={logout}>
            <button type="submit" data-tip="退出登录" className={`${row} text-zinc-600 hover:bg-white/70 hover:text-zinc-900`}>
              <LogOut className="size-4 shrink-0 transition-transform duration-300 group-hover/item:translate-x-0.5" />
              <span className={fade(order).className} style={fade(order).style}>
                退出登录
              </span>
            </button>
          </form>
        </div>
      </aside>
      <div ref={tipRef} aria-hidden className="pointer-events-none fixed top-0 left-0 z-50 rounded-lg bg-zinc-900/90 px-2.5 py-1 text-xs whitespace-nowrap text-white opacity-0 shadow-lg backdrop-blur" />
    </div>
  );
}

/** 页面数据返回前，被点击的菜单项上扫过一道光；始终渲染、只切换状态，避免布局抖动 */
function PendingSweep() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`nav-sweep -z-10 ${pending ? "is-pending" : ""}`} />;
}

export function MobileNav({ variant = "admin" }: { variant?: NavVariant }) {
  const pathname = usePathname();
  const nav = NAVS[variant];
  const items = nav.groups.flatMap((group) => group.items);
  const activeHref = findActiveHref(items, nav.home, pathname);
  return (
    <nav className="glass mb-4 flex gap-1 overflow-x-auto p-2 md:hidden">
      {items.map(({ href, label }) => {
        const active = href === activeHref;
        return (
          <Link key={href} href={href} className={`shrink-0 rounded-lg px-3 py-1.5 text-xs ${active ? "bg-white/90 text-zinc-900 ring-1 ring-zinc-900/10" : "text-zinc-500"}`}>
            {label}
          </Link>
        );
      })}
      <form action={logout} className="ml-auto shrink-0">
        <button type="submit" className="rounded-lg px-3 py-1.5 text-xs text-zinc-500">
          退出
        </button>
      </form>
    </nav>
  );
}
