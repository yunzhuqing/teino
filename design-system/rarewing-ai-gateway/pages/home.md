# Home Page Design Specification — Rarewing Platform

> Overrides and extends `../MASTER.md` for `/` (Admin Overview Home), `/login` (Unauthenticated Entry Showcase), and `/console` (Developer Console Home).

## Product Positioning

Rarewing is an **All-in-One AI Creation Studio & Unified Multi-Provider Gateway** supporting:
1. **AI Gateway (`AI 网关`)** — multi-protocol conversion, tag routing, weighted priority failover, billing
2. **Images (`图片创作`)** — live text-to-image & image-editing studio (`/images`, `/console/images`)
3. **Videos (`视频生成`)** — storyboard & motion video creation (`/videos/generate`, `/console/videos/generate`)
4. **Pages (`页面生成`)** — prompt-to-interactive web page builder (`/pages`, `/console/pages`)
5. **Sheets (`表格生成`)** — structured spreadsheet & formula generator (`/sheets`, `/console/sheets`)
6. **Agent (`Agent 智能体`)** — multi-step autonomous planning & tool execution (`/agents`, `/console/agents`)

## `/` Admin Overview Home

1. **Animated Platform Command Hero**
   - Asymmetric 2-column architectural card (`lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1.08fr)]`)
   - Left: Platform positioning headline, live operational entity counts, and CTAs (`进入图片创作`, `供应商与模型`, `请求日志`)
   - Right: Interactive 6-mode `<StudioShowcaseVisual />` defaulting to live **AI 网关** topology (populated with real `byProvider` data) while allowing instant animated previews of **图片创作**, **视频生成**, **页面生成**, **表格生成**, and **Agent**
2. **AI 创作工坊 Launchpad (`<StudioLaunchpad />`)**
   - 5-column responsive launchpad linking directly to Images (LIVE), Videos, Pages, Sheets, and Agents
3. **Two-Tier Animated Telemetry Grid, Traffic Distribution & Quick Start**
   - Preserves all live 24h gateway telemetry, radial success ring, animated provider distribution lanes, resource matrix, and onboarding flow

## `/login` Welcome & Authentication Entry

- Asymmetric split-screen showcase featuring auto-cycling `<StudioShowcaseVisual defaultTab="images" autoCycle />`, a 6-capability architectural grid, and the elevated Warm Ivory sign-in card

## `/console` Developer Console Home

- Opens with `<StudioLaunchpad prefix="/console" />` directly above the developer's usage filter, animated KPI telemetry, and animated cost-share tables
