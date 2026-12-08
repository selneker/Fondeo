# Task: feat/wallet-ui

Source: `cahier-de-charge-2.md` §6 row 4 (GO after 1 and 2, both merged).
Branch: `feat/wallet-ui` (from `main` = `c2458b0`).

## Goal
Add the prepaid-wallet screens to the reseller panel (`frontend/fondeo.html`) and the
super-admin wallet screens, reusing the existing panel components and tokens. Render
verified in a browser.

## Acceptance criteria
- `#/wallet` (session): balance, ledger, and deposit instructions.
  - USDT **BEP20 only**, prominent, with the deposit address and a warning; the base
    amount form returns the unique amount to send.
  - Mobile money: declare operator + **payer number** + payer name + declared amount;
    show the Fondeo collection number per operator and the 60-minute window; explain
    that overpayment is accepted and underpayment is refused.
  - Own deposit requests table (status, declared amount, expiry, reference) and the
    append-only ledger (type, signed amount, balance after, reference).
- `#/admin/wallet` (super admin), tabs:
  - **Dépôts à valider**: list + approve (reference, received amount, currency, rate) /
    reject (mandatory reason).
  - **Ajustements**: record an offline deposit (unique reference) and a signed manual
    adjustment with a mandatory note.
  - **Totaux**: internal wallet liability per currency + upstream account balance.
  - **À réconcilier**: flagged orders with "mark delivered" / "fail and refund"
    (mandatory reason).
- Nav links for both screens; routes declared in `SCREENS`/`ROUTE_PATTERNS`.
- `GET /v1/wallet/deposit-instructions` (session) exposes the BEP20 address and the
  collection numbers from env; nothing hard-coded in the HTML.
- Backend `npm test` + `npm run test:e2e` green; panel screens verified with a
  Playwright screenshot (mocked API responses).

## Files
- `frontend/fondeo.html` (screens, routes, nav, status maps, small CSS block)
- `src/config/app-config.ts`, `.env.example` (deposit instructions)
- `src/wallet/wallet.service.ts`, `src/wallet/wallet.controller.ts` (one GET route)
- `test/deposit-requests.e2e-spec.ts` (endpoint shape)
- `docs/ENDPOINTS.md`, `tasks/wallet-ui.md`

## Checklist
- [x] Branch from up-to-date `main`, clean tree
- [x] `GET /wallet/deposit-instructions` + config + `.env.example`
- [x] Panel: status maps, wallet routes/nav, `screenWallet`
- [x] Panel: `screenAdminWallet` (deposits, adjustments, totals, reconcile)
- [x] Backend typecheck + lint + unit + e2e
- [x] Screenshots at 390 px and desktop (system Firefox headless)
- [x] Docs + PR + report

## Verification
`playwright-cli` had no browser (Chromium/Chrome absent, Playwright Firefox build absent), so the
mandatory screenshots were taken with the **system Firefox** in headless mode
(`firefox --headless --window-size … --screenshot …`) on a preview copy of the panel with a mocked
`fetch` (no session, no database). Captured: `#/wallet` at 1366 px and 390 px, and
`#/admin/wallet` for the four tabs. Keyboard focus relies on the panel's existing `:focus-visible`
styles (not captured). The founder should confirm in their own browser with a real session.

## Decisions taken alone
- Deposit instructions come from env (`DEPOSIT_USDT_BEP20_ADDRESS`,
  `DEPOSIT_MVOLA_NUMBER`, `DEPOSIT_ORANGE_NUMBER`); the panel never hard-codes an address.
  Unset values render an explicit "to configure" message, not fake data.
- The panel has no i18n layer (French is hard-coded throughout); new strings follow the
  existing convention, no i18n system is introduced.
- No new dependency; the existing SPA helpers (`phead`, `tableHTML`, `fieldHTML`, `modal`,
  `seg`, `statGrid`, `handleErr`) are reused.
- Wide admin tables drop to the columns the admin needs (payeur merges operator+number;
  review reasons shorten to a French label) so the row action stays visible.

## Not included
- SMS review queue in the UI (endpoint exists; not part of row 4).
- Invitations UI (row 5), deploy docs (row 6).
- Real end-to-end login in the browser: the screenshot uses mocked API responses.