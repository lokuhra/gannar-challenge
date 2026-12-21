# GANNAR visual identity

Source: the public site https://gannar.com ("Gannar | Online Casino and Sports Betting"), its CSS sheets and rendered pages (`/`, `/casino`, `/sports`, `/blog`, `/support`, `/afiliados`, `/payments/methods`), captured on 2026-12-17 by the owner's scraping and checked against the live CSS. Dark theme only.

Implementation assets live in `design/gannar/`:

| File | What |
|---|---|
| `tokens.css` | CSS variables (`--gnr-*`), Tailwind v4 `@theme inline` block, base `.gnr-*` classes |
| `wordmark.svg` | Horizontal white wordmark from the header (viewBox 470x151) |
| `logo-mark.svg` | "G" mark, white on rounded `#202648` square (site favicon) |
| `fonts/montserrat-latin-variable.woff2` | Montserrat variable 100-900 (SIL OFL 1.1) |
| `reference/tokens-preview.png` | Rendered preview of the tokens (reference only; not part of the public copy) |

`packages/ui` imports `design/gannar/tokens.css` and maps it to the shadcn variables; components never hard-code colors (conventions/07).

## 1. Palette

### Backgrounds and surfaces
| Token | Hex | Real use on the site |
|---|---|---|
| `--background` (foundation-900) | `#0f1328` | Page background |
| `--header-bg` | `#191e39` | Sticky top header, promo band |
| `--sidebar` | `#1b213c` | Left sidebar |
| `--card` (foundation-700) | `#1b203c` | Cards, surfaces |
| `--popover` (foundation-750) | `#151b33` | Popovers, footer |
| foundation-800 | `#131830` | Auxiliary dark surface |
| `--secondary` (foundation-400) | `#283152` | Secondary button, inputs, sidebar hover, inactive tabs |
| `--secondary-hover` | `#3a446e` | Secondary hover |
| `--secondary-active` | `#222949` | Secondary pressed |
| foundation-300 | `#2e3764` | Outline "Google" button |
| foundation-500 | `#232a52` | Auxiliary surface |
| foundation-200 | `#343d6c` | Outline of sidebar group buttons |
| foundation-50 | `#525a99` | Focused input border |
| `--mobile-nav-background` | `#141931` | Mobile bottom bar |

### Brand and actions
| Token | Hex | Real use |
|---|---|---|
| `--primary` (brand-500) | `#0b78d0` | Primary button, active header tab, card hover border |
| `--primary-hover` (brand-450) | `#0c83e4` | Primary hover |
| `--primary-active` | `#1077d1` | Primary pressed |
| brand-400 | `#1a96f5` | Focus ring |
| brand-300 | `#51afff` | External links, brand overlays |
| brand-200 | `#85c7ff` | Active sidebar icons, overlay borders |
| brand-100 | `#c9e7ff` | Light blue text |
| `--success` (green-400) | `#3bbf57` | Green CTA, "live" dot |
| `--success-hover` / `--success-active` | `#4ade6c` / `#2f9846` | Green states |
| `--sports` (orange-400) | `#e8923a` | Sports accent (hover `#f0a95c`, active `#cf7d2a`) |
| `--warning` / `--win` (gold-500) | `#ffb300` | Warnings, winnings |
| `--destructive` (red-500) | `#e51a2a` | Errors (error text `#ed6973`) |

### Text
| Token | Hex | Use |
|---|---|---|
| `--foreground` (text-50) | `#ffffff` | Titles, main text |
| text-100 | `#e8e5ff` | Secondary button text |
| `--foreground-alt` (text-200) | `#c8c6e0` | Alternative text, footer links |
| `--placeholder-foreground` (text-300) | `#a9a6d5` | Placeholders |
| `--muted-foreground` (text-400) | `#7d7e97` | Descriptions |
| sidebar text | `#b5b4ce` | Inactive sidebar items and tabs |

### Borders and overlays
`--border #7c83b133` (cards, inputs), `--input-border #7c83b166`, `--header-border #ffffff0d`, outline button `#51afff1a` / border `#85c7ff4d` / hover `#51afff26`, active sidebar item bg `brand-300/15` + border `brand-200/15`, live table panel `#191f3b`, stripe `#272c4e`, border `#3a4164`, heading `#a0a7ca`, dialog overlay `#00000080`.

### Risk level mapping (our product, built on the palette)
| Level | Color | Plus |
|---|---|---|
| LOW | success `#3bbf57` | text label + `ShieldCheck` icon |
| MEDIUM | warning `#ffb300` | label + `ShieldAlert` |
| HIGH | sports `#e8923a` | label + `TriangleAlert` |
| BLOCKED | destructive `#e51a2a` | label + `Ban` |
Never color alone (conventions/07). Icons from `lucide-react`.

## 2. Typography
- **Montserrat** variable, self-hosted, body weight **500**, `antialiased`.
- The site's display face (NewJuneHeavy) has a commercial licence and is not used on public pages: we do not redistribute it; display styles use Montserrat 800 (decision D009).

| Style | Size / line height | Weight | Tracking |
|---|---|---|---|
| heading-1 | 48 / 48 | 600 | -1.5px |
| heading-2 | 30 / 30 | 600 | -1px |
| heading-3 | 24 / 28.8 | 600 | -1px |
| heading-4 | 20 / 24 | 600 | 0 |
| paragraph-large | 18 / 27 | 400 (500, 600) | 0 |
| paragraph | 16 / 24 | 500 (600) | 0 |
| paragraph-small | 14 / 20 | 500 | 0 |
| paragraph-mini | 12 / 16 | 400 (500, 600) | 0 |
| caption | 14 / 21 | 400 | 1.5px, UPPERCASE |

Buttons 13 / 19.5 weight 500. Section titles `text-lg font-medium`. Footer titles `text-sm font-medium uppercase`.

## 3. Components
- **Header:** sticky, 68px, `#191e39`, bottom border `#ffffff0d`, inner container 1200px `px-4`, wordmark 38px high, 48px buttons, Casino/Sports style tab switch (we use it for Play / Back office).
- **Sidebar:** from 1101px, 250px wide, `#1b213c`; items 38px `rounded-md` 13px medium `#b5b4ce`, icon 18px, hover `#283152`, active `brand-300/15` bg + `brand-200/15` border. Mobile: fixed bottom bar 67px `#141931`.
- **Buttons:** `rounded-md` (6px), 1px border, focus `outline 1px #1a96f5` offset 1px, disabled 50% opacity; heights 38px (default) and 48px (lg). Hover "rim": border painted with a white 50% to 0 vertical gradient. Variants: primary, secondary, success, outline, ghost (values in `tokens.css`).
- **Cards:** `#1b203c`, border `#7c83b133`, `rounded-lg` (8px), `shadow-sm`, hover border `--primary`; body `p-4 gap-3`. Tiles lift 3px on hover. Panels `rounded-xl`.
- **Badges:** `#283152` bg, `#e8e5ff`, 12px bold uppercase, `rounded-lg`, `px-2 py-0.5`. Pills `rounded-full` with border. Live dot `size-1.5 rounded-full bg-success animate-pulse`.
- **Inputs:** 48px, `rounded-md`, `#283152`, border `--border`, 16px (13px from sm), placeholder `#a9a6d5`; focus outline `#1a96f5` + border `#525a99`; invalid border `#e51a2a`.
- **Tables:** panel `rounded-xl` `#191f3b` border `white/5`; `border-separate border-spacing-y-1`; header 52px `#a0a7ca`; rows 50px, odd rows `#272c4e` with border `#3a4164` and rounded ends ("pill" rows). Use this for decisions and players tables.
- **Layout:** max width 1200px, 16px side padding; radii 4/6/8/12/16px; footer `#151b33`.

## 4. Stack seen on gannar.com (informs our choices)
Next.js 16 (App Router) + React 19, Tailwind CSS v4, shadcn/ui on Radix UI, `lucide-react`, `class-variance-authority` + `clsx`, `cmdk`, Sonner toasts, TanStack Query (through tRPC), Server-Sent Events for live wallet updates, Auth.js, zod. Served through AWS CloudFront with Route 53 DNS. The backend is not visible from outside; the job description mentions NestJS, PostgreSQL and Docker.

Our front matches that stack (Next.js, Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand) and uses SSE for the live back office overview (decision D008).

## 5. Branding and legal
The challenge asks to apply GANNAR's colors, typography and components. The wordmark and mark are used only inside this challenge demo, always next to a visible "Technical challenge demo - simulated balances" banner so the deployment cannot be mistaken for the real site (decision D009). Notices in `THIRD_PARTY_NOTICES.md`.
