# Fondeo — Homepage + waitlist v1 (prompt for GLM WebChat)

> Paste everything below the line into GLM WebChat. Nothing else is needed: the design
> tokens, the section structure and the data source are all included.

---

## ROLE

You are a senior frontend engineer building the **Fondeo public homepage**. You deliver
production-quality HTML, CSS and vanilla JavaScript — no framework, no build step, no
dependency. The page is served as-is from Cloudflare.

## THE PRODUCT (facts only — never invent)

**Fondeo** gives game top-up resellers in Madagascar a panel and an API.
- Games today: **Free Fire**, **Mobile Legends**, **PUBG Mobile**.
- **Fixed subscription, 0 % commission** on the reseller's sales.
- Beta is **invite-only**: there is no open signup. The public entry point is the
  **waitlist**.
- The panel lives at `/#/login`, the waitlist at `/waitlist.html`.

Do not invent a number, a customer quote, a logo wall, a statistic, a press mention, a
country, a delivery time or a payment method that is not written above.

## WHAT YOU ARE BUILDING

A single static site, two pages, both in `frontend/`:
- `frontend/index.html` — the homepage, served at `https://fondeo.store/`.
- `frontend/waitlist.html` — the waitlist page, served at `/waitlist.html`.

Structure follows the section order of **claude.com** (observed, not copied). Copy,
colours, type and components are **Fondeo's own** and are given below.

## SECTION STRUCTURE (follow this order exactly)

| # | claude.com section | Fondeo section | Content |
|---|---|---|---|
| 0 | Skip link + "Latest news" bar + header | Same three blocks, same order | See §0 below |
| 1 | Hero statement | Hero | `h1` + one-line subtitle, nothing else |
| 2 | Login card (Google / email / SSO) | **Opening card** — *replaces the login box entirely* | A short announcement: a title, two or three lines, and a primary button to the waitlist |
| 3 | "Explore plans" + tabs + 4 plan cards | **Tarifs** | 3 plan cards, **no tabs** (Fondeo has no Team/Enterprise plan) |
| 4 | Price disclaimer line | Price note | One `caption` line |
| 5 | FAQ (3 questions) | FAQ | 3 questions, same rhythm |
| 6 | Footer | Footer | Minimal |

No other section. No testimonials, no logo wall, no video, no carousel, no cookie banner.

## 0. Header — copy the structure, remove what Fondeo does not have

claude.com's header, observed element by element, and its Fondeo equivalent.
**Reproduce the three blocks in this order; do not add a fourth.**

| claude.com element | Fondeo |
|---|---|
| Skip link → `#main-content` | keep, identical (`Aller au contenu`) |
| "Latest news" bar: small label, title, one line, "Learn more" link, `Dismiss` button | keep. Label `BÊTA`, title `Ouverture le 21 décembre`, one line, link `Rejoindre la liste`, `Fermer` button that hides the bar |
| Logo, image link to `/` | Fondeo wordmark link to `/` (text, no image needed) |
| `nav` with 5 dropdown **buttons**: Product, Developers, Enterprise, Resources, Pricing | **No dropdowns, no sub-pages exist.** Keep two in-page anchors only: `Tarifs` (#tarifs) and `FAQ` (#faq) |
| `Login` link | `Se connecter` → `/#/login` |
| `Contact sales` link | **removed** — Fondeo has nothing behind it |
| `Try Claude` link (primary, right) | `Rejoindre la liste d'attente` → `/waitlist.html` |
| `Download desktop app` button (in the hero) | **removed** — no desktop app |

Rules:
- Header height 64px, `canvas` background, 1px `hairline` at the bottom, content in the same
  1280px column as the page.
- Nav labels in `body-sm` `ink-muted`, active/hover `ink`. `Se connecter` is a quiet link;
  the right-side CTA is the only bordered control of the header.
- On mobile: logo + `Fermer`/menu button. The nav collapses into one panel that opens the
  two anchors plus `Se connecter`. No hamburger icon unless you draw one as a 2px-stroke
  inline SVG (no emoji, no icon library).
- The "Latest news" bar is one line of `caption` + a link + a `Fermer` text button. It
  disappears on click and does not come back during the session.

### 1. Hero

- `h1` in `display-xl`: a claim of 3 to 5 words, in French.
  Suggested: **« Vos top-ups. Votre marge. »**
- Subtitle in `lead`, one sentence, max 2 lines on desktop: say what Fondeo does for a
  reseller, using only the facts above.
- Left-aligned. Max width 18 characters per word-group: cap the text block at `62ch`.
- No button in the hero: the single primary action lives in the card below it.

### 2. Opening card — this replaces claude.com's login box

Where claude.com shows "Continue with Google / email / SSO", Fondeo shows a **brève**:

```
[ small label: micro, uppercase ]  BÊTA FERMÉE
[ title: h2 ]                      Les places de la bêta ouvrent le 21 décembre.
[ body: body-sm, 2–3 lines ]       Décrivez en deux phrases ce que le lecteur obtient en
                                   rejoignant la liste : accès au panel à l'ouverture,
                                   un code d'invitation, aucun engagement.
[ button: primary ]                Rejoindre la liste d'attente   →  /waitlist.html
[ quiet line: caption ]            Déjà un compte ? Se connecter   →  /#/login
```

Rules for the card:
- It is a `card`: `surface` fill, radius 16, padding 24, **no shadow**, 1 px `hairline`.
- **Exactly one primary button**, full width on mobile, auto on desktop, at the **bottom**
  of the card.
- The title is the only `h2`-sized text inside the card. Do not repeat the hero claim.
- Do not add an email field. The waitlist page already collects it.

### 3. Tarifs

- `h2` "Tarifs" in `h2`. One sentence in `body-sm` under it, max one line.
- **3 cards in one row** on desktop (`grid-template-columns: repeat(3, minmax(0, 1fr))`),
  1 column on mobile, 1 column at 768 if the content does not fit.
- Card anatomy, identical for all three, in this order:
  1. plan name — `h3`
  2. one-line tagline — `body-sm`, `ink-muted`
  3. price — `figure` at **32 px**, with `/mois` in `caption` `ink-muted` beside it
  4. billing note — `caption` `ink-muted`
  5. CTA — primary on the middle card only, secondary on the others
  6. a rule (`hairline`)
  7. "Inclus :" label in `micro`, then a bullet list in `body-sm`
- The **middle card is the recommended one**: 1 px `accent` border, everything else identical.

**Data comes from the API, never hard-coded:**

```
GET https://api.fondeo.store/v1/billing/plans      (public, no auth)
```

Each item: `code`, `name`, `description`, `priceMonthly`, `priceYearly`, `currency`,
`trialDays`, `limits { maxGames, dailyPlayerChecks, dailyTopups, maxApiKeys }`,
`apiAccess`, `nameVerification`, `prioritySupport`.

- Render `name`, `description`, `priceMonthly` + `currency`, and build the "Inclus :" list
  from `limits`, `apiAccess`, `nameVerification`, `prioritySupport`, `trialDays`.
- A `null` limit means "no limit": write "sans limite". Never print `null`.
- Render `trialDays` from the API for the free plan (today: 14). Do not write a number by
  hand.
- If the fetch fails: keep the three cards with a skeleton, show one line
  "Tarifs momentanément indisponibles" and the waitlist CTA still works. Never show a
  price you did not receive.

CTA labels: **« Choisir Starter »**, etc. — or, because the beta is invite-only,
**« Rejoindre la liste d'attente »** on all three. Pick the second and keep it identical
on all three cards.

### 4. Price note

One `caption` line in `ink-muted`: "Prix en USD, par mois. Facturation annuelle
disponible." Nothing else. No tax sentence you cannot verify.

### 5. FAQ

- `h2` "FAQ" + three questions as native `<details>` / `<summary>` (no JavaScript, no
  accordion library).
- `summary` in `h3`, answer in `body-sm` `ink-muted`, max 3 lines, separated by a 1 px
  `hairline`.
- Questions: what Fondeo is; how top-ups are delivered; what the subscription costs.
  Answer only with the facts at the top of this prompt and with the plan data. If you
  cannot answer without inventing, write a shorter true answer.

### 6. Footer

One row: "Fondeo" in `body-sm`, the same three section links, `Se connecter`, and
"© 2026 Fondeo" in `caption` `ink-muted`. `hairline` above it.

## 7. Waitlist page (`frontend/waitlist.html`)

Same header (§0) and same footer as the homepage. Then **two columns** on desktop
(`1fr / .9fr`, `gap: 64px`, vertically centred) that stack on mobile, text first.

### Left column — short title first, everything else after

1. **`h1` in `display` (44 / 1.1, −0.01em)** — a short title, **4 to 7 words maximum**,
   one line on desktop. Suggested: **« Rejoignez la bêta Fondeo. »**
   It must stay shorter than the homepage `h1`: the `h1` here is `display`, not
   `display-xl`.
2. One sentence in `lead` (19 / 1.5), max 2 lines: what the reader gets by joining.
3. The form — **keep the existing behaviour, ids and request exactly as they are today**:
   `form#waitlist-form`, `input#wl-email` (type=email, maxlength 254, required),
   `button#wl-submit`, `p#form-note` with `role="status"`, and the same
   `POST {API_BASE}/waitlist` with `{ email, consent: true }`.
   Only the visual layer changes: input and button on one row on desktop, stacked on
   mobile; input 44px tall, 16px font; button primary (`ink` fill, `canvas` text).
4. The sentence under the form in `caption` `ink-muted`: the current consent wording,
   unchanged.
5. The proof row stays, but as quiet text in `caption` `ink-muted`. Do not add a count or
   a face you cannot prove.

### Right column — real images, three slots

- **Three images** in a loose vertical composition: one tall portrait (`3:4`), one square
  (`1:1`), one small square overlapping the first two. Radius 12, no shadow, 1px
  `hairline`. On mobile only the tall portrait is shown; the other two are hidden.
- Sizes: tall `min-height: 420px`, square `280px`, small `160px`. `object-fit: cover`.
- **Sources:** only files the founder puts in `frontend/img/`, named
  `waitlist-1.jpg`, `waitlist-2.jpg`, `waitlist-3.jpg`. Write the markup for these three
  paths, with `width`/`height` attributes and a real French `alt` describing the photo.
- **Never** a stock-photo URL, an `unsplash.com`/`pexels.com` link, `placehold.co`, a
  gradient block or an emoji. If a file is missing, the figure shows a `surface` block of
  the same size with the `alt` text — no broken-image icon (`onerror` hides the `<img>`).
- The images are decoration around the form, not content: they never carry text, and the
  column must not be taller than `min(720px, 100vh)`.

### Behaviour

- Submitting keeps the current states: disabled button + "Envoi…", then the success
  message in `#form-note` with `role="status"`, then a neutral error in `danger`.
- After success, replace the form by a short confirmation in `h2`: the page must still
  show the header and the images.
- Keyboard order: header → `h1` → form → footer. No focus trap, no autofocus.

## DESIGN TOKENS — use these exact values, from DESIGN.md

### Colours (dark theme, measured)

| Token | Value | Use |
|---|---|---|
| canvas | `#222831` | page background |
| surface | `#393E46` | cards |
| ink | `#DFD0B8` | every text you must read |
| ink-muted | `#C2B7A6` | secondary text, captions, taglines |
| accent | `#948979` | **1 px borders, icons, focus ring only** |
| hairline | `rgba(223,208,184,.12)` | rules |
| danger | `#EC9A8C` | errors only |

**Measured contrast — these are facts, not opinions:**
`ink` on canvas **9.78:1**, `ink` on surface **7.10:1**, `ink-muted` on canvas **7.50:1**,
`ink-muted` on surface **5.44:1**, **`accent` on canvas 4.32:1** and **on surface 3.13:1**
→ `accent` must never be small text, a caption, a link or a label. Only borders, icon
strokes and the focus ring.

### Typography — exact values (titles = Supreme Medium, all other text = Poppins Regular)

| Role | Family | Size / line-height | Letter-spacing | Use |
|---|---|---|---|---|
| `display-xl` | Supreme 500 | 56px / 1.05 | −0.01em | the `h1` only |
| `display` | Supreme 500 | 44px / 1.1 | −0.01em | — (not used here) |
| `h1` | Supreme 500 | 32px / 1.2 | −0.01em | — (the hero uses `display-xl`) |
| `h2` | Supreme 500 | 24px / 1.25 | 0 | section titles, card title |
| `h3` | Supreme 500 | 19px / 1.3 | 0 | plan name, FAQ question |
| `lead` | Poppins 400 | 19px / 1.5 | 0 | hero subtitle |
| `body` | Poppins 400 | 16px / 1.6 | 0 | default |
| `body-sm` | Poppins 400 | 14px / 1.55 | 0 | card text, lists, FAQ answer |
| `caption` | Poppins 400 | 13px / 1.5 | +0.01em | notes, quiet links |
| `micro` | Poppins 400 | 11px / 1.5, uppercase | +0.05em | the "BÊTA FERMÉE" label only, **once on the page** |
| `figure` | Supreme 500 | 16px, `tabular-nums` | 0 | every price; **32px** in a plan card |

Rules:
- The pairing is approved as-is: **Supreme Medium for every title, Poppins Regular for
  everything else**. Both faces are geometric and round — that roundness is the identity.
- `h1` at `display-xl` is fluid: `clamp(38px, 6vw, 56px)`. Nothing else is fluid.
- Only these two weights exist. Never set 600 or 700, never synthesise bold.
- One face per block: a heading is entirely Supreme, a paragraph entirely Poppins. Never
  switch font or colour inside a heading.
- Keep the curves: no uppercase title, no condensed or stretched text, no tracking below
  −0.01em, no outline, no text-shadow.
- `line-height` unitless. `letter-spacing` in `em`. Body text never below 14px.
- Every price uses `font-variant-numeric: tabular-nums`.

### Fonts

```css
@font-face {
  font-family: "Poppins"; src: url("/fonts/Poppins-Regular.woff2") format("woff2");
  font-weight: 400; font-style: normal; font-display: swap;
}
/* Supreme: Fontshare API, or a local @font-face once the file is uploaded */
@import url("https://api.fontshare.com/v2/css?f[]=supreme@500&display=swap");
```

Fallbacks: `font-family: "Supreme", ui-sans-serif, system-ui, sans-serif;` and
`"Poppins", ui-sans-serif, system-ui, sans-serif;`. Preload the Poppins file.

### Layout, shape, motion

- Spacing steps: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96. 4px base.
- Marketing mode: content column `max-width: 1280px`, `padding-inline: 80px` on desktop,
  `24px` on mobile, `96px` between sections (`64px` on mobile).
- Hero and card: two columns on desktop (`1.15fr / .85fr`, `gap: 64px`), stacked on mobile
  with the card **first** after the hero.
- Radius: 4 (badge) / 8 (thumbnail) / 12 (inner block) / **16 (buttons AND fields — one
  control radius)** / 16 (card) / 20 (dialog) / 999 (tab, pill only). A button and the input
  beside it must show the **same** 16px curve. Never a capsule button at 40px height.
- **No shadow, no gradient, no glow, no glass, no border as decoration.** Depth is canvas →
  surface, plus hairlines.
- Buttons: 40px tall, 12px 20px padding, **radius 16**. Primary = `ink` fill + `canvas` text
  (**9.78:1**). Secondary = transparent + 1px `accent` + `ink` text. Never an accent fill
  with a small label.
- Fields: 40px tall, `surface` fill, 1px `hairline` border, **radius 16**, 16px font on
  mobile. Focus: border `accent` + 2px `accent` ring.
- Touch targets ≥ 44×44px (add padding, not height).
- Focus: 2px `accent` ring, 2px offset, `:focus-visible` only. Never remove it.
- Motion: 120ms feedback / 200ms enter, one curve `cubic-bezier(.2,0,0,1)`, colour and
  transform only, no loop, `prefers-reduced-motion` respected.

## DELIVERABLE

1. `frontend/index.html` — complete file, self-contained (inline `<style>`, inline
   `<script>`), no external dependency except the two font sources.
2. `frontend/waitlist.html` — complete file, same rules, same header and footer.
3. Both keep `frontend/config.js` untouched and read `window.FONDEO_API_BASE` with the
   `https://api.fondeo.store/v1` fallback, exactly as the current pages do.
4. `lang="fr"`, `<title>` and `<meta name="description">` written for Fondeo, one per page.
5. A short list of what you changed, and the paths of the files to replace.

## ACCEPTANCE CRITERIA

- Both pages render correctly at **360, 768 and 1280 px**, no horizontal scroll.
- Every button, input and select carries the **same 16px radius**; cards 16, dialogs 20;
  no capsule-shaped button at 40px height.
- The header has exactly the three blocks of §0: skip link, news bar, header. No fourth
  block, no dropdown menu, no nav item pointing at a page that does not exist.
- The hero claim, the card title and the plan names use Supreme; everything else Poppins.
- The primary action on the whole page is **Rejoindre la liste d'attente** and it points to
  `/waitlist.html`. `Se connecter` goes to `/#/login` and stays quiet.
- On the waitlist page the `h1` is `display` (44px), 4 to 7 words, and comes before the
  description, the form and the proof row, in that order.
- The three image slots point to `/img/waitlist-1.jpg`, `-2.jpg`, `-3.jpg`, each with a
  French `alt` and explicit `width`/`height`; a missing file shows a `surface` block, never
  a broken image.
- Plans are fetched from `GET /v1/billing/plans`; with the API down the page still renders
  and never shows a fabricated price.
- `POST /waitlist` on the waitlist page sends `{ email, consent: true }` and keeps the
  existing success and error messages.
- No `accent` used as text. No shadow, gradient or emoji. One `micro` label on the page.
- Keyboard: tab order follows reading order, every focus ring visible, `<details>` opens
  with Enter.
- Contrast passes AA on the measured pairs above.
- No file has a TODO, a placeholder, or lorem ipsum.

## DO NOT

- Do not copy claude.com's text, images, fonts, code or layout files. Only the **section
  order** is taken from it; everything visual comes from the tokens above.
- Do not add a signup form, a login form, a Google/SSO button, or an email field on the
  homepage: the card is an announcement, not an authentication box.
- Do not add a Team/Enterprise tab, a testimonial, a logo wall or a metric.
- Do not invent a nav item, a sub-page, a dropdown, a "Contact sales" or a desktop app link
  that Fondeo does not have.
- Do not use a stock-photo URL, an image placeholder service or a generated gradient block
  in place of the three real photographs.
- Do not invent a price, a discount, a deadline or a delivery promise.
- Do not use an icon set; the pages need no icon beyond the 2px inline SVG chevron.
- Do not claim to have touched the repository or run the site.
