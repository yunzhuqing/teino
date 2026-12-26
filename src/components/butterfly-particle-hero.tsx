"use client";

import { useEffect, useRef } from "react";

interface WingShard {
  /** 静止时在蝶翼上的归一化坐标（对称左右翼，中心为 0） */
  x0: number;
  y0: number;
  z0: number;
  side: -1 | 1;
  /** 破碎触发阈值 [0, 1]：用于实现从右翼尖斜扫向左翼的不对称裂解波 */
  fractureOrder: number;
  /** 爆散目标向量（模拟空气涡流与冰晶飞溅） */
  vx: number;
  vy: number;
  vz: number;
  swirl: number;
  /** 冰晶多边形几何尺寸与旋转初值 */
  size: number;
  aspect: number;
  rot0: number;
  rotSpeed: number;
  /** 0 = 冰晶多面体碎片, 1 = 细碎微光粒子 */
  kind: 0 | 1;
  /** 材质色相权重：主体冷银霜白，局部微透翡翠青与琥珀芯光 */
  tint: "ice" | "jade" | "amber";
  alphaBase: number;
  vein: boolean;
}

/**
 * 确定性伪随机数（避免 SSR/多次挂载产生剧烈闪烁）
 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 蝴蝶极坐标轮廓方程（Temple Fay 经典蝴蝶曲线 + 燕尾微调）
 * 输入角度 t ∈ [0, 2π]，输出归一化 (x, y)
 */
function butterflyContour(t: number): { x: number; y: number } {
  const sinT = Math.sin(t);
  const cosT = Math.cos(t);
  const r = Math.exp(sinT) - 2 * Math.cos(4 * t) + Math.pow(Math.sin((2 * t - Math.PI) / 24), 5);
  // 旋转 90° 使双翼水平舒展、上翅宽大扬起、下翅优雅垂落
  const x = r * cosT * 0.275;
  const y = -r * sinT * 0.255;
  return { x, y };
}

function buildButterflyShards(): WingShard[] {
  const rand = mulberry32(20261226);
  const shards: WingShard[] = [];

  // 1) 轮廓与脉络冰晶面片：沿经典蝴蝶曲线高密度采样，塑造锐利剔透的冰霜蝶翼边缘
  const contourSteps = 220;
  for (let i = 0; i < contourSteps; i++) {
    const t = (i / contourSteps) * Math.PI * 2;
    const pt = butterflyContour(t);
    const side: -1 | 1 = pt.x >= 0 ? 1 : -1;
    // 沿边缘与内部不同径向层级铺设结晶面片
    for (let ring = 0; ring < 3; ring++) {
      const radial = ring === 0 ? 0.98 : ring === 1 ? 0.72 + rand() * 0.16 : 0.36 + rand() * 0.3;
      const jitterX = (rand() - 0.5) * 0.035;
      const jitterY = (rand() - 0.5) * 0.035;
      const x0 = pt.x * radial + jitterX;
      const y0 = pt.y * radial + jitterY;
      const dist = Math.hypot(x0, y0);
      const z0 = (Math.abs(x0) * 0.28 + Math.sin(dist * 4.5) * 0.05) * (rand() * 0.4 + 0.8);

      // 不对称裂解序：右翼外沿率先开裂并斜扫过中轴，呼应 Ice Fracture 参考的定向裂解美学
      const wave = 0.52 - x0 * 0.42 + y0 * 0.18 + (rand() - 0.5) * 0.16;
      const fractureOrder = Math.max(0.02, Math.min(0.95, wave));

      const angleOut = Math.atan2(y0 - 0.06, x0) + (rand() - 0.5) * 0.75;
      const speed = (0.45 + rand() * 1.15) * (0.65 + dist * 0.9);
      const isEdge = ring === 0;
      const isVein = ring === 1 && i % 2 === 0;

      let tint: WingShard["tint"] = "ice";
      if (dist < 0.24 && rand() > 0.45) tint = "amber";
      else if ((isVein || isEdge) && rand() > 0.58) tint = "jade";

      shards.push({
        x0,
        y0,
        z0,
        side,
        fractureOrder,
        vx: Math.cos(angleOut) * speed + (side === 1 ? 0.18 : -0.1),
        vy: Math.sin(angleOut) * speed - 0.12 - rand() * 0.22,
        vz: (rand() - 0.35) * 0.9,
        swirl: (rand() - 0.5) * 2.4,
        size: isEdge ? 5.2 + rand() * 5.6 : 4.2 + rand() * 6.8,
        aspect: 0.42 + rand() * 0.48,
        rot0: angleOut + (rand() - 0.5) * 0.8,
        rotSpeed: (rand() - 0.5) * 5.2,
        kind: 0,
        tint,
        alphaBase: isEdge ? 0.86 : 0.62 + rand() * 0.24,
        vein: isEdge || isVein,
      });
    }
  }

  // 2) 细碎光尘与蝶翼鳞粉粒子：在翼面与翼脉间流转，并在碎裂时化作漫天微光粒子云
  const particleCount = 720;
  for (let i = 0; i < particleCount; i++) {
    const t = rand() * Math.PI * 2;
    const pt = butterflyContour(t);
    // 偏向翼缘与脉络的高对比聚集分布
    const radial = Math.pow(rand(), 0.58);
    const x0 = pt.x * radial + (rand() - 0.5) * 0.04;
    const y0 = pt.y * radial + (rand() - 0.5) * 0.04;
    const side: -1 | 1 = x0 >= 0 ? 1 : -1;
    const dist = Math.hypot(x0, y0);
    const z0 = Math.abs(x0) * 0.24 + (rand() - 0.5) * 0.08;

    const wave = 0.54 - x0 * 0.45 + y0 * 0.16 + (rand() - 0.5) * 0.24;
    const fractureOrder = Math.max(0, Math.min(0.98, wave));

    const angleOut = Math.atan2(y0 - 0.08, x0) + (rand() - 0.5) * 1.1;
    const speed = 0.6 + rand() * 1.65;

    let tint: WingShard["tint"] = "ice";
    const r = rand();
    if (r > 0.78) tint = "jade";
    else if (r < 0.11) tint = "amber";

    shards.push({
      x0,
      y0,
      z0,
      side,
      fractureOrder,
      vx: Math.cos(angleOut) * speed,
      vy: Math.sin(angleOut) * speed - 0.18,
      vz: (rand() - 0.4) * 1.2,
      swirl: (rand() - 0.5) * 3.8,
      size: 1.0 + rand() * 2.2,
      aspect: 1,
      rot0: rand() * Math.PI * 2,
      rotSpeed: (rand() - 0.5) * 3,
      kind: 1,
      tint,
      alphaBase: 0.48 + rand() * 0.5,
      vein: dist > 0.55,
    });
  }

  // 3) 蝶身中轴（晶雕塑脊）：增强蝶翼振翅的视觉支点
  for (let i = 0; i < 28; i++) {
    const u = i / 27;
    const y0 = -0.34 + u * 0.72;
    const spread = Math.sin(u * Math.PI) * 0.032;
    shards.push({
      x0: (rand() - 0.5) * spread,
      y0,
      z0: 0.08 + Math.sin(u * Math.PI) * 0.08,
      side: i % 2 === 0 ? 1 : -1,
      fractureOrder: 0.48 + (rand() - 0.5) * 0.12,
      vx: (rand() - 0.5) * 0.35,
      vy: (u - 0.5) * 0.45 - 0.1,
      vz: 0.3 + rand() * 0.4,
      swirl: (rand() - 0.5) * 1.4,
      size: 4.5 + Math.sin(u * Math.PI) * 4.5,
      aspect: 0.48,
      rot0: Math.PI / 2,
      rotSpeed: (rand() - 0.5) * 2.6,
      kind: 0,
      tint: u > 0.25 && u < 0.65 ? "amber" : "ice",
      alphaBase: 0.92,
      vein: true,
    });
  }

  return shards;
}

function easeOutExpo(x: number): number {
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * 冰晶蝶翼 × 粒子碎裂重组 Hero 画布
 * 致敬 Ice Fracture Hero 的高对比黑曜石冰晶碎裂美学，融入蝶翼 3D 振翅与光尘粒子流。
 */
export function ButterflyParticleHero({
  className = "",
  interactive = true,
}: {
  className?: string;
  interactive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const shards = buildButterflyShards();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let visible = true;
    let burstImpulse = 0;

    // 平滑指针视差与扰动状态
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 },
    );
    io.observe(canvas);

    const onPointerMove = (e: PointerEvent) => {
      if (!interactive) return;
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      pointer.tx = Math.max(-1, Math.min(1, nx));
      pointer.ty = Math.max(-1, Math.min(1, ny));
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.tx = 0;
      pointer.ty = 0;
      pointer.active = false;
    };

    const onClick = () => {
      if (!interactive || reduced) return;
      burstImpulse = 1;
    };

    const host = canvas.parentElement;
    if (interactive && host) {
      host.addEventListener("pointermove", onPointerMove, { passive: true });
      host.addEventListener("pointerleave", onPointerLeave);
      host.addEventListener("click", onClick);
    }

    const CYCLE_MS = 10400;
    const startTime = performance.now();

    const drawFrame = (now: number) => {
      const elapsed = reduced ? 1200 : now - startTime;
      const cycle = (elapsed % CYCLE_MS) / CYCLE_MS;

      // 平滑指针插值与点击脉冲衰减
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      burstImpulse *= 0.94;

      /**
       * 四段式循环（参考 Frostbreak Ice Fracture）：
       * 0.00 - 0.32：晶雕蝶翼完整振翅（微张紧致）
       * 0.32 - 0.54：定向裂解波自右翼扫过中轴，冰晶面片剥离飞散
       * 0.54 - 0.72：高密度粒子云与冰晶碎片悬停涡旋
       * 0.72 - 1.00：磁吸回聚、重新凝固为完整冰晶蝶翼
       */
      let globalFracture = 0;
      let waveFront = -0.2;
      if (!reduced) {
        if (cycle < 0.32) {
          globalFracture = 0;
          waveFront = -0.2;
        } else if (cycle < 0.54) {
          const p = (cycle - 0.32) / 0.22;
          globalFracture = easeOutExpo(p);
          waveFront = -0.15 + p * 1.35;
        } else if (cycle < 0.72) {
          const p = (cycle - 0.54) / 0.18;
          globalFracture = 1 - p * 0.06;
          waveFront = 1.25;
        } else {
          const p = (cycle - 0.72) / 0.28;
          globalFracture = 0.94 * (1 - easeInOutCubic(p));
          waveFront = 1.25 - p * 1.45;
        }
      }
      const shatterEnergy = Math.min(1, Math.max(globalFracture, burstImpulse * 0.92));

      // 蝶翼自然振翅角（完整时轻缓呼吸，碎裂时张开）
      const tSec = elapsed * 0.001;
      const flapBase = reduced ? 0.28 : 0.24 + Math.sin(tSec * 2.1) * 0.19 * (1 - shatterEnergy * 0.65);

      ctx.clearRect(0, 0, width, height);

      // 居中舞台比例：使蝶翼悬浮在主标题上方并轻覆第一行文字
      const scale = Math.min(width * 0.42, height * 0.52, 310);
      const cx = width * 0.5 + pointer.x * 14;
      const cy = height * 0.37 + pointer.y * 10 + (reduced ? 0 : Math.sin(tSec * 1.15) * 5);

      // 柔和的冰霜核心背光（低饱和冷银 + 极淡翡翠青呼吸）
      const glowRadius = scale * (0.95 + shatterEnergy * 0.32);
      const halo = ctx.createRadialGradient(cx, cy, scale * 0.05, cx, cy, glowRadius);
      halo.addColorStop(0, `rgba(226, 236, 234, ${0.14 - shatterEnergy * 0.05})`);
      halo.addColorStop(0.42, `rgba(45, 212, 191, ${0.065 + shatterEnergy * 0.035})`);
      halo.addColorStop(0.75, "rgba(217, 119, 6, 0.025)");
      halo.addColorStop(1, "rgba(9, 9, 11, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // 3D 投影参数
      const fov = 3.2;
      const tiltX = 0.18 + pointer.y * 0.14;
      const tiltY = pointer.x * 0.24;
      const cosTX = Math.cos(tiltX);
      const sinTX = Math.sin(tiltX);
      const cosTY = Math.cos(tiltY);
      const sinTY = Math.sin(tiltY);

      // 计算每片冰晶与粒子的当前 3D 位置并投影
      for (let i = 0; i < shards.length; i++) {
        const s = shards[i];

        // 局部裂解进度（带有不对称波前延迟）
        const localProgress =
          burstImpulse > 0.05
            ? Math.max(shatterEnergy, burstImpulse)
            : clamp01((waveFront - s.fractureOrder) * 2.15) * shatterEnergy;

        // 1) 绕中轴做 3D 蝶翼折叠（左翼与右翼对称反向翻转）
        const wingAngle = flapBase * s.side;
        const cosW = Math.cos(wingAngle);
        const sinW = Math.sin(wingAngle);
        let x = s.x0 * cosW - s.z0 * sinW;
        let y = s.y0;
        let z = s.x0 * sinW + s.z0 * cosW;

        // 2) 施加冰晶爆散位移与空气涡流旋卷
        if (localProgress > 0.001) {
          const disp = Math.pow(localProgress, 1.15);
          const vortex = disp * s.swirl * 0.42;
          const cosV = Math.cos(vortex);
          const sinV = Math.sin(vortex);
          const dx = s.vx * disp * 1.18;
          const dy = s.vy * disp * 1.05;
          x += dx * cosV - dy * sinV;
          y += dx * sinV + dy * cosV + disp * disp * 0.08;
          z += s.vz * disp * 1.25;
        }

        // 3) 响应指针交互的轻微空间视差旋转
        const rx = x * cosTY - z * sinTY;
        const rz1 = x * sinTY + z * cosTY;
        const ry = y * cosTX - rz1 * sinTX;
        const rz = y * sinTX + rz1 * cosTX;

        const persp = fov / (fov + rz + 0.9);
        const px = cx + rx * scale * persp;
        const py = cy + ry * scale * persp;

        if (px < -40 || px > width + 40 || py < -40 || py > height + 40) continue;

        // 模拟左上角工作室主光的动态镜面反射（冰晶翻转时闪现锐利高光）
        const rot = s.rot0 + localProgress * s.rotSpeed + (reduced ? 0 : tSec * 0.25 * s.side);
        const specular = 0.5 + 0.5 * Math.cos(rot * 2 - 0.8 + rz * 2.2);
        const depthFade = clamp01(0.45 + (persp - 0.65) * 1.1);
        const alpha = s.alphaBase * depthFade * (0.82 + specular * 0.32) * (1 - localProgress * 0.22);

        if (s.kind === 1) {
          // 细碎光尘粒子
          const r = s.size * persp * (1 + localProgress * 0.35);
          if (s.tint === "jade") {
            ctx.fillStyle = `rgba(94, 234, 212, ${alpha * 0.95})`;
          } else if (s.tint === "amber") {
            ctx.fillStyle = `rgba(251, 191, 36, ${alpha * 0.9})`;
          } else {
            ctx.fillStyle = `rgba(244, 244, 248, ${alpha})`;
          }
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 结晶棱面冰片（菱形/锐角多面体 + 高光描边）
          const sz = s.size * persp * (1 - localProgress * 0.14);
          const halfW = sz;
          const halfH = sz * s.aspect;

          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(rot);

          // 冰晶内部半透明烟熏霜质 + 镜面高光
          const lum = Math.round(145 + specular * 105);
          let fill: string;
          let stroke: string;
          if (s.tint === "jade") {
            fill = `rgba(${Math.round(70 + specular * 110)}, ${Math.round(185 + specular * 65)}, ${Math.round(178 + specular * 68)}, ${alpha * 0.58})`;
            stroke = `rgba(204, 251, 241, ${alpha * (0.35 + specular * 0.55)})`;
          } else if (s.tint === "amber") {
            fill = `rgba(${Math.round(190 + specular * 60)}, ${Math.round(135 + specular * 85)}, ${Math.round(75 + specular * 90)}, ${alpha * 0.52})`;
            stroke = `rgba(254, 243, 199, ${alpha * (0.35 + specular * 0.5)})`;
          } else {
            fill = `rgba(${lum}, ${lum + 3}, ${lum + 8}, ${alpha * (s.vein ? 0.54 : 0.34)})`;
            stroke = `rgba(255, 255, 255, ${alpha * (0.25 + specular * 0.65)})`;
          }

          ctx.beginPath();
          ctx.moveTo(0, -halfH);
          ctx.lineTo(halfW, 0);
          ctx.lineTo(0, halfH);
          ctx.lineTo(-halfW * 0.82, halfH * 0.18);
          ctx.closePath();

          ctx.fillStyle = fill;
          ctx.fill();
          if (s.vein || specular > 0.62) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    };

    const tick = (now: number) => {
      if (visible && !document.hidden) {
        drawFrame(now);
      }
      if (!reduced) {
        rafId = requestAnimationFrame(tick);
      }
    };

    drawFrame(startTime);
    if (!reduced) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      if (interactive && host) {
        host.removeEventListener("pointermove", onPointerMove);
        host.removeEventListener("pointerleave", onPointerLeave);
        host.removeEventListener("click", onClick);
      }
    };
  }, [interactive]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
}
