---
version: "1.0"
name: Fondeo Design System
status: active — replaces the previous panel tokens
updated: 2026-12-11
reference: public observation of anthropic.com (principles and rhythm only — no asset, no copy, no code, no font taken from it)
license_note: Recia and Supreme are served through Fontshare; font binaries are not committed to the public repository.

colors:
  # Brand palette — the four values are fixed, everything else is derived
  canvas: "#222831"
  surface: "#393E46"
  surface-hover: "#434850"
  accent: "#948979"
  ink: "#DFD0B8"

  # Text roles (see the measured table below)
  ink-muted: "#C2B7A6"
  ink-subtle: "#B9AE9D"
  ink-faint: "#948979"        # accent, non-text only

  # Rules
  hairline: "rgba(223,208,184,0.12)"
  hairline-strong: "rgba(223,208,184,0.20)"

  # Status (measured, never decorative)
  danger: "#EC9A8C"
  success: "#8FB39A"
  warning: "#E4C081"

typography:
  display-xl: { family: Recia, size: 56px, weight: 400, line-height: 1.05, letter-spacing: -0.02em }
  display:    { family: Recia, size: 44px, weight: 400, line-height: 1.1,  letter-spacing: -0.02em }
  h1:         { family: Recia, size: 32px, weight: 400, line-height: 1.2,  letter-spacing: -0.02em }
  h2:         { family: Recia, size: 24px, weight: 400, line-height: 1.25, letter-spacing: -0.01em }
  h3:         { family: Recia, size: 19px, weight: 400, line-height: 1.3,  letter-spacing: -0.01em }
  lead:       { family: Supreme, size: 19px, weight: 400, line-height: 1.5,  letter-spacing: 0 }
  body:       { family: Supreme, size: 16px, weight: 400, line-height: 1.6,  letter-spacing: 0 }
  body-sm:    { family: Supreme, size: 14px, weight: 400, line-height: 1.55, letter-spacing: 0 }
  caption:    { family: Supreme, size: 13px, weight: 400, line-height: 1.5,  letter-spacing: 0.01em }
  micro:      { family: Supreme, size: 11px, weight: 400, line-height: 1.5,  letter-spacing: 0.05em, transform: uppercase }
  figure:     { family: Recia, size: 16px, weight: 400, line-height: 1.3,  font-variant-numeric: tabular-nums }
rounded:
  none: 0px
  xs: 4px
  sm: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 999px

spacing:
  base: 4px
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
  xxxl: 64px
  section: 96px
  gutter-marketing: 80px
  gutter-app: 24px

components:
  button-primary:   { bg: ink, fg: canvas, radius: xl, height: 40px, padding: "12px 20px", typography: body-sm }
  button-secondary: { bg: transparent, fg: ink, border: "1px solid accent", radius: xl, height: 40px, padding: "12px 20px" }
  button-quiet:     { bg: transparent, fg: ink-muted, radius: xl, height: 40px, padding: "12px 12px" }
  button-destructive: { bg: transparent, fg: danger, border: "1px solid danger", radius: xl, height: 40px }
  input:            { bg: surface, fg: ink, border: "1px solid hairline", radius: sm, height: 40px, font-size: 16px }
  table-row:        { height: 44px, border-bottom: "1px solid hairline" }
  card:             { bg: surface, fg: ink, radius: lg, padding: 24px, shadow: none }
  badge:            { bg: transparent, border: "1px solid hairline-strong", fg: ink-muted, radius: full, padding: "2px 10px", typography: micro }
  tab:              { bg: transparent, fg: ink-muted, radius: full, height: 32px, active-bg: surface, active-fg: ink }
  dialog:           { bg: surface, fg: ink, radius: xl, padding: 24px, shadow: none }
---

# Fondeo Design System

## What this is

A quiet, warm, dark interface built on paper-like values instead of chrome. Four colours
only, two typefaces, no shadows. The screen is charcoal `#222831`, text is cream
`#DFD0B8`, and the only warm mid-tone `#948979` is used as **structure** — rules, borders,
icons, focus — never as small text, because it measures 4.32:1 on the canvas.

The interface is not the product. What carries Fondeo is the **number**: a price, a
balance, a quota. Everything else steps back.

### What we take from the reference, and what is ours

| Taken (principle, not asset) | Ours (Fondeo) |
|---|---|
| A strict, low-density grid; hairline rules instead of shadows | Dark-first surfaces. The reference is light paper; Fondeo is charcoal, because resellers work at night and money screens should not glare |
| Recia headings paired with Supreme regular body copy | **Recia** for titles and **Supreme Regular** for body text, labels and forms |
| Ink bands framing the page | The inverse: our page *is* the band, cards are one tone step up |
| Small, quiet controls | **Bigger than the reference**: 40 px visual, 44 px hit area. Our users are on phones |
| Collage artwork carrying all the colour | No artwork. Colour appears only in a status (danger/success/warning) that means something |

Nothing is copied: no Anthropic asset, copy, code, font or layout file. The four palette
values come from the founder's palette; the two faces are OFL/FFL and self-hosted.

## Colours

### Measured contrast (WCAG 2.2, computed on the actual pairs)

| Foreground | Background | Ratio | Allowed use |
|---|---|---|---|
| `ink` #DFD0B8 | canvas #222831 | **9.78** | any text |
| `ink` #DFD0B8 | surface #393E46 | **7.10** | any text |
| `ink-muted` #C2B7A6 | canvas | **7.50** | any text |
| `ink-muted` #C2B7A6 | surface | **5.44** | any text |
| `ink-subtle` #B9AE9D | canvas | **6.78** | any text |
| `ink-subtle` #B9AE9D | surface | **4.92** | any text |
| `accent` #948979 | canvas | **4.32** | ⚠️ **non-text only** (icons, borders, focus) or large text ≥ 24 px |
| `accent` #948979 | surface | **3.13** | non-text only (≥ 3:1) |
| canvas on `accent` | — | **4.32** | ⚠️ no small label on an accent fill |
| `danger` #EC9A8C | surface | **4.90** | any text |
| `success` #8FB39A | surface | **4.65** | any text |
| `warning` #E4C081 | surface | **6.23** | any text |

Consequences, not opinions:

- **The primary button is cream, not accent.** `ink` fill + `canvas` label = 9.78:1. An
  accent-filled button with a small label measures 4.32:1 and is forbidden.
- **`accent` is a structural colour.** Borders, 1 px rules, icon strokes, focus ring.
- A muted caption on a card uses `ink-muted` (5.44), never `accent` (3.13).

### Rules

- One canvas, one surface step, one hover step. Nothing else, except status.
- Status colours carry meaning only. No decorative colour, ever.
- Hairlines are `rgba(223,208,184,0.12)`; strong rules `0.20`.
- No gradient, no glow, no coloured shadow, no glass.

## Typography

Two families, one regular weight on the public homepage:

- **Recia Regular (400)** for all headings and display titles.
- **Supreme Regular (400)** for paragraphs, navigation, labels, buttons, lists, FAQ answers and other interface text.
- Prices and other figures use Recia Regular with `font-variant-numeric: tabular-nums`.

Both families are served through the Fontshare CSS API. Do not commit font binaries to the public repository; keep the family names and weights in the design tokens aligned with the deployed CSS.

```css
@import url('https://api.fontshare.com/v2/css?f[]=recia@400&f[]=supreme@400&display=swap');
```

### Scale

| Token | Family | Weight | Use |
|---|---|---:|---|
| `display-xl` | Recia | 400 | marketing hero |
| `display` | Recia | 400 | section opener |
| `h1` | Recia | 400 | page title |
| `h2` | Recia | 400 | section title |
| `h3` | Recia | 400 | card title, FAQ question |
| `lead` | Supreme | 400 | intro paragraph |
| `body` | Supreme | 400 | default text |
| `body-sm` | Supreme | 400 | lists, FAQ answer, controls |
| `caption` | Supreme | 400 | dates, meta, helper text |
| `micro` | Supreme | 400 | compact uppercase label |
| `figure` | Recia | 400 | prices, balances, quotas |

### Text rules

- Use only weight 400 on the public homepage; hierarchy comes from size, spacing and colour.
- No synthetic bold. Do not request a font weight that is not loaded.
- No uppercase except `micro`, and never on body or form labels.
- Every changing number uses `font-variant-numeric: tabular-nums`.
- Money is always rendered with its currency; never sum two currencies into one figure.
- French copy, typographic characters: « », —, …, non-breaking space before : ! ? %.
- Labels end without a period. Short strings never end with a period.

## Layout

Two modes, one grid.

**Persuade** (landing, pricing, waitlist): 1280 px column, 80 px gutters, 96 px between
sections. Generous, editorial.

**Operate** (panel, admin console): full viewport, sidebar 240–280 px, content capped
around 1600 px, 24 px page padding, 8 px base rhythm, 44 px table rows. Dense but never
cramped.

- 4 px base unit; steps 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96.
- Space groups before drawing lines: gap between groups ≥ 2× the gap inside a group.
- One alignment edge per block. Figures align right, labels left, icons in one column.
- Breakpoints come from content: 360 / 768 / 1280. Nothing wider is optimised.

## Elevation and shape

No shadow anywhere. Depth is tone: canvas → surface → hover.

| Token | Value | Use |
|---|---|---|
| `xs` | 4px | badges, chips |
| `sm` | 8px | inputs, small buttons |
| `md` | 10px | — (legacy; not used by buttons) |
| `lg` | 12px | cards |
| `xl` | 16px | buttons, dialogs, sheets |
| `full` | 999px | tabs, pills |

Nested radius = outer − padding, minimum 4. Buttons and inputs share one control radius.

## Motion

- Feedback (hover, press): 120 ms, `cubic-bezier(.2,0,0,1)`.
- Enter (dialog, drawer, toast): 200 ms, same curve. Exit: 140 ms.
- Transition colour, background, border, opacity and transform only. Never width, height,
  top, left.
- No loop, no pulse, no parallax, no hover scale.
- `prefers-reduced-motion: reduce` removes every entrance.

## Components

Every component ships with: default, hover (colour step only), focus-visible (2 px accent
ring, 2 px offset), active, disabled (40 % ink), loading, empty, error, success.

| Component | Spec |
|---|---|
| Button primary | `ink` fill, `canvas` text, 40 px, radius 16, 12×20 padding |
| Button secondary | transparent, 1 px `accent`, `ink` text, radius 16 |
| Button quiet | transparent, `ink-muted` text, no border, radius 16 |
| Button destructive | transparent, 1 px `danger`, `danger` text, radius 16 |
| Input | `surface` fill, 1 px `hairline`, 40 px, **16 px font on mobile** (prevents iOS zoom) |
| Select / combobox | same shell as input, chevron in `accent` |
| Table | 44 px rows, `hairline` bottom rule, header in `caption` + `ink-muted`, figures right-aligned with `figure` |
| Card | `surface`, radius 12, 24 padding, no shadow, no border |
| Stat card | label `caption` + big figure `figure` at 28 px, optional delta in `success`/`danger` with its comparison ("+12 % vs novembre") |
| Badge | 1 px `hairline-strong`, `ink-muted`, pill, uppercase `micro` |
| Tab | 32 px pill, inactive `ink-muted`, active `surface` + `ink` |
| Dialog | `surface`, radius 16, 24 padding, no shadow, 1 px `hairline`, backdrop `rgba(34,40,49,.72)` |
| Toast | `surface`, 1 px `hairline`, left border 2 px in status colour, auto-dismiss 5 s |
| Empty state | one sentence in `ink-muted`, one primary action, no illustration |

### Product rules that override any visual choice

- A destructive action asks for confirmation and, when the API requires it, a written
  reason. The reason is displayed in the audit trail.
- A one-time code (invitation, waitlist approval) is shown once, in a dialog, with a copy
  button and a warning that it cannot be shown again.
- Loading never moves the layout: reserve the row height, use a `surface` skeleton.
- Empty and error states always say what to do next.

## Accessibility floor

- Hit area ≥ 44 × 44 px on touch, even when the visual control is 40 px.
- Focus ring visible on every interactive element: 2 px `accent`, 2 px offset, never
  removed.
- Text contrast per the measured table. `accent` is never small text.
- Status is never carried by colour alone: icon or label beside it.
- Form errors sit under their field, in `danger`, with the field border also in `danger`.
- `prefers-reduced-motion` respected; no autoplaying motion.
- Keyboard: every action reachable, dialogs trap focus, `Escape` closes.

## Do / Don't

**Do**

- Use cream for anything that must be read, accent for anything that must be seen.
- Set every figure in Recia with `tabular-nums` and the currency beside it.
- Let hairlines group; let space separate.
- Keep one primary action per view.

**Don't**

- No accent-filled button with small text (4.32:1 — measured).
- No `accent` used as a caption colour on a card (3.13:1 — measured).
- No shadow, gradient, glow, glass, or coloured border as decoration.
- No third typeface, no extra weight, no synthetic bold.
- No emoji as an icon; icons are line icons at one stroke width.
- No uppercase except `micro`, and never two `micro` labels on the same screen.

## Migration from the current panel

The panel currently uses `#1f1e1c` canvas, `#292826` card and Inter. Replace in this order:

1. Fonts → Recia Regular for headings + Supreme Regular for other public-page text (Fontshare CSS API; do not commit font binaries).
2. Colours → canvas `#222831`, surface `#393E46`, text `#DFD0B8`, rules `rgba(223,208,184,.12)`.
3. Radii → 8 / 10 / 12 / 16 as per the table (the pill stays only on tabs and badges).
4. Numbers → `figure` + `tabular-nums` on every money and quota cell.
5. Remove every shadow and gradient left in the panel.

Keep the layout structure during the migration; change the surface, not the skeleton.
