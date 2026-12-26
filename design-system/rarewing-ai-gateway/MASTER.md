# Design System Master File — Rarewing AI Gateway

> **LOGIC:** When building a specific page, first check `design-system/rarewing-ai-gateway/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** Rarewing AI Gateway
**Direction:** Warm Architectural Mineral & Deep Jade Telemetry
**Style:** Tactile Swiss Precision + Warm Paper-Glass Surfaces
**Design Dials:** Variance 7/10 (Balanced / Asymmetric) | Motion 8/10 (Choreographed Telemetry) | Density 7/10 (Standard Operational)

---

## Global Rules

### Color Schema (Warm Mineral Alabaster + Deep Jade Teal + Burnished Copper)

| Role | Hex / Value | CSS Variable | Notes |
|------|-------------|--------------|-------|
| Canvas Background | `#F4F1EA` → `#EBE6DB` | `--surface-canvas` | Warm archival limestone canvas replacing legacy cold lavender/violet |
| Elevated Card Surface | `rgba(255, 253, 248, 0.80)` | `--surface-card` | Warm frosted ivory with specular top edge and crisp stone hairline |
| Strong Surface (Modal/Login) | `rgba(255, 254, 250, 0.94)` | `--surface-card-strong` | High-legibility elevated glass-paper |
| Primary Brand / Action | `#0F766E` (`teal-700`) | `--accent-primary` | Deep Jade Teal (5.47:1 contrast with white text) |
| Primary Hover | `#115E59` (`teal-800`) | `--accent-primary-hover` | Deeper pine-jade state |
| Primary Luminous Highlight | `#14B8A6` (`teal-500`) | `--accent-primary-bright` | Active flow lines, telemetry indicators |
| Secondary Signal Accent | `#C2410C` / `#D97706` | `--accent-signal` | Burnished Copper / Amber for billing, routing energy, priority signals |
| Ink Primary | `#181715` | `--ink-primary` | Deep charcoal espresso (high contrast on warm canvas) |
| Ink Secondary | `#4C4841` | `--ink-secondary` | Warm graphite body text |
| Ink Muted | `#78716C` (`stone-500`) | `--ink-muted` | Metadata, table headers, secondary captions |
| Border Hairline | `rgba(28, 25, 23, 0.09)` | `--border-hairline` | Crisp architectural warm stone stroke |
| Success / Healthy | `#059669` (`emerald-600`) | `--status-success` | Healthy route / 2xx status |
| Info / Protocol Convert | `#0284C7` (`sky-600`) | `--status-info` | Cross-protocol conversion / latency |
| Warning / Failover | `#D97706` (`amber-600`) | `--status-warning` | Retries, disabled states, 4xx |
| Destructive / Error | `#DC2626` (`red-600`) | `--status-error` | Failures, delete actions, 5xx |

### Typography

- **Display / Headings:** `Space Grotesk` (`--font-display`) — geometric precision for headlines and numeric hero readouts
- **UI Body:** `IBM Plex Sans` (`--font-sans`) + `"PingFang SC"`, `"Microsoft YaHei"` — crisp bilingual technical legibility
- **Data / Telemetry / Endpoints:** `JetBrains Mono` (`--font-mono`) — always pair numeric readouts with `tabular-nums`

### Motion & Choreography Principles

- **Entrance Stagger:** Smooth `cubic-bezier(0.22, 1, 0.36, 1)` rise (`10-14px` Y travel, `35-50ms` per-item stagger)
- **Live Telemetry Motion:** SVG routing topology packets flow smoothly along cubic Bezier lanes from Multi-Protocol Ingress → Tag/Priority Core → Upstream Providers, accelerating subtly on node hover
- **Data Visualization Reveals:** Progress rings and provider share bars animate smoothly from zero to target proportion on mount
- **Reduced Motion:** Every keyframe, ambient light drift, count-up, and SVG flow path honors `prefers-reduced-motion: reduce` by rendering the crisp final state immediately
- **Interaction Feedback:** `cursor-pointer` on all interactive controls, smooth `180-240ms` surface elevation and border emphasis on hover, visible `teal-600` keyboard focus rings

### Anti-Patterns Avoided

- No purple/violet or neon-on-dark AI clichés
- No pulsing dot biscuit pills above headlines
- No CSS gradient text fills across headline keywords
- No heavy grid-line or particle-mesh backgrounds
- No emojis used as UI icons (Lucide SVG icons only)
