---
version: "1.1"
name: Fondeo Design System
status: active — replaces the previous panel tokens; v1.1 confirms the graphite palette, the approved type specimen and the 16px control radius
updated: 2026-12-12
reference: public observation of anthropic.com (principles and rhythm only — no asset, no copy, no code, no font taken from it)
license_note: Poppins is OFL 1.1 (self-hosted in assets/fonts/). Supreme is ITF Free Font License 2.0 (commercial use and self-hosting on our own origin granted, but the files may not be published in a public repository) — served from Fontshare or from a private upload, never committed.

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
  display-xl: { family: Supreme, size: 56px, weight: 500, line-height: 1.05, letter-spacing: -0.01em }
  display:    { family: Supreme, size: 44px, weight: 500, line-height: 1.1,  letter-spacing: -0.01em }
  h1:         { family: Supreme, size: 32px, weight: 500, line-height: 1.2,  letter-spacing: -0.01em }
  h2:         { family: Supreme, size: 24px, weight: 500, line-height: 1.25, letter-spacing: 0 }
  h3:         { family: Supreme, size: 19px, weight: 500, line-height: 1.3,  letter-spacing: 0 }
  lead:       { family: Poppins, size: 19px, weight: 400, line-height: 1.5,  letter-spacing: 0 }
  body:       { family: Poppins, size: 16px, weight: 400, line-height: 1.6,  letter-spacing: 0 }
  body-sm:    { family: Poppins, size: 14px, weight: 400, line-height: 1.55, letter-spacing: 0 }
  caption:    { family: Poppins, size: 13px, weight: 400, line-height: 1.5,  letter-spacing: 0.01em }
  micro:      { family: Poppins, size: 11px, weight: 400, line-height: 1.5,  letter-spacing: 0.05em, transform: uppercase }
  figure:     { family: Supreme, size: 16px, weight: 500, line-height: 1.3,  font-variant-numeric: tabular-nums }

rounded:
  none: 0px
  xs: 4px          # badges, chips
  sm: 8px          # thumbnails, menu items
  md: 12px         # inner blocks, table shells
  control: 16px    # buttons, inputs, selects, textareas — one value, everywhere
  card: 16px       # cards, panels
  dialog: 20px     # dialogs, sheets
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
  button-primary:   { bg: ink, fg: canvas, radius: control, height: 40px, padding: "12px 20px", typography: body-sm }
  button-secondary: { bg: transparent, fg: ink, border: "1px solid accent", radius: control, height: 40px, padding: "12px 20px" }
  button-quiet:     { bg: transparent, fg: ink-muted, radius: control, height: 40px, padding: "12px 12px" }
  button-destructive: { bg: transparent, fg: danger, border: "1px solid danger", radius: control, height: 40px }
  input:            { bg: surface, fg: ink, border: "1px solid hairline", radius: control, height: 40px, font-size: 16px }
  table-row:        { height: 44px, border-bottom: "1px solid hairline" }
  card:             { bg: surface, fg: ink, radius: card, padding: 24px, shadow: none }
  badge:            { bg: transparent, border: "1px solid hairline-strong", fg: ink-muted, radius: full, padding: "2px 10px", typography: micro }
  tab:              { bg: transparent, fg: ink-muted, radius: full, height: 32px, active-bg: surface, active-fg: ink }
  dialog:           { bg: surface, fg: ink, radius: dialog, padding: 24px, shadow: none }
---

# Fondeo Design System

## What this is

A quiet, warm, dark interface built on paper-like values instead of chrome. Four colours
only, two typefaces, no shadows. The screen is charcoal `#222831`, text is cream
`#DFD0B8`, and the only warm mid-tone `#948979` is used as **structure** — rules, borders,
icons, focus — never as small text, because it measures 4.32:1 on the canvas.

The interface is not the product. What carries Fondeo is the **number**: a price, a
balance, a quota. Everything else steps back.

Rendered reference: `docs/design/tokens-preview.html` shows the palette, the controls and the
radius scale; `docs/design/preview/` holds a full homepage and waitlist built only from these
tokens. Serve the repo root (`python3 -m http.server 8080`) and open
`/docs/design/preview/index.html`.

### What we take from the reference, and what is ours

| Taken (principle, not asset) | Ours (Fondeo) |
|---|---|
| A strict, low-density grid; hairline rules instead of shadows | Dark-first surfaces. The reference is light paper; Fondeo is charcoal, because resellers work at night and money screens should not glare |
| Two-family type with one family naming and the other explaining | No serif at all: **Supreme** names (titles, figures), **Poppins** explains (body, labels, forms) |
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

### The pairing — confirmed by the founder, 2026-12-11

Two families, one weight each: **Supreme Medium names, Poppins Regular explains.**

| Role | Face | Weight |
|---|---|---|
| Titles, the brand wordmark, every figure | **Supreme** | 500 |
| Body, labels, buttons, tables, captions | **Poppins** | 400 |

The specimen the founder approved is cream `#FFFFE3` with ink `#10100E`. Those two values
belong to the sample card, not to Fondeo: the product **stays on graphite `#222831`**. Only
the type is taken from that image.

### What "round" means here, and how to keep it

The approved look is round: circular bowls, wide counters, an almost geometric skeleton.
Poppins carries it furthest — its `a` is a single-storey circle with a stem, its `g` a single
loop. Supreme is the quieter half — round bowls too, but a double-storey `a` and a more
compact shoulder. The two sit together because both are geometric; the contrast is in the
construction, not in the weight.

Roundness is fragile. It disappears with:

- negative tracking past −0.01em on a title (the counters close and the letters square off);
- condensed, stretched or `scaleX` variants;
- synthetic bold, faux italic, outline or text-shadow;
- uppercase on a title (`micro` is the only uppercase token);
- two colours inside one heading.

So: natural width, natural tracking, one weight per family, no transform on titles.

### Fonts

**Poppins is self-hosted** from `assets/fonts/` (OFL 1.1, redistribution allowed). **Supreme is
not committed**: its licence forbids publishing the file in a repository or on a publicly
accessible server. Serve it from the Fontshare API, or upload it to the deployed origin by
hand (self-hosting on our own site is granted). The licence text stays in
`assets/fonts/Supreme-FFL.txt`.

```css
@font-face {
  font-family: "Poppins"; src: url("/fonts/Poppins-Regular.woff2") format("woff2");
  font-weight: 400; font-style: normal; font-display: swap;
}
/* Supreme — Fontshare API, or the same @font-face pointed at a private upload */
@import url("https://api.fontshare.com/v2/css?f[]=supreme@500&display=swap");
```

**The kit ships one weight per family.** Hierarchy therefore comes from size and colour,
never from fake bolding. If a future screen truly needs 600, fetch the extra weight from
Fontshare (same licence) — do not synthesise it.

### One face per block

A heading is entirely Supreme. A paragraph is entirely Poppins. A figure is Supreme, its
label Poppins. **Never switch family inside a sentence, and never colour half a heading** —
the join looks like a highlight, the round forms stop reading as one voice.

### Scale

| Token | Family | Size / line-height | Use |
|---|---|---|---|
| `display-xl` | Supreme 500 | 56 / 1.05, −0.01em | marketing hero |
| `display` | Supreme 500 | 44 / 1.1, −0.01em | section opener |
| `h1` | Supreme 500 | 32 / 1.2, −0.01em | page title |
| `h2` | Supreme 500 | 24 / 1.25, 0 | section title |
| `h3` | Supreme 500 | 19 / 1.3, 0 | card title, tab label |
| `lead` | Poppins 400 | 19 / 1.5 | intro paragraph, 60–75 chars per line |
| `body` | Poppins 400 | 16 / 1.6 | default text |
| `body-sm` | Poppins 400 | 14 / 1.55 | table cells, buttons, form labels |
| `caption` | Poppins 400 | 13 / 1.5, +0.01em | dates, meta, helper text |
| `micro` | Poppins 400 | 11 / 1.5, +0.05em, uppercase | section index only, max 2 per screen |
| `figure` | Supreme 500 | 16, `tabular-nums` | **every number**: prices, balances, quotas |

### Text rules

- Never below 400. There is no 300 to go wrong.
- Titles take no more than −0.01em of tracking, and none at 24 px and below: the round
  counters are what makes the pairing, closing them with tracking undoes it.
- No uppercase except `micro`, and never on body or labels of a form.
- No italic for emphasis. Emphasis is `ink` on a muted line.
- Every changing number uses `font-variant-numeric: tabular-nums`.
- Money is always rendered with its currency; never sum two currencies into one figure.
- French copy, typographic characters: `« »`, `—`, `…`, non-breaking space before `:` `!` `?` `%`.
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
| `sm` | 8px | thumbnails, menu items |
| `md` | 12px | inner blocks, table shells |
| `control` | **16px** | buttons, inputs, selects, textareas — one value, everywhere |
| `card` | **16px** | cards, panels |
| `dialog` | 20px | dialogs, sheets |
| `full` | 999px | tabs, pills, badges if pill |

Three rules:

- **One control radius.** A button and the field beside it are both 16 px. A screen where the
  button is 10 and the input 8 reads as two systems; that was v1.0's flaw.
- **The radius never exceeds half the height.** A 40 px control can take 16; a 28 px chip
  takes `xs`; a 20 px icon button takes `sm`.
- **Nested radius: inner ≤ outer.** A 16 px control inside a 16 px card is correct. Never make
  a control rounder than the container it sits in.

Why 16 and not a pill: at 40 px height, 16 px is the widest curve that still reads as a
rectangle with soft corners. Past 20 px the shape becomes a capsule, and a capsule under a
cream fill looks like a toy next to hairline tables and tabular figures.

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
| Button primary | `ink` fill, `canvas` text, 40 px, **radius 16**, 12×20 padding |
| Button secondary | transparent, 1 px `accent`, `ink` text, **radius 16** |
| Button quiet | transparent, `ink-muted` text, no border, radius 16 |
| Button destructive | transparent, 1 px `danger`, `danger` text, radius 16 |
| Input | `surface` fill, 1 px `hairline`, 40 px, **radius 16**, **16 px font on mobile** (prevents iOS zoom) |
| Select / combobox | same shell as input, chevron in `accent` |
| Table | 44 px rows, `hairline` bottom rule, header in `caption` + `ink-muted`, figures right-aligned with `figure` |
| Card | `surface`, radius 16, 24 padding, no shadow, no border |
| Stat card | label `caption` + big figure `figure` at 28 px, optional delta in `success`/`danger` with its comparison ("+12 % vs novembre") |
| Badge | 1 px `hairline-strong`, `ink-muted`, pill, uppercase `micro` |
| Tab | 32 px pill, inactive `ink-muted`, active `surface` + `ink` |
| Dialog | `surface`, radius 20, 24 padding, no shadow, 1 px `hairline`, backdrop `rgba(34,40,49,.72)` |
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
- Set every figure in Supreme with `tabular-nums` and the currency beside it.
- Give every control the same 16 px curve — button, input, select, textarea.
- Let hairlines group; let space separate.
- Keep one primary action per view.

**Don't**

- No accent-filled button with small text (4.32:1 — measured).
- No `accent` used as a caption colour on a card (3.13:1 — measured).
- No shadow, gradient, glow, glass, or coloured border as decoration.
- No third typeface, no extra weight, no synthetic bold.
- No second colour or second face inside one heading.
- No capsule button at 40 px: 16 px is the control radius, `full` is for tabs alone.
- No emoji as an icon; icons are line icons at one stroke width.
- No uppercase except `micro`, and never two `micro` labels on the same screen.

## Migration from the current panel

The panel currently uses `#1f1e1c` canvas, `#292826` card and Inter. Replace in this order:

1. Fonts → Poppins + Supreme (files already in `assets/fonts/`).
2. Colours → canvas `#222831`, surface `#393E46`, text `#DFD0B8`, rules `rgba(223,208,184,.12)`.
3. Radii → `control` 16 on every button, input, select and textarea; `card` 16; `dialog` 20;
   chips 4; `full` only on tabs and badges.
4. Numbers → `figure` + `tabular-nums` on every money and quota cell.
5. Remove every shadow and gradient left in the panel.

Keep the layout structure during the migration; change the surface, not the skeleton.

## Change log

| Version | Date | Change |
|---|---|---|
| 1.1 | 2026-12-12 | Graphite palette confirmed as final. Type pairing locked to the approved specimen (Supreme Medium titles / Poppins Regular text), the mixed-sentence signature removed, tracking softened to −0.01em max. One control radius: **16 px on buttons and fields**; card 16, dialog 20, pill reserved for tabs and badges. |
| 1.0 | 2026-12-11 | First version: four graphite values, measured contrast table, type scale, components, migration steps. |
