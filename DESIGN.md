# KaffaFlow — Brand Identity, Color Science & Ethical UX Design System

- **Status:** Stage 2 Wave 2A Foundation Contract (Executable by `frontend-motion-engineer` & `design-loop` Craft Critic)
- **Inputs:** [PRD-RFC.md](file:///c:/Users/hp/Desktop/Buna/specs/PRD-RFC.md) · [stage1-strategy.md](file:///c:/Users/hp/Desktop/Buna/specs/stage1-strategy.md) · [board-decisions.md](file:///c:/Users/hp/Desktop/Buna/specs/board-decisions.md)
- **Visual Mood Direction:** **Warm. Archival. Grounded.**
- **Target Scenes:** Bright Addis Ababa daylight cafés (mid-range Android, variable 3G) and global specialty roastery desks (US/EU/UK/GCC/JP/KR, high-DPI displays).

> **Zero-Slop Principle:** KaffaFlow evokes Ethiopian highland coffee parchment, wet-washed basalt stone, roasted cacao/espresso ink, Yirgacheffe bergamot gold, and deep Sidama forest canopy—never dark-neon crypto slop, never sterile white SaaS boilerplate, and never decorative habesha textile clichés.

---

## 1. Visual Identity & Authentic Heritage Motifs

### 1.1 Aesthetic Rules (60–30–10 Allocation)
- **60% Calm Canvas:** Unbleached matte **Parchment** (`#F7F3EB`) on light editorial and operational screens. Pure `#FFFFFF` and pure `#000000` are banned.
- **30% Structural Surface:** **Washed Stone** (`#EFEAE0`) for grouped catalog/dossier surfaces and **Roasted Espresso** (`#211712`) for deliberate inverse editorial provenance chapters (never neon, never white cards floating on dark grounds).
- **10% Focal & Semantic Signals:** **Espresso Ink** (`#211712`) carries primary CTAs (`data-action="ink"`), keeping saturated pigment rare and meaningful: **Bergamot Gold** highlights dark-ground moments and minimal structural ticks, **Sidama Forest** verifies EUDR compliance, **Burnt Saffron** warns of expiring licenses/fees/FX drift, **Coffee Cherry** blocks invalid compliance/errors, and **Abay Slate** marks Wire/CAD/FX settlement metadata.

### 1.2 Minimal Tibeb-Inspired Hairline Grammar
Inspired by the restrained geometric rhythm of highland *Tibeb* loom borders—translated into architectural precision:
- **Chapter Divider Rule:** `1px solid var(--color-border-hairline)` (`#D5CBB9` light / `rgba(223, 183, 94, 0.28)` inverse) with optional centered **single rotated-square diamond glyph** (`6px × 6px` inline SVG, `strokeWidth={1}`, `fill="none"`, `stroke` in `var(--color-accent-gold-ink)` on light or `var(--color-accent-gold)` on dark). Maximum **1 motif per chapter break**.
- **Corner Calibration Ticks (Hero / Passport Frame Only):** `8px × 8px` hairline L-brackets (`1px` stroke, `--color-border-hairline`) on primary EUDR passport frames and hero specimen plates only. Never applied to ordinary cards or repeated lists.
- **Banned Ornament:** No multi-color woven border strips, no repeating diamond wallpaper backgrounds, no gradient text, no left-side colored accent stripes on rounded cards, no glassmorphism blur cards, no decorative `01 / 02 / 03` section numerals, no eyebrow/kicker labels above headings.

---

## 2. Color System (OKLCH + sRGB Hex Fallback + Verified Contrast)

All hues follow `better-colors` discipline: **zero violet/lavender** (OKLCH `270°–330°` strictly banned), **≥21° OKLCH hue separation** between every accent and status hue, and **3-tier token layering** (primitive → semantic → component). Components **only** consume semantic tokens.

> **Verification Basis:** WCAG 2.2 relative luminance ratios (`(L1+0.05)/(L2+0.05)`) and APCA `0.0.98G-4g` `Lc` values below are analytically computed from the exact sRGB linearized values and `2.4` gamma formulas (signed: `+` dark-on-light, `−` light-on-dark). **OKLCH coordinates** are perceptual targets; verify rendered sRGB gamut & pixels via Culori / Playwright in Wave 2B (`prefers-color-scheme` follows explicit light default; dark is **section-scoped** `.surface-inverse` editorial chapters rather than a toggled app dark theme in MVP).

### 2.1 Primitive Tokens

| Token | Role / Evocation | Hex (sRGB) | OKLCH Target | Hue | Relative `Y` |
| :--- | :--- | :--- | :--- | :---: | :---: |
| `--kf-parchment-0` | Sunlit paper (input/popover top) | `#FCF9F4` | `oklch(0.984 0.009 80)` | 80° | `0.9498` |
| `--kf-parchment-50` | Unbleached parchment (page canvas) | `#F7F3EB` | `oklch(0.964 0.014 82)` | 82° | `0.8987` |
| `--kf-parchment-100` | Washed stone (elevated surface) | `#EFEAE0` | `oklch(0.935 0.016 80)` | 80° | `0.8258` |
| `--kf-parchment-150` | Pressed husk (input well / zebra) | `#E7E0D3` | `oklch(0.903 0.020 79)` | 79° | `0.7500` |
| `--kf-parchment-200` | Warm vellum (dark-ground body 2°) | `#E2D9C9` | `oklch(0.881 0.025 78)` | 78° | `0.7000` |
| `--kf-parchment-300` | Aged linen (dark-ground metadata) | `#CBC0AF` | `oklch(0.806 0.027 77)` | 77° | `0.5349` |
| `--kf-stone-200` | Tibeb hairline divider (decorative) | `#D5CBB9` | `oklch(0.840 0.028 77)` | 77° | `0.6036` |
| `--kf-stone-500` | Control border (`≥3:1` UI light) | `#7B7062` | `oklch(0.548 0.024 68)` | 68° | `0.1668` |
| `--kf-umber-500` | Placeholder / muted meta (light) | `#6C6052` | `oklch(0.493 0.026 67)` | 67° | `0.1216` |
| `--kf-umber-600` | Secondary body prose (light) | `#52473D` | `oklch(0.402 0.022 65)` | 65° | `0.0664` |
| `--kf-espresso-600` | Control border (`≥3:1` UI dark) | `#8C7A6B` | `oklch(0.594 0.032 62)` | 62° | `0.2056` |
| `--kf-espresso-800` | Elevated panel (dark, `1.33:1` step) | `#3C2D24` | `oklch(0.313 0.028 52)` | 52° | `0.0297` |
| `--kf-espresso-900` | Roasted espresso (ink / inverse bg) | `#211712` | `oklch(0.219 0.023 48)` | 48° | `0.0098` |
| `--kf-espresso-950` | Dark roast press (CTA hover) | `#160F0B` | `oklch(0.175 0.020 45)` | 45° | `0.0054` |
| `--kf-bergamot-100` | Bergamot wash (editorial highlight) | `#F2E7CC` | `oklch(0.928 0.041 86)` | 86° | `0.8039` |
| `--kf-bergamot-400` | Yirgacheffe gold (dark-ground/tick) | `#DFB75E` | `oklch(0.793 0.123 84)` | 84° | `0.5036` |
| `--kf-bergamot-700` | Burnished ochre (gold text light) | `#7C5711` | `oklch(0.483 0.097 79)` | 79° | `0.1114` |
| `--kf-sidama-100` | Forest mist (EUDR badge surface) | `#E5EFE8` | `oklch(0.946 0.017 151)` | 151° | `0.8422` |
| `--kf-sidama-400` | Highland sage (EUDR dark ground) | `#94C9AA` | `oklch(0.798 0.075 154)` | 154° | `0.5100` |
| `--kf-sidama-700` | Sidama forest (EUDR verified light) | `#1D4D38` | `oklch(0.383 0.064 157)` | 157° | `0.0586` |
| `--kf-amber-100` | Saffron wash (warning tint) | `#F6E9D5` | `oklch(0.935 0.035 74)` | 74° | `0.8267` |
| `--kf-amber-400` | Warm amber (warning dark ground) | `#EBA85E` | `oklch(0.775 0.118 63)` | 63° | `0.4650` |
| `--kf-amber-700` | Burnt saffron (warning light) | `#7E470A` | `oklch(0.450 0.101 58)` | 58° | `0.0896` |
| `--kf-cherry-100` | Cherry husk wash (error tint) | `#F5E2DE` | `oklch(0.920 0.026 26)` | 26° | `0.7908` |
| `--kf-cherry-400` | Ripe coral (error dark ground) | `#F2A294` | `oklch(0.768 0.100 28)` | 28° | `0.4680` |
| `--kf-cherry-700` | Coffee cherry oxide (error light) | `#9A2B1F` | `oklch(0.440 0.145 26)` | 26° | `0.0870` |
| `--kf-abay-100` | Blue Nile mist (Wire/CAD tint) | `#E2ECF2` | `oklch(0.937 0.015 234)` | 234° | `0.8257` |
| `--kf-abay-400` | Highland sky slate (info dark) | `#96C2E2` | `oklch(0.795 0.066 239)` | 239° | `0.5060` |
| `--kf-abay-700` | Abay slate-blue (info/Wire light) | `#264C68` | `oklch(0.405 0.067 240)` | 240° | `0.0658` |

> **Hue Separation Audit (≥15° rule):** Cherry (`26°`) ↔ Saffron/Amber (`58°–63°`: **`32°`** light / **`21°`** dark vs Gold `84°`) ↔ Bergamot Gold (`79°–84°`: **`21°`** light & dark) ↔ Sidama Forest (`154°–157°`: **`70°`**) ↔ Abay Slate (`234°–240°`: **`80°`**; `30°` clear of the `270°` violet ban).

### 2.2 Explicit Contrast Verification Matrix (Every Foreground / Background Pair)

| Foreground Token | Background Token | Usage Context | WCAG 2.2 Ratio | WCAG Grade | APCA `Lc` | APCA Check |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `#211712` (espresso-900) | `#FCF9F4` (parchment-0) | Input text, popover body | **16.72 : 1** | AAA | `+101` | Pass (`≥90` body) |
| `#211712` (espresso-900) | `#F7F3EB` (parchment-50) | Primary text, headings | **15.86 : 1** | AAA | `+98` | Pass (`≥90` body) |
| `#211712` (espresso-900) | `#EFEAE0` (parchment-100) | Card headings, price ledger | **14.65 : 1** | AAA | `+93` | Pass (`≥90` body) |
| `#211712` (espresso-900) | `#E7E0D3` (parchment-150) | Table header, sub-panel text | **13.38 : 1** | AAA | `+87` | Pass (`≥75` body) |
| `#52473D` (umber-600) | `#FCF9F4` (parchment-0) | Input helper text | **8.59 : 1** | AAA | `+89` | Pass (`≥75` body) |
| `#52473D` (umber-600) | `#F7F3EB` (parchment-50) | Secondary editorial prose | **8.15 : 1** | AAA | `+84` | Pass (`≥75` body) |
| `#52473D` (umber-600) | `#EFEAE0` (parchment-100) | Card descriptions, captions | **7.52 : 1** | AAA | `+79` | Pass (`≥75` body) |
| `#52473D` (umber-600) | `#E7E0D3` (parchment-150) | Table secondary cells | **6.87 : 1** | AA+ | `+74` | Pass (`≥60` labels) |
| `#6C6052` (umber-500) | `#F7F3EB` (parchment-50) | Placeholders, fine metadata | **5.53 : 1** | AA | `+74` | Pass (`≥60` labels) |
| `#6C6052` (umber-500) | `#EFEAE0` (parchment-100) | Timestamp, FX note | **5.10 : 1** | AA | `+69` | Pass (`≥60` labels) |
| `#6C6052` (umber-500) | `#E7E0D3` (parchment-150) | Inactive subtle label | **4.66 : 1** | AA | `+64` | Pass (`≥60` labels) |
| `#7B7062` (stone-500) | `#F7F3EB` (parchment-50) | Input / control border (UI) | **4.38 : 1** | AA UI | `+64` | Pass (`≥30` UI) |
| `#7B7062` (stone-500) | `#EFEAE0` (parchment-100) | Button / radio outline (UI) | **4.04 : 1** | AA UI | `+59` | Pass (`≥30` UI) |
| `#7B7062` (stone-500) | `#E7E0D3` (parchment-150) | Control border in well (UI) | **3.69 : 1** | AA UI | `+54` | Pass (`≥30` UI) |
| `#F7F3EB` (parchment-50) | `#211712` (espresso-900) | Primary CTA button, inverse H1 | **15.86 : 1** | AAA | `−99` | Pass (`≥90` body) |
| `#F7F3EB` (parchment-50) | `#3C2D24` (espresso-800) | Inverse panel heading | **11.90 : 1** | AAA | `−95` | Pass (`≥90` body) |
| `#E2D9C9` (parchment-200) | `#211712` (espresso-900) | Inverse secondary prose | **12.54 : 1** | AAA | `−83` | Pass (`≥75` body) |
| `#E2D9C9` (parchment-200) | `#3C2D24` (espresso-800) | Inverse panel body | **9.41 : 1** | AAA | `−79` | Pass (`≥75` body) |
| `#CBC0AF` (parchment-300) | `#211712` (espresso-900) | Inverse labels / legal footer | **9.78 : 1** | AAA | `−69` | Pass (`≥60` labels) |
| `#CBC0AF` (parchment-300) | `#3C2D24` (espresso-800) | Inverse table metadata | **7.34 : 1** | AAA | `−65` | Pass (`≥60` labels) |
| `#8C7A6B` (espresso-600) | `#211712` (espresso-900) | Inverse control border (UI) | **4.27 : 1** | AA UI | `−38` | Pass (`≥30` UI) |
| `#8C7A6B` (espresso-600) | `#3C2D24` (espresso-800) | Inverse panel control border | **3.21 : 1** | AA UI | `−34` | Pass (`≥30` UI) |
| `#3C2D24` (espresso-800) | `#211712` (espresso-900) | Dark panel separation step | **1.33 : 1** | Panel OK | — | Clears `≥1.3:1` rule |
| `#DFB75E` (bergamot-400) | `#211712` (espresso-900) | Dark-ground accent / focus / tick | **9.26 : 1** | AAA | `−65` | Pass (`≥60` labels/icons) |
| `#DFB75E` (bergamot-400) | `#3C2D24` (espresso-800) | Dark panel harvest accent | **6.95 : 1** | AA+ | `−61` | Pass (`≥60` labels/icons) |
| `#211712` (espresso-900) | `#DFB75E` (bergamot-400) | Inverse-section gold button | **9.26 : 1** | AAA | `+63` | Pass (`≥60` UI/CTA) |
| `#7C5711` (bergamot-700) | `#F7F3EB` (parchment-50) | Light-ground gold text / link | **5.88 : 1** | AA+ | `+75` | Pass (`≥75` body/link) |
| `#7C5711` (bergamot-700) | `#EFEAE0` (parchment-100) | Card harvest link | **5.43 : 1** | AA+ | `+70` | Pass (`≥60` labels) |
| `#7C5711` (bergamot-700) | `#F2E7CC` (bergamot-100) | Highlighted harvest callout | **5.29 : 1** | AA+ | `+68` | Pass (`≥60` labels) |
| `#1D4D38` (sidama-700) | `#F7F3EB` (parchment-50) | EUDR verified link / icon / ring | **8.74 : 1** | AAA | `+86` | Pass (`≥75` body) |
| `#1D4D38` (sidama-700) | `#E5EFE8` (sidama-100) | EUDR verified badge text | **8.22 : 1** | AAA | `+81` | Pass (`≥75` body) |
| `#F7F3EB` (parchment-50) | `#1D4D38` (sidama-700) | Filled verified EUDR stamp | **8.74 : 1** | AAA | `−88` | Pass (`≥75` body) |
| `#94C9AA` (sidama-400) | `#211712` (espresso-900) | EUDR verified on dark band | **9.36 : 1** | AAA | `−66` | Pass (`≥60` labels/icons) |
| `#7E470A` (amber-700) | `#F7F3EB` (parchment-50) | Warning text / icon (light) | **6.80 : 1** | AA+ | `+79` | Pass (`≥75` body) |
| `#7E470A` (amber-700) | `#F6E9D5` (amber-100) | Fee pass-through / FX alert box | **6.28 : 1** | AA+ | `+74` | Pass (`≥60` labels) |
| `#EBA85E` (amber-400) | `#211712` (espresso-900) | Warning on dark band | **8.61 : 1** | AAA | `−62` | Pass (`≥60` labels/icons) |
| `#9A2B1F` (cherry-700) | `#F7F3EB` (parchment-50) | Error / 1106 block / focus err | **6.92 : 1** | AA+ | `+79` | Pass (`≥75` body) |
| `#9A2B1F` (cherry-700) | `#F5E2DE` (cherry-100) | GeoJSON error banner text | **6.14 : 1** | AA+ | `+71` | Pass (`≥60` labels) |
| `#F7F3EB` (parchment-50) | `#9A2B1F` (cherry-700) | Destructive confirm button | **6.92 : 1** | AA+ | `−73` | Pass (`≥60` CTA) |
| `#F2A294` (cherry-400) | `#211712` (espresso-900) | Error on dark band | **8.66 : 1** | AAA | `−62` | Pass (`≥60` labels/icons) |
| `#264C68` (abay-700) | `#F7F3EB` (parchment-50) | Wire / CAD / FX status (light) | **8.19 : 1** | AAA | `+84` | Pass (`≥75` body) |
| `#264C68` (abay-700) | `#E2ECF2` (abay-100) | Wire / FX retention badge text | **7.56 : 1** | AAA | `+78` | Pass (`≥75` body) |
| `#96C2E2` (abay-400) | `#211712` (espresso-900) | Wire / CAD info on dark band | **9.30 : 1** | AAA | `−66` | Pass (`≥60` labels/icons) |

> **HARD FAIL GUARD:** `#DFB75E` (bergamot-400) on `#F7F3EB` (parchment-50) measures **`1.71:1` — FORBIDDEN** for text, links, icons, or required UI borders on light grounds. Use `#7C5711` (bergamot-700, `5.88:1`) on light surfaces; reserve `#DFB75E` exclusively for dark Espresso grounds, decorative `1px` ticks, or fills carrying `#211712` ink.

### 2.3 Semantic Token Layer (`app/globals.css` Reference Contract)

```css
:root {
  /* Tier 2 — Semantic Roles (Light Parchment Default) */
  --color-bg-canvas: var(--kf-parchment-50);
  --color-bg-surface: var(--kf-parchment-100);
  --color-bg-elevated: var(--kf-parchment-0);
  --color-bg-well: var(--kf-parchment-150);

  --color-text-primary: var(--kf-espresso-900);
  --color-text-secondary: var(--kf-umber-600);
  --color-text-muted: var(--kf-umber-500);
  --color-text-inverse: var(--kf-parchment-50);

  --color-action-bg: var(--kf-espresso-900);
  --color-action-bg-hover: var(--kf-espresso-950);
  --color-action-fg: var(--kf-parchment-50);
  --color-accent-gold-ink: var(--kf-bergamot-700);
  --color-accent-gold-fill: var(--kf-bergamot-400);
  --color-accent-gold-tint: var(--kf-bergamot-100);

  --color-border-hairline: var(--kf-stone-200);
  --color-border-control: var(--kf-stone-500);
  --color-focus-ring: var(--kf-sidama-700);
  --color-focus-ring-error: var(--kf-cherry-700);

  --color-status-verified-fg: var(--kf-sidama-700);
  --color-status-verified-bg: var(--kf-sidama-100);
  --color-status-warning-fg: var(--kf-amber-700);
  --color-status-warning-bg: var(--kf-amber-100);
  --color-status-danger-fg: var(--kf-cherry-700);
  --color-status-danger-bg: var(--kf-cherry-100);
  --color-status-info-fg: var(--kf-abay-700);
  --color-status-info-bg: var(--kf-abay-100);

  /* Browser Surfaces */
  --color-selection-bg: var(--kf-bergamot-100);
  --color-selection-fg: var(--kf-espresso-900);
  caret-color: var(--kf-espresso-900);
}

.surface-inverse {
  --color-bg-canvas: var(--kf-espresso-900);
  --color-bg-surface: var(--kf-espresso-800);
  --color-bg-elevated: var(--kf-espresso-800);
  --color-text-primary: var(--kf-parchment-50);
  --color-text-secondary: var(--kf-parchment-200);
  --color-text-muted: var(--kf-parchment-300);
  --color-action-bg: var(--kf-bergamot-400);
  --color-action-fg: var(--kf-espresso-900);
  --color-border-hairline: rgba(223, 183, 94, 0.28);
  --color-border-control: var(--kf-espresso-600);
  --color-focus-ring: var(--kf-bergamot-400);
  --color-status-verified-fg: var(--kf-sidama-400);
  --color-status-warning-fg: var(--kf-amber-400);
  --color-status-danger-fg: var(--kf-cherry-400);
  --color-status-info-fg: var(--kf-abay-400);
}
```

*(Note: Never use `alpha` overlays behind text without checking worst-case rendered contrast. Over photographs, enforce a bottom-up linear scrim `linear-gradient(to top, rgba(22,15,11,0.88) 0%, rgba(22,15,11,0.45) 55%, rgba(22,15,11,0) 100%)` before placing `#F7F3EB` text.)*

---

## 3. Typography System (`next/font/google`) & Amharic v1.1 Headroom

### 3.1 Deliberate Family Pairing (Max 3 Active Families on EN)

| Role | Google Font (`next/font/google`) | Loaded Weights & Style | CSS Variable | Strict Usage Boundary |
| :--- | :--- | :--- | :--- | :--- |
| **Display Serif** | `Cormorant Garamond` | `400`, `500`, `600`, `italic 400` | `--font-display` | Hero H1, chapter H2, large lot monograph titles, pull quotes **ONLY at `≥24px` (`1.5rem`)**. Never body, buttons, or UI chrome. Weight `500+` under `36px` so thin strokes survive low-DPI Android. |
| **UI & Body Sans** | `Plus Jakarta Sans` | `400`, `500`, `600`, `700` | `--font-sans` | All body prose, navigation, buttons, forms, badges, tables, cards, modals, H3–H5 headings. High x-height, warm humanist geometry. |
| **Tabular Data Mono** | `IBM Plex Mono` | `400`, `500` | `--font-mono` | **Real quantitative/audit data ONLY (never costume!):** FOB USD/kg & ETB/kg prices, minor-unit ledger lines (`santim`/`cents`), SCA scores (`88.25`), WGS84 GPS polygon coords (`6.1619° N, 38.2054° E`), Directive `1106/2025` license IDs, moisture/screen specs, FX quote timestamps, idempotency/invoice IDs. Always `font-variant-numeric: tabular-nums`. |
| **Ethiopic Fallback (v1.1)** | `Noto Sans Ethiopic` | `400`, `500`, `600`, `700` (`preload: false` on EN) | `--font-ethiopic` | Automatically included in font stacks (`var(--font-sans-active), var(--font-ethiopic), system-ui`). Deferred on EN `/checkout` to protect the `<=120KB` gzip budget; preloaded only on `lang="am"` routes. |

```ts
// Stack definitions
// --font-display-stack: var(--font-cormorant), var(--font-ethiopic), Georgia, serif;
// --font-sans-stack:    var(--font-jakarta), var(--font-ethiopic), ui-sans-serif, system-ui, sans-serif;
// --font-mono-stack:    var(--font-ibm-mono), var(--font-ethiopic), ui-monospace, monospace;
```

**Performance Split:** On `/checkout` and operational dashboard routes, omit `Cormorant Garamond` preload so critical woff2 stays minimal on Addis 3G. Always `display: 'swap'`. Apply `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;` **once on `<html>`**, never per component.

### 3.2 Semantic Type Scale (Ratio ≈ 1.25 Major Third UI / Editorial Jump for Display)

| Role | Element | Size (`rem` / `1440px` → `390px`) | Weight | Unitless Line-Height (EN) | `:lang(am)` Line-Height (+15–20%) | Tracking (`em`) | Wrap / Features |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Hero Display** | `h1` | `clamp(2.5rem, 6.2vw, 5.25rem)` (`84px → 40px`) | `500` | `1.06` | `1.28` | `-0.025em` (`0` in AM) | `text-wrap: balance` |
| **Statement H2** | `h2.statement` | `clamp(2rem, 4.4vw, 4rem)` (`64px → 32px`, max 1/page) | `500` | `1.10` | `1.32` | `-0.02em` (`0` in AM) | `text-wrap: balance` |
| **Chapter H2** | `h2` | `clamp(1.75rem, 3.6vw, 3rem)` (`48px → 28px`) | `500` | `1.14` | `1.35` | `-0.015em` (`0` in AM) | `text-wrap: balance` |
| **Section / Card H3** | `h3` | `clamp(1.25rem, 1.8vw, 1.5rem)` (`24px → 20px`) | `600` (sans) / `500` (serif ≥24) | `1.25` | `1.45` | `-0.01em` (`0` in AM) | `text-wrap: balance` |
| **Lead Paragraph** | `p.lead` | `1.25rem → 1.125rem` (`20px → 18px`) | `400` | `1.55` | `1.80` | `0` | `max-width: 60ch`, `pretty` |
| **Body Default** | `p` | `1.0625rem` desktop / `1rem` mobile (`17px / 16px`) | `400` | `1.58` | `1.85` | `0` | `max-width: 65ch`, `pretty` |
| **UI / Table / Button** | `button, td, label` | `0.9375rem` (`15px` btn) / `0.875rem` (`14px` table) | `500` / `400` | `1.40` | `1.65` | `0` | `min-height: 44px` interactive |
| **Input Text** | `input, select` | **`1rem` (`16px` hard floor on mobile!)** | `400` | `1.40` | `1.65` | `0` | Prevents iOS Safari auto-zoom |
| **Ledger / Mono Data** | `.data-mono` | `0.875rem` (`14px`) / `1.125rem` (FOB hero price) | `500` / `400` | `1.40` | `1.65` | `0` | `tabular-nums`, `<bdi>` mixed |
| **Caption / Metadata** | `small, .meta` | `0.8125rem` (`13px` **hard floor!**) | `500` / `400` | `1.45` | `1.70` | `0.01em` (`0` in AM) | Never `<13px`, sentence case |

### 3.3 Amharic / Ethiopic (`Noto Sans Ethiopic`) Box-Clipping Prevention Rules
1. **Never fix vertical height** on text containers (`buttons`, `badges`, `nav links`, `tabs`, `table rows`, `cards`). Use `min-height` + generous `padding-block` (`>=10px` badges, `>=12px` buttons, `>=14px` table cells).
2. **Never clip Fidel ascenders/descenders** with `overflow: hidden` on single-line text boxes without extra `padding-block: 4px`.
3. **Disable `text-box: trim-both cap alphabetic`** under `:lang(am)` (Fidel lacks Latin cap/alphabetic metrics).
4. **Reset `letter-spacing: 0`** under `:lang(am)` — negative or positive Latin tracking tears apart Ethiopic glyph rhythm.
5. **Measure expansion tolerance:** Amharic & translated UI strings average `+20–35%` vertical/visual width density; flex toolbars and header links must wrap cleanly or collapse into the mobile drawer at `<1024px` without ellipsis truncation of critical compliance labels (`EUDR Verified`, `Fee Pass-Through`).
6. **Natural punctuation:** Sentence case everywhere (no `UPPERCASE` labels), curly quotes (`“ ”`), en dash ranges (`5–50 bags`), non-breaking spaces between values and units (`15 kg`, `88.5 SCA`, `22,500 ETB`), straight quotes reserved only for code/GeoJSON.

---

## 4. Layout, Grid, Spacing, Radius & Elevation

- **Spacing Scale (`4px` base):** `--s-1: 4px` · `--s-2: 8px` · `--s-3: 12px` · `--s-4: 16px` · `--s-5: 24px` · `--s-6: 32px` · `--s-7: 48px` · `--s-8: 64px` · `--s-9: 96px` · `--s-10: 128px`.
- **Container & Grid:** `max-width: 1240px` centered with responsive gutter `--gut`: `24px` (`390px` mobile), `48px` (`768px` tablet), `80px` (`1440px` desktop). 12-column CSS Grid (`gap: 24px` desktop, `12px` mobile).
- **Vertical Section Rhythm:** Standard editorial section padding `--air-side`: `112px` desktop / `88px` tablet / `64px` mobile (never cramped SaaS `32px` bands). Heading-to-lead: `20px` (`16px` mobile). Lead-to-content: `48px` (`32px` mobile). **Always more space above a heading than below it.**
- **Radius Tokens (Restrained Editorial):**
  - `--r-img: 0px` (sharp museum-plate photography across editorial catalog; `4px` on small `64px` avatars/thumbnails only)
  - `--r-sm: 4px` (inputs, tags, verified stamps, badges)
  - `--r-md: 6px` (cards, tables, settlement lane panels)
  - `--r-lg: 8px` (modals, `<dialog>`, EUDR GeoJSON dossier drawer)
  - `--r-btn: 4px` (sharp architectural buttons — zero pill bubbles)
- **Elevation (Flat-First, Warm-Tinted Only):**
  - Level 0 (Page/Section): no shadow, background tone shift (`parchment-50` ↔ `parchment-100` ↔ `espresso-900`).
  - Level 1 (Card / Lane Option): `1px solid var(--color-border-hairline)` — **zero drop shadow** at rest; hover shifts border to `--color-border-control` (`#7B7062`) + subtle `0 6px 20px -8px rgba(33, 23, 18, 0.10)`.
  - Level 2 (Sticky Header / Popover / Modal `<dialog>`): `0 12px 32px -12px rgba(33, 23, 18, 0.16)` + `1px solid var(--color-border-hairline)`.
  - Zero-offset colored glow halos are **banned**. **Nested bordered cards are banned** (group internally via spacing and `1px` horizontal hairlines).

---

## 5. Icon Placement, Sizing & Brand Marks (`lucide-react`)

- **Icon Library:** `lucide-react` exclusively (single consistent line family).
- **Stroke & Style:** `strokeWidth={1.5}` across **all** sizes (optically paired with `Plus Jakarta Sans` `400–500` weight). Monochrome only (`currentColor` inheriting primary ink or single semantic fg token). **Zero rainbow icon tiles** (no green/orange/blue tinted icon boxes lined up side by side).
- **Sizing Scale:**
  - `14px`: inline beside `13px` badges/metadata (e.g., `ShieldCheck` inside `EUDR Verified`)
  - `16px`: buttons, nav dropdown chevrons, input adornments, table sort/status indicators
  - `20px`: key workflow steps, alert banner leading icon, mobile action bar icon
  - `24px`: modal close, mobile drawer toggle, standalone icon buttons (always inside **`>=44×44px`** hit target with `aria-label`)
  - `32px`: empty-state anchors ONLY (max 1 per empty panel)
- **Optical Alignment & Placement:**
  - Leading icons (status, identity, meaning) sit **`8px` (`gap-2`) left** of text; directional navigation arrows (`ArrowRight`, `ExternalLink`) sit **`8px` right** of text. Keep primary CTA buttons **text-only** (except download/external PDF dossier export which may carry 1 trailing icon).
  - Center icons vertically with the **text line box center**, using `shrink-0` so long Amharic/English labels never crush glyphs.
  - Decorative icons get `aria-hidden="true"`. Emoji are **banned** as UI icons.
- **Partner Payment Marks (Telebirr, Chapa, Stripe, CBE):** Keep real partner marks nominative inside clean neutral `h-8` containers (`1px solid var(--color-border-hairline)`, `#FCF9F4` backing). Never redraw, imitate, or tint third-party marks.

---

## 6. Motion Choreography & Addis 3G Data-Saver Mode

### 6.1 Easing & Timing Tokens (Framer Motion / CSS)
- **Micro-interaction curve:** `--ease-micro: cubic-bezier(0.22, 1, 0.36, 1)` (crisp damped arrival, zero bouncy overshoot)
- **Editorial reveal curve:** `--ease-editorial: cubic-bezier(0.16, 1, 0.3, 1)` (silk deceleration suited to archival typography)
- **Micro interactions (hover, press, tab underline, toggle):** **`180ms`** (`--dur-micro: 180ms`). Active button press scale: `0.985` (`100ms`).
- **Editorial reveals (hero arrival, chapter image parallax, lot monograph reveal):** **`480–700ms`** (`--dur-reveal: 560ms`, stagger `60ms` max across 3 siblings, `viewport={{ once: true, amount: 0.2 }}`).
- **Authored Signature Moment (1 per page):** On the flagship storefront `/`, a scroll-driven highland elevation sequence (`transform: translate3d` + `clip-path` image aperture reveal on GPU-composited layers only; CSS `animation-timeline: view()` progressive enhancement with static fallback) moving seamlessly from parchment tasting note to the inverse Espresso origin plate. Never animate `width`, `height`, `top`, `left`, or layout-thrashing properties.
- **Bundle Rule (Hard Budget):** **Zero Framer Motion imports on `/checkout`, `/orders`, or `/dashboard`** — use pure CSS transitions (`180ms`) there to stay comfortably under **`<=120KB` gzip checkout JS**.

### 6.2 `prefers-reduced-motion: reduce` Instant State Parity
- Wrap all parallax, scroll-scrubbed transforms, `clip-path` reveals, and slide/scale choreography inside `@media (prefers-reduced-motion: no-preference)` (and Framer Motion `<MotionConfig reducedMotion="user">`).
- Under reduced motion: final `opacity: 1; transform: none; clip-path: none;` immediately on paint — zero blank waiting, zero flashing. Keep functional loading spinners and instant focus rings intact.

### 6.3 Addis Ababa 3G Data-Saver Mode (`data-saver="on"`)
First-class manual toggle visible in the global header/footer **AND** auto-defaulted when `navigator.connection?.saveData === true` or `effectiveType` is `'2g' | 'slow-2g'` (user toggle always wins & persists in `localStorage` without layout shift):

| Layer | Standard Mode | Addis 3G Data-Saver Mode (`data-saver="on"`) |
| :--- | :--- | :--- |
| **Hero Media** | Scroll-scrubbed editorial `<picture>` (AVIF/WebP) + ambient loop poster | **Single static high-craft AVIF/WebP poster (`<=90KB`)**; zero video, zero autoplay |
| **Parallax / Blur** | GPU `transform` parallax + subtle image aperture | Disabled (`transform: none`, `backdrop-filter: none`, `filter: none`) |
| **Catalog Images** | Responsive `srcset`, `loading="lazy"` below fold | Lowest crisp breakpoint (`400w`–`640w` WebP, `q=65`), explicit `width/height` (CLS `0`) |
| **Editorial Fonts** | `Cormorant Garamond` + `Plus Jakarta Sans` + `IBM Plex Mono` | Same layout/typography hierarchy (keeps luxury brand intact — fallback metrics matched via `size-adjust` to prevent CLS; optional system fallback if offline) |
| **Tibeb Rules & Spacing** | `1px` hairlines, full Parchment/Espresso palette | **100% preserved** — luxury feel comes from color, ratio, and type, not heavy JS/video |

---

## 7. Ethical UX Psychology & 3-Lane Settlement Rules

1. **Hick's Law (Decision Compression):**
   - Primary header navigation: **`<=5` single-word links** (`Lots`, `Origins`, `Compliance`, `Roasters`, `Orders` — plus **1** primary action CTA or `Sign in`, collapsing cleanly on mobile).
   - Pricing / plan tiers: **`<=3` tiers** (e.g., Addis Cafe Starter `0% + 2,500 ETB/mo` SaaS · Transactional `3.5%` optional · Global Direct-Trade `4.5%` sample/dossier + Wire/LC workflow).
   - Hero actions: **1** primary filled button (`Explore Harvest Lots`) + **1** quiet underline text link (`Order $150 Sample Box` or `See EUDR Passport`).
2. **von Restorff Focal Isolation:** Exactly **one** filled high-contrast primary button per viewport. Secondary actions use `1px solid var(--color-border-control)` outline or plain underlined `.link` (never competing colored pills).
3. **Fitts's Law & Addis Mobile Ergonomics:** All touch targets **`>=44×44px`** (minimum `8px` gap between adjacent interactive targets). On `<640px` mobile, pin the single checkout/order action bar (`nav.actionbar`, `min-height: 56px + env(safe-area-inset-bottom)`) in the **lower thumb zone**, auto-hiding while typing or when the same button is visible in `<main>`.
4. **Price Transparency Before Commit:**
   - Every checkout summary **before** the submit button displays: **Item subtotal** (`bigint` minor units formatted with ISO currency + `tabular-nums`), **FX snapshot reference** (e.g., `Ref: 165.00 ETB/USD · CBE quoted 14:02 EAT · locks 15 min`), **Shipping / Dossier fee**, **Payment Rail Fee**, and **Grand Total**.
   - **Never hide fees until post-click.** Server recomputes inside DB transaction; quote >15 min old displays an honest inline `STALE_FX` refresh prompt (not silent price drift).
5. **Lane A Fee-Pass-Through Disclosure (Chapa vs. Telebirr vs. Bank Transfer):**
   - Present the 3 Lane A options side-by-side in clean hairline rows (radio selection, never nested boxes):
     - **Telebirr Direct (`0.5%–0.8%` rail fee)** — lowest cost, merchant-ready adapter slot.
     - **CBE / Local Bank Transfer (`0%` rail fee)** — manual proof verification notice (`awaiting_bank_confirm`).
     - **Chapa Sandbox (`2.5%` processing fee)** — explicit, plain-language **Fee Pass-Through Toggle** showing **both sides live before commit** (example on `22,500.00 ETB`):
       - *Buyer absorbs `2.5%` (+`562.50 ETB`)* → Buyer pays `23,062.50 ETB` · Roaster nets `22,500.00 ETB`
       - *Merchant absorbs `2.5%` (`0.00 ETB` added)* → Buyer pays `22,500.00 ETB` · Roaster nets `21,937.50 ETB`
   - **Zero confirm-shaming**, zero pre-checked surprise add-ons, clear neutral label naming who bears the fee.
6. **Lane B1 (`ENABLE_STRIPE_USD=false`) Honest Gate:** When `ENABLE_STRIPE_USD=false`, keep the `$150` Sample Box / EUDR Dossier checkout inspectable in **Sandbox Preview Mode** with an explicit Abay Slate informational banner (`USD card checkout is paused pending foreign-entity legal review — request an invoice via Wire/email`). Never show a fake working card form that silently errors.
7. **Lane B2 (Green-Lot Wire / CAD / LC) Non-Custodial Clarity:** Never imply Stripe accepts green-lot payments. Clearly state KaffaFlow does **not** hold custodial funds; buyers wire directly into the licensed exporter's Ethiopian commercial bank FX account (`50%` FX retention / `50%` ETB conversion per NBE directives, `FXD/04/2026` forward-hedging log ready).
8. **Honest Scarcity & Compliance Trust Signals:**
   - Show **real database inventory only** (`4 of 12 × 60kg bags available · 2025/26 Main Harvest`). Zero fake countdown timers, zero `"3 roasters viewing now"`, zero fabricated scarcity badges, zero fake reviews.
   - Pair every compliance badge with **verifiable artifact links + redundant icon/text cue** (`ShieldCheck` + `EUDR Verified · 18 polygon vertices` · `AlertTriangle` + `License expires in 28 days` · `OctagonX` + `Blocked: Missing lab cert (1106/2025)`). Never convey status by color alone (WCAG 1.4.1).
9. **Forms & Recovery:** Validate on submit (never disable submit blindly before interaction), inline `.field__error` linked via `aria-describedby` + Cherry focus ring (`#9A2B1F`), preserve `idempotencyKey` and user input on Addis 3G timeouts with clear *"Retry safely — you won't be charged twice"* recovery copy.

---

## 8. Checkable Visual & UX `bar.md` Targets (Binary `PASS`/`FAIL`)

Used directly by `frontend-motion-engineer` (build gate) and `design-loop` Craft Critic on rendered `1440px` and `390px` screenshots:

| # | Checkable Target | Threshold / Metric | Pass Criteria |
| :---: | :--- | :--- | :--- |
| 1 | **Palette & Polarity Discipline** | `0` violet hues (`270°–330°`); `0` `#FFFFFF`/`#000000` backgrounds | Parchment `#F7F3EB` canvas (`>=55%` area light views), Espresso `#211712` inverse chapters only |
| 2 | **Contrast Gate (WCAG 2.2 + APCA)** | Body `>=4.5:1` (`Lc >=75`), UI/Large `>=3:1` (`Lc >=60` labels), Focus `>=3:1` | `0` instances of `#DFB75E` text on light backgrounds; `0` failing pairs in computed CSS |
| 3 | **Editorial Type & Amharic Headroom** | `Cormorant Garamond` `>=24px` only; body `16–17px`; measure `<=65ch`; captions `>=13px`; inputs `>=16px` mobile | Zero clipped glyphs under simulated `lang="am"` (`+20%` line-height, `min-height` controls, `0` negative tracking) |
| 4 | **Monospace Restraint** | `IBM Plex Mono` strictly on numbers/coords/IDs/timestamps | `0` mono nav links, headings, or decorative eyebrows; `100%` prices use `tabular-nums` |
| 5 | **Hick's & von Restorff Caps** | `<=5` primary nav items · `<=3` pricing tiers · **`1`** filled primary CTA per viewport | Count verified on `1440px` & `390px` screenshots; secondary actions outline/link only |
| 6 | **Mobile Touch & Reflow Floor** | All interactive hit areas `>=44×44px` (`>=8px` spacing); `0` horizontal overflow at **`320px` & `390px`** | Playwright bounding-box & scrollWidth check passes; sticky bar sits in lower thumb zone |
| 7 | **Zero Anti-Slop Artifacts** | `0` eyebrow kickers · `0` `01/02/03` decorative numerals · `0` nested bordered cards · `0` side-stripe card bars · `0` emoji UI icons · `0` gradient text | Visual inspection + grep confirms clean surfaces & single-stroke `lucide-react` `1.5` icons |
| 8 | **Addis 3G & Motion Budget** | Checkout route JS **`<=120KB` gzip** · Hero static poster **`<=90KB` AVIF/WebP** · `CLS <=0.05` | `prefers-reduced-motion` + `data-saver="on"` render complete hero/catalog with `0` video/blur/parallax |
| 9 | **Ethical Checkout Transparency** | Live FX timestamp + lock window + fee breakdown + Lane A Chapa pass-through toggle visible pre-submit | User can compare buyer-vs-merchant `2.5%` fee impact before commit; `0` hidden fees or fake urgency |

---

## 9. Photography, Illustration & Media Art-Direction Brief

*(Real highland photography carries KaffaFlow's luxury voice — never generic coffee-shop stock, latte-art clichés, or shiny AI renders.)*

1. **Lighting & Tone:** Natural early-morning Ethiopian highland diffused daylight (slightly warm D55, matte shadows matching Parchment `#F7F3EB` and deep Espresso `#211712`). Film-like restrained grain, zero neon HDR saturation.
2. **Core Shot List (MVP Seed Assets):**
   - **Hero Plate (`16:9` desktop / `4:5` mobile crop + static poster `<=90KB` AVIF/WebP):** Overhead/three-quarter wide shot of washed Ethiopian parchment coffee beans drying on raised bamboo beds in Yirgacheffe mist — calm negative space bottom-left for `Cormorant Garamond` headline over soft Espresso scrim.
   - **Lot Specimen Plates (`4:5` vertical portrait, sharp `0px` corners):** Macro washed green Grade-1 beans beside hand-written parchment tag & brass cupping spoon on dark basalt stone.
   - **Origin / Washing Station Portraits (`3:2` landscape):** Real washing channel water flow, shade-grown Sidama canopy (`EUDR` narrative proof), Q-grader cupping table.
   - **Pinterest / Stage 3 Social Pins (`2:3` vertical, `1000×1500px`):** Editorial harvest dossier cards legible at `236px` mobile feed width.
3. **Technical Delivery:** Serve via `<picture>` (`AVIF` → `WebP` → `JPEG` fallback), explicit `width`/`height` attributes (zero CLS), dominant-color CSS background (`#EFEAE0` or `#211712`) while loading, descriptive `alt` text on content photos, `alt=""` on decorative textures.
4. **Placeholder Rule:** Any unshot asset during MVP scaffolding must be flagged `[needs licensed Ethiopian origin photography]` in the media brief—never shipped with broken URLs or unrelated stock.
