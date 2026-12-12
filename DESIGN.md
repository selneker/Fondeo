---
version: "1.5"
name: Fondeo Design System
status: active — v1.5 keeps every v1.4 token and adds the nav-chip: the public header is now a solid canvas bar whose links are 32 px pills, with a full-screen mobile menu
updated: 2026-12-12
source_of_truth: the live site https://fondeo.store (our own tokens, measured from the rendered page) — no third-party asset, copy or code
license_note: Source Serif 4 and Figtree are both Google Fonts under the SIL Open Font License 1.1 — free to self-host and to redistribute. Nothing proprietary is needed any more.

colors:
  # Warm black ramp — measured on the live page (:root --g-50 … --g-900)
  canvas: "#1F1E1C"
  surface: "#3B3A38"
  surface-hover: "#434240"

  # Text roles (see the measured table below)
  ink: "#F8F7F4"
  ink-muted: "#BFBDBB"
  ink-subtle: "#A3A19F"      # canvas only, never on surface as small text
  ink-faint: "#878683"       # non-text only

  # Structure
  hairline: "rgba(248,247,244,0.14)"
  hairline-soft: "rgba(248,247,244,0.08)"
  border-control: "#535250"

  # Meaning
  accent: "#FFFFFF"      # focus ring, check marks, active state — no hue
  success: "#8BD5A0"
  danger: "#EC9A8C"

typography:
  display-xl: { family: "Source Serif 4", size: 104px, weight: 600, line-height: 0.98, letter-spacing: -0.035em }
  display:    { family: "Source Serif 4", size: 64px,  weight: 600, line-height: 1.02, letter-spacing: -0.03em }
  h1:         { family: "Source Serif 4", size: 40px,  weight: 600, line-height: 1.1,  letter-spacing: -0.02em }
  h2:         { family: "Source Serif 4", size: 36px,  weight: 500, line-height: 1.15, letter-spacing: -0.02em }
  h3:         { family: "Source Serif 4", size: 22px,  weight: 500, line-height: 1.25, letter-spacing: -0.01em }
  lead:       { family: "Source Serif 4", size: 24px,  weight: 400, line-height: 1.4,  letter-spacing: 0 }
  body:       { family: Figtree, size: 16px, weight: 400, line-height: 1.6,  letter-spacing: 0 }
  body-sm:    { family: Figtree, size: 15px, weight: 400, line-height: 1.55, letter-spacing: 0 }
  label:      { family: Figtree, size: 15px, weight: 500, line-height: 1.4,  letter-spacing: 0 }
  caption:    { family: Figtree, size: 13px, weight: 400, line-height: 1.5,  letter-spacing: 0.01em }
  micro:      { family: Figtree, size: 11px, weight: 500, line-height: 1.4,  letter-spacing: 0.06em, transform: uppercase }
  figure:     { family: Figtree, size: 16px, weight: 600, line-height: 1.2, font-variant-numeric: tabular-nums }

rounded:
  none: 0px
  xs: 4px          # chips, tags
  sm: 8px          # thumbnails, menu items
  md: 14px         # inner blocks
  control: 16px    # every button, input, select, textarea
  card: 20px       # cards, panels
  dialog: 24px     # dialogs, sheets
  full: 999px      # tabs, pills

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
  button-primary:   { bg: ink, fg: canvas, radius: control, height: 48px, padding: "12px 24px", typography: label }
  button-secondary: { bg: surface, fg: ink, border: "1px solid #535250", radius: control, height: 48px, padding: "12px 24px" }
  button-quiet:     { bg: transparent, fg: ink-muted, radius: control, height: 48px, padding: "12px 16px" }
  button-destructive: { bg: transparent, fg: danger, border: "1px solid danger", radius: control, height: 48px }
  input:            { bg: surface, fg: ink, border: "1px solid #535250", radius: control, height: 48px, font-size: 16px }
  table-row:        { height: 44px, border-bottom: "1px solid hairline" }
  card:             { bg: surface, fg: ink, radius: card, padding: 24px, shadow: none }
  badge:            { bg: transparent, border: "1px solid hairline", fg: ink-muted, radius: full, padding: "2px 10px", typography: micro }
  tab:              { bg: transparent, fg: ink-muted, radius: full, height: 32px, active-bg: surface, active-fg: ink }
  dialog:           { bg: surface, fg: ink, radius: dialog, padding: 24px, shadow: none }
---

# Fondeo Design System

## What this is

The system of the live site, written down. Warm black `#1F1E1C`, cream `#F8F7F4`, no colour
accent — white only, for the focus ring and the marks that confirm — and a serif that speaks /
sans that works pairing: **Source Serif 4 names, Figtree explains.**

Everything here was measured on `https://fondeo.store` — the rendered page, its computed
styles and its button geometry — not chosen from a mood board. No third-party asset, font or
code is involved: the two families are Google Fonts under the SIL Open Font License.

The interface is not the product. What carries Fondeo is the **number**: a price, a balance,
a quota. Everything else steps back.

Rendered reference: the two public pages themselves — `frontend/index.html` (marketing) and
`frontend/waitlist.html` — are built only from these tokens. Serve `frontend/`
(`python3 -m http.server 8080`) to check them.

## Colours

### The ramp

One warm black ramp, nine steps, no hue shift. The page is `g-900`, cards are `g-800`, text
is `g-50` and `g-300`.

| Token | Value | Use |
|---|---|---|
| `canvas` | `#1F1E1C` | page background |
| `surface` | `#3B3A38` | cards, inputs, secondary buttons |
| `surface-hover` | `#434240` | hover step only |
| `hairline` | `rgba(248,247,244,.14)` | every rule and border |
| `ink` | `#F8F7F4` | titles, body, primary button fill |
| `ink-muted` | `#BFBDBB` | secondary text, lead |
| `ink-subtle` | `#A3A19F` | captions **on canvas only** |
| `ink-faint` | `#878683` | icons, placeholders, never a sentence |

### Measured contrast (WCAG 2.2, computed on these exact pairs)

| Foreground | on canvas `#1F1E1C` | on surface `#3B3A38` | Allowed use |
|---|---|---|---|
| `ink` #F8F7F4 | **15.55** | **10.61** | any text |
| `ink-muted` #BFBDBB | **8.89** | **6.07** | any text |
| `ink-subtle` #A3A19F | **6.47** | ⚠️ **4.41** | canvas only for small text |
| `ink-faint` #878683 | **4.58** | ⚠️ 3.12 | large text ≥ 24 px or icons |
| `accent` #FFFFFF | **16.66** | **11.36** | focus ring, check marks, active state |
| `success` #8BD5A0 | **9.62** | **6.56** | any text |
| `border-control` #535250 | 2.13 | 1.46 | borders only |

Consequences, not opinions:

- **The primary button is cream.** `ink` fill + `canvas` label = 15.55:1, and that is exactly
  what the live pricing does.
- **`#A3A19F` stops at the canvas edge.** Inside a card it drops to 4.41:1 — use `ink-muted`.
- **The accent is white** (16.66:1 on canvas, 11.36:1 on surface). It carries no hue: it marks
  the focus ring, the check marks and the active state, and nothing else. Gold was removed —
  a coloured accent competed with the number, which is the only thing that should stand out.

### Rules

- One canvas, one surface, one hover step. No coloured accent: white is the only highlight.
- Status colours carry meaning only: `success` and `danger`. No warning hue.
- Hairlines at 14 %, soft rules at 8 %. No shadow anywhere.
- No gradient, no glow, no coloured shadow, no glass.

## Typography

### The pairing — taken from the live homepage

Two families, both OFL, both loaded from Google Fonts:

| Role | Face | Weight |
|---|---|---|
| Titles, the lead paragraph, the brand wordmark | **Source Serif 4** | 500 / **600 for every h1** |
| Body, labels, buttons, tables, captions, figures | **Figtree** | 400 / 500 / 600 |

The contrast is structural, not decorative: a serif names, a geometric sans explains. That
join is the identity — the same idea the reference site carries, executed with our own pair.

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,500;8..60,600&display=swap">
```

Self-hosting the two families later is a straight swap: both files are redistributable under
the OFL, so nothing has to be hidden the way a proprietary face would.

### The scale

| Token | Family | Size / line-height | Use |
|---|---|---|---|
| `display-xl` | Source Serif 4 **600** | 104 / 0.98, −0.035em | marketing hero, one per site |
| `display` | Source Serif 4 **600** | 64 / 1.02, −0.03em | page `h1`, waitlist title |
| `h1` | Source Serif 4 **600** | 40 / 1.1, −0.02em | page title in the panel |
| `h2` | Source Serif 4 500 | 36 / 1.15, −0.02em | section title |
| `h3` | Source Serif 4 500 | 22 / 1.25, −0.01em | card title |
| `lead` | Source Serif 4 400 | 24 / 1.4 | intro paragraph, 55–70 chars per line |
| `body` | Figtree 400 | 16 / 1.6 | default text |
| `body-sm` | Figtree 400 | 15 / 1.55 | card text, lists, form hints |
| `label` | Figtree 500 | 15 / 1.4 | buttons, tabs, field labels |
| `caption` | Figtree 400 | 13 / 1.5, +0.01em | dates, meta, footnotes |
| `micro` | Figtree 500 | 11 / 1.4, +0.06em, uppercase | one eyebrow per view |
| `figure` | Figtree 600, `tabular-nums` | 16–48 | every number: prices, balances, quotas |

### Text rules

- Serif for naming, sans for working. Never set a table cell or a button in the serif.
- **Every `h1` is 600.** Section titles (`h2`), card titles (`h3`) and the lead stay at 500 /
  400 — the hero is the only place that gets the heavier weight, so the page has one loud line.
- Tracking is only for the serif at large sizes; the sans never gets negative tracking.
- No uppercase except `micro`, and never on body or on a form label.
- No italic for emphasis. Emphasis is `ink` on a muted line.
- Every changing number uses `font-variant-numeric: tabular-nums`.
- Money always carries its currency; never sum two currencies into one figure.
- French copy, typographic characters: `« »`, `—`, `…`, non-breaking space before `:` `!` `?` `%`.
- Labels and short strings end without a period.

## Layout

Two modes, one grid.

**Persuade** (landing, pricing, waitlist): 1280 px column, 80 px gutters, 96 px between
sections. The live hero runs the `h1` at 104 px next to a 760 px lead — reproduce that
proportion rather than shrinking everything to fit.

**Operate** (panel, admin console): full viewport, sidebar 240–280 px, content capped around
1600 px, 24 px page padding, 8 px base rhythm, 44 px table rows.

- 4 px base unit; steps 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96.
- Space groups before drawing lines: gap between groups ≥ 2× the gap inside a group.
- One alignment edge per block. Figures align right, labels left, icons in one column.
- Breakpoints come from content: 360 / 768 / 1280.

## Elevation and shape

No shadow anywhere. Depth is tone: canvas → surface → hover.

| Token | Value | Use |
|---|---|---|
| `xs` | 4px | chips, tags |
| `sm` | 8px | thumbnails, menu items |
| `md` | 14px | inner blocks |
| `control` | **16px** | every button, input, select, textarea |
| `card` | **20px** | cards, panels |
| `dialog` | 24px | dialogs, sheets |
| `full` | 999px | tabs, pills |

Three rules, all taken from the live pricing block:

- **One control radius: 16 px, on a 48 px control.** That is the live button geometry
  (292 × 48, radius 16) and the reason it reads soft without turning into a capsule.
- **The radius never exceeds half the height.** 16 on 48 is fine; 16 on a 28 px chip is not.
- **Nested radius: inner ≤ outer.** A 16 px button inside a 20 px card is correct.

## Motion

- Feedback (hover, press): 120 ms, `cubic-bezier(.2,0,0,1)`.
- Enter (dialog, drawer, toast): 200 ms, same curve. Exit: 140 ms.
- Transition colour, background, border, opacity and transform only. Never width, height.
- No loop, no pulse, no parallax, no hover scale.
- `prefers-reduced-motion: reduce` removes every entrance.

## Components

Every component ships with: default, hover (colour step only), focus-visible (2 px `accent`
ring, 2 px offset), active, disabled (40 % ink), loading, empty, error, success.

| Component | Spec |
|---|---|
| Button primary | `ink` fill, `canvas` text, 48 px tall, radius 16, 12×24 padding, `label` |
| Button secondary | `surface` fill, 1 px `#535250`, `ink` text, 48 px, radius 16 |
| Button quiet | transparent, `ink-muted` text, no border |
| Button destructive | transparent, 1 px `danger`, `danger` text |
| Input | `surface` fill, 1 px `#535250`, 48 px, radius 16, **16 px font on mobile** |
| Select / combobox | same shell as input, chevron in `ink-subtle` |
| Table | 44 px rows, `hairline` bottom rule, header in `caption` + `ink-muted`, figures right-aligned |
| Card | `surface`, radius 20, 24 padding, no shadow, no border |
| Stat card | label `caption` + figure at 32 px, delta in `success`/`danger` with its comparison |
| Badge | 1 px `hairline`, `ink-muted`, pill, uppercase `micro` |
| Tab | 32 px pill, inactive `ink-muted`, active `surface` + `ink` |
| Nav chip | the Tab applied to the header: 32 px pill, Figtree 500 13 px, `rgba(248,247,244,.05)` fill + 1 px `hairline`, `ink-muted`; hover = `surface-hover` + `ink` + ring `0 0 0 1px hairline`; primary variant `ink` fill → `accent` on hover, `canvas` text. Header CTA is a chip (32 px) — the only 48 px / radius 16 primary stays in the page body |
| Mobile menu | full-screen `canvas` overlay, `role="dialog"`: 72 px bar (wordmark + close chip), links Figtree 500 28 px separated by soft rules, 48 px primary CTA in the foot; enter 200 ms with links staggered 40 ms, exit 140 ms, `Escape` closes, focus trapped, scroll locked |
| Dialog | `surface`, radius 24, 24 padding, 1 px `hairline`, backdrop `rgba(31,30,28,.72)` |
| Toast | `surface`, 1 px `hairline`, left border 2 px in status colour, auto-dismiss 5 s |
| Empty state | one sentence in `ink-muted`, one primary action, no illustration |

### Product rules that override any visual choice

- A destructive action asks for confirmation and, when the API requires it, a written reason.
  The reason is displayed in the audit trail.
- A one-time code (invitation, waitlist approval) is shown once, in a dialog, with a copy
  button and a warning that it cannot be shown again.
- Loading never moves the layout: reserve the row height, use a `surface` skeleton.
- Empty and error states always say what to do next.

## Accessibility floor

- Hit area ≥ 44 × 44 px on touch. A 48 px control satisfies this by itself.
- Focus ring visible on every interactive element: 2 px `accent`, 2 px offset, never removed.
- Text contrast per the measured table. `ink-subtle` never on a surface for small text.
- Status is never carried by colour alone: icon or label beside it.
- Form errors sit under their field, in `danger`, with the field border also in `danger`.
- `prefers-reduced-motion` respected; no autoplaying motion.
- Keyboard: every action reachable, dialogs trap focus, `Escape` closes.

## Do / Don't

**Do**

- Use cream for anything that must be read; white for the ring and the marks that confirm.
- Keep the h1 at 600 and everything else lighter; the hierarchy is weight and size, not colour.
- Set the hero in the serif at 104 px; set every control in the sans.
- Give every control the same 16 px curve on a 48 px height.
- Let hairlines group; let space separate.
- Keep one primary action per view.

**Don't**

- No `ink-subtle` caption inside a card (4.41:1 — measured).
- No shadow, gradient, glow, glass, or coloured border as decoration.
- No third typeface, no synthetic bold. Source Serif 4 and Figtree only.
- No serif in a button, a table cell or a form label.
- No capsule button: 16 px is the control radius, `full` is for tabs alone.
- No emoji as an icon; icons are line icons at one stroke width.
- No uppercase except `micro`, and never two `micro` labels on the same screen.

## Migration from v1.1

v1.1 was a graphite `#222831` system with Supreme/Poppins. Replace in this order:

1. Fonts → Source Serif 4 + Figtree from Google Fonts; delete the Fontshare import and the
   local Poppins file from the pages.
2. Colours → canvas `#1F1E1C`, surface `#3B3A38`, text `#F8F7F4`, muted `#BFBDBB`, rules
   `rgba(248,247,244,.14)`, accent white `#FFFFFF`; h1 weight 600.
3. Shape → controls 48 px tall with radius 16; cards radius 20; dialogs 24.
4. Numbers → `figure` + `tabular-nums` on every money and quota cell.
5. Remove every shadow and gradient left in the panel.

Keep the layout structure during the migration; change the surface, not the skeleton.

## Change log

| Version | Date | Change |
|---|---|---|
| 1.5 | 2026-12-12 | Public navigation restyled after the pattern measured on anthropic.com (2026-12-12), in Fondeo tokens only: header solid `canvas` (the `backdrop-filter` blur — glass — is removed), wordmark **left** with the nav chips grouped beside it, links as **nav-chips** (32 px pill, hairline, hover one tone step + 1 px ring, 120 ms), header CTA as a filled chip, and the mobile menu becomes a **full-screen overlay** with staggered entrance. No third-party asset, copy or code — shapes and timings only. |
| 1.4 | 2026-12-12 | The live homepage and waitlist implement this file: the temporary editorial layer (graphite `#222831`, Fontshare Recia / Supreme, gold `#948979`, 40 px buttons) is removed. Every `h1` is **600**, not 700 — Source Serif 4 at 700 closed the counters of the display sizes. `display-xl`, `display` and `h1` follow the same weight; `h2`, `h3` and the lead stay 500 / 400. The Google Fonts link now requests 600 instead of 700. |
| 1.3 | 2026-12-12 | Gold accent `#E5C17B` removed — the accent is white `#FFFFFF` (focus ring, check marks, active state). Every `h1` is 700; `h2`, `h3` and the lead stay 500 / 400. No warning hue. |
| 1.2 | 2026-12-12 | Rebuilt from the live site. Warm black `#1F1E1C` replaces graphite `#222831`; Source Serif 4 + Figtree replace Supreme + Poppins (both OFL, nothing private to host); controls 48 px / radius 16, cards 20, dialogs 24. |
| 1.1 | 2026-12-12 | Graphite confirmed, type specimen locked, one 16 px control radius. |
| 1.0 | 2026-12-11 | First version: four graphite values, measured contrast, type scale, components. |
