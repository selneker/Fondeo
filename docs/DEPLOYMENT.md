# Deployment

> **Option VPS + tunnel : hébergement non encore choisi.**

## Decided architecture

```
Internet
  │  HTTPS (Cloudflare edge: TLS, WAF, rate limiting, cache bypass on /v1)
  ▼
Cloudflare Tunnel (cloudflared, outbound-only, no open ports on the host)
  ▼
VPS or free-tier VM: node dist/main.js  ──►  PostgreSQL (local or Neon)
  │                                       └►  Redis (local or Upstash)
  └─ BullMQ worker runs in the same process (src/queue/bullmq-queue.ts)
```

Why not Cloudflare Workers: this is a NestJS/Express app using `@prisma/client` over TCP,
`ioredis` + `bullmq`, `pino`, cookie sessions and order jobs that poll upstream for up to
10 minutes. Workers has no Node HTTP server, no Postgres/Redis TCP client, and no
long-lived process. Running it there means a rewrite (Hono, Drizzle + Hyperdrive, Queues,
Workflows), not a deploy configuration.

Cloudflare R2 is **not used**: the API has no file or object storage. Do not create a
bucket for this deployment.

### Cost (monthly, low budget)

| Piece | Option | Cost |
| --- | --- | --- |
| Compute | 1 VPS, 2 vCPU / 2 GB (Hetzner CX22, Contabo, OVH) | €4–6 |
| Compute (alternative) | Oracle Cloud Always Free ARM VM | €0 (capacity/signup friction) |
| PostgreSQL | on the same VPS, or Neon Free | €0 |
| Redis | on the same VPS, or Upstash Free | €0 |
| Cloudflare | Free plan + Tunnel | €0 |
| Panel | Cloudflare Worker, static assets (see §5) | €0 |

## Blocking prerequisites

The process refuses to boot without an explicit `NODE_ENV` (`development`, `test` or
`production`). With `NODE_ENV=production` it refuses to boot unless all of these are set
(`src/config/app-config.ts`, `superRefine`):

- `API_KEY_PEPPER` — random, ≥ 32 chars, not starting with `dev-only`
- `DATABASE_URL`, `REDIS_URL`, `CACHE_DRIVER=redis`, `QUEUE_DRIVER=bullmq`
- `INTEGRATIONS_MODE=live` + `SHOP2TOPUP_BASE_URL`, `SHOP2TOPUP_API_KEY`,
  `SHOP2TOPUP_WEBHOOK_SECRET`, `NEFERBYTE_BASE_URL`, `NEFERBYTE_API_KEY`
- La clé Shop2Topup est restreinte par **liste d'IP** : l'hôte doit avoir une **IP sortante
  fixe**, déclarée dans le compte Shop2Topup. Une IP flottante casse le catalogue et les commandes.
- `MAIL_PROVIDER=resend` + `RESEND_API_KEY`, `MAIL_FROM`
- `REGISTRATION_MODE=invite` — the beta is invite-only and refuses to boot with `open`
  (`src/config/app-config.ts`); codes are created by a super admin (`POST /v1/admin/invitations`)
- billing: `BILLING_PROVIDER=polar` + `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`
  (+ product ids) or `BILLING_PROVIDER=lemonsqueezy` + `LEMONSQUEEZY_API_KEY`,
  `LEMONSQUEEZY_STORE_ID`, `LEMONSQUEEZY_WEBHOOK_SECRET` (+ variant ids), or
  `BILLING_PROVIDER=manual` (no credentials; an administrator activates subscriptions
  through `PATCH /v1/admin/organizations/:id/subscription`)
- `COOKIE_SECURE=true`, `TRUST_PROXY_HOPS=<hops>`, `NODE_ENV=production`, `APP_URL`, `PANEL_URL`, `CORS_ORIGINS`

Full list and placeholders: `.env.example`. Secrets live in `/etc/fondeo/fondeo.env`
(mode `0600`, owned by the service user) — never in the repo, never in a systemd unit.

## 1. Provision the host (Ubuntu 24.04 example)

```bash
# Node 22, PostgreSQL 16 (pinned), Redis 7
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql-16 redis-server
sudo systemctl enable --now postgresql redis-server
psql --version   # expect 16.x — the version this runbook targets

# Service user
sudo useradd --system --create-home --shell /usr/sbin/nologin fondeo

# Database (choose a strong password, do not paste secrets into shell history)
sudo -u postgres psql -c "CREATE ROLE fondeo LOGIN PASSWORD 'REPLACE_ME';"
sudo -u postgres psql -c "CREATE DATABASE fondeo OWNER fondeo;"

# Redis: loopback only, password, persistence, no eviction (BullMQ drops jobs otherwise)
sudoedit /etc/redis/redis.conf
#   bind 127.0.0.1 -::1
#   requirepass <strong password>
#   appendonly yes
#   maxmemory-policy noeviction
sudo systemctl restart redis-server
redis-cli -h 127.0.0.1 ping          # expect NOAUTH, proving the password is enforced
# REDIS_URL=redis://:<password>@127.0.0.1:6379

# Firewall: SSH only inbound; cloudflared connects outbound, so no web port is opened
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw enable
sudo ss -ltnp | grep -E ':(5432|6379)'   # expect 127.0.0.1 only

# Code + env + releases
sudo mkdir -p /opt/fondeo/releases /etc/fondeo
sudo chown -R fondeo:fondeo /opt/fondeo
sudo install -m 600 -o fondeo -g fondeo .env.example /etc/fondeo/fondeo.env   # fill it, then chmod 600
```

## 2. Build and release

```bash
SHORT_SHA=$(git rev-parse --short HEAD)
REL=/opt/fondeo/releases/$SHORT_SHA
git clone --depth 1 --branch main <repo-url> "$REL"
cd "$REL"

npm ci
npx prisma generate
npx prisma migrate deploy          # applies prisma/migrations (0_init first, then later ones)
npm run db:seed                    # idempotent: plans, games, products, providers
npm run build
npm prune --omit=dev

ln -sfn "$REL" /opt/fondeo/current
sudo systemctl restart fondeo-api
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/health/ready
```

On a 2 GB host, if `tsc` gets OOM-killed, build in CI and ship `dist/` as an artifact.
`migrate deploy` is the only migration command used in deployment; `migrate dev` is
local-only. A migration that has never been applied to the target database must be
baselined first — see “Existing database” below.

## 3. systemd

`deploy/systemd/fondeo-api.service.example` → `/etc/systemd/system/fondeo-api.service`:

```bash
sudo cp deploy/systemd/fondeo-api.service.example /etc/systemd/system/fondeo-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now fondeo-api
journalctl -u fondeo-api -f
```

The web server and the BullMQ worker are the same process; do not scale it to several
instances without moving the worker out first (in-process worker, see
`src/queue/bullmq-queue.ts`).

## Order reconciliation and Neon compute hours

`ORDER_RECONCILE_INTERVAL_MINUTES` (default 60) controls the sweep that re-polls or
flags stranded orders. On Neon Free (100 CU-hours/month per project, compute suspends
after 5 idle minutes) every sweep resets the suspend timer, so compute stays active for
roughly 5 minutes per wake-up:

| Interval | Approx. CU-hours/month | Fits Neon Free (100) |
|---------:|-----------------------:|:--------------------:|
| 5 min    | ~730                   | no (paid)            |
| 30 min   | ~122                   | no                   |
| 60 min   | ~61                    | yes                  |

Lower it only on a paid plan or when recovery latency matters more than compute cost;
keep it above the 5-minute autosuspend window so Neon can actually idle.

## 4. Cloudflare

Prerequisites: the zone (`fondeo.app`) is active on the account, and either
`npx wrangler login` (OAuth, no token on disk) or a scoped `CLOUDFLARE_API_TOKEN` exported
in your own shell (`Zone:DNS:Edit`, `Zone:Zone Settings:Edit`, `Zone:Zone WAF:Edit`,
`Account:Cloudflare Tunnel:Edit`). Never paste the token into a file, a commit or a chat.

```bash
# Tunnel: outbound-only connection, no inbound ports to open
cloudflared tunnel login
cloudflared tunnel create fondeo-api
cloudflared tunnel route dns fondeo-api api.fondeo.app
sudo cp deploy/cloudflared/config.yml.example /etc/cloudflared/config.yml   # set tunnel id
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

Dashboard settings (zone `fondeo.app`):

- DNS: `api` → the tunnel CNAME created above, **Proxied** (orange cloud).
- SSL/TLS: **Full (strict)**, Always Use HTTPS **on**, Min TLS **1.2**.
- Cache Rules: `uri.path starts with /v1/` → **Bypass cache**; `/health` → Bypass.
- WAF: managed rules on; skip custom rules for `/v1/webhooks/*` (provider callbacks are
  signed, not browser traffic).
- Rate limiting rules (Cloudflare-level, in addition to the app's own limits):
  - `/v1/auth/login`, `/v1/auth/register`, `/v1/auth/password/*` → 10 req/min per IP
  - `/v1/*` → 300 req/min per IP
- `TRUST_PROXY_HOPS` counts the reverse proxies in front of the API. It defaults to `0`
  (no proxy trusted: `X-Forwarded-For` is ignored and `request.ip` is the socket address).
  Set it to the real number of hops — a client-supplied header is never trusted.
  `TRUST_PROXY=true` is still read as a deprecated alias for `1`.

  **Finding the right number** (do this on the first deployment):

  1. Start with `TRUST_PROXY_HOPS=0`, then log in or register once. The event stores the IP
     it saw in `sessions.ip` (or `audit_logs.ip`):
     `psql "$DATABASE_URL" -c 'select ip, "userAgent", "createdAt" from sessions order by "createdAt" desc limit 1;'`
  2. If it shows the proxy address (a Cloudflare or host address), raise `TRUST_PROXY_HOPS` by
     one and try again. Stop at the value where `sessions.ip` is your own public IP.
  3. Never set a value higher than the real number of proxies: each extra hop lets a client
     spoof its IP through `X-Forwarded-For`.

  **After the proxy rewrite (API hardening).** The `fondeo-api` Worker now strips the
  client's `X-Forwarded-For` / `X-Real-IP` and sends `X-Forwarded-For:
  CF-Connecting-IP`, so the audited IP is always derived from the edge, never from the
  caller. The number of hops however depends on Render's own edge (Worker → Render
  proxy → app), which is not observable from this repository: keep the deployed value
  (`TRUST_PROXY_HOPS=1`) until it is measured, then compare what the app stored with
  the public IP of the tester:

  ```sql
  -- after one login from a known connection
  select ip, "userAgent", "createdAt" from sessions order by "createdAt" desc limit 1;
  select ip, action, "createdAt" from audit_logs order by "createdAt" desc limit 1;
  ```

  A private/edge address means one hop too few (raise it by one and repeat); the
  tester's own public IP means the value is right. Changing it without this measurement
  is what let a forged header win before: do not guess.

Verification from outside:

```bash
curl -sI https://api.fondeo.app/health | grep -Ei 'HTTP/|cf-ray'
curl -s  https://api.fondeo.app/health/ready
curl -sI https://api.fondeo.app/docs | grep -i 'HTTP/'   # expect 404 in production (docs disabled)
```

## 5. Panel (Cloudflare Worker, static assets)

The panel lives in this repository, in `frontend/`: one static HTML app (the landing and
the panel share `frontend/index.html`), client-side routing on the URL hash (`#/…`), and
**no build step**.

- Entry point: `frontend/index.html`
- API base: `frontend/config.js` sets `window.FONDEO_API_BASE`
  (`https://api.fondeo.store/v1` in production, `http://localhost:3000/v1` locally).
- Hosting: **Worker `fondeo`**, not Pages. `wrangler.jsonc` serves `./frontend` as
  static assets with `not_found_handling: 404-page` (an unknown path answers a real
  `404` with `frontend/404.html`; the panel routes on the URL hash, so no server-side
  SPA fallback is needed) and owns two zone routes (`fondeo.store/*`,
  `www.fondeo.store/*`). `frontend/.assetsignore` keeps the assembly sources
  (`topups/`, `billing/`, `*.patch`, `css_*.txt`, `README.md`) out of the upload;
  `index.html`, `waitlist.html` and `config.js` stay in it. There is no Pages
  project: a `wrangler pages deploy` against a `fondeo` Pages project fails with
  `Authentication error [code: 10000]`.
- The separate Worker `fondeo-api` (`deploy/cloudflare/api-proxy`) proxies
  `api.fondeo.store` to Render and refreshes it on a cron.

### Deployment path: GitHub Actions (Option B)

`.github/workflows/deploy-panel.yml` deploys the panel with `wrangler deploy` on every
push to `main` that touches `frontend/**` or `wrangler.jsonc`, and on manual dispatch.
It needs two repository secrets:

| Secret | Scope |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | *Workers Scripts: Edit* + *Workers Routes: Edit* |
| `CLOUDFLARE_ACCOUNT_ID` | `25ffb9b6072c18aa293f7c1b53d37041` |

Missing secrets do not fail the run: the workflow warns, posts a step summary and
deploys nothing.

**One-time switch, in the dashboard** (founder): Workers & Pages → `fondeo` →
Settings → Build → **disable the Git integration**. The Cloudflare "Workers Builds"
check then disappears from pull requests and GitHub Actions is the only deployer.
Keeping both enabled is harmless (double `wrangler deploy` of the same assets) but
leaves a red, non-actionable check on every PR.

If the integration is kept instead, its **deploy command must stay empty**: Cloudflare
then runs `wrangler deploy` on `main` and `wrangler versions upload` on other branches.
A custom `wrangler deploy` command is replayed verbatim on pull request branches and
fails there (it cannot deploy to production from a non-production branch), while a
`wrangler pages deploy` command fails everywhere because there is no Pages project.

Manual deploy (what the workflow runs):

```bash
git checkout main && git pull
npm ci                                  # wrangler is pinned in devDependencies
npx --no-install wrangler deploy
curl -s https://fondeo.store/ | grep -c 'fondeo_session'   # sanity: current panel
```

Prefer `wrangler versions upload` for a preview without touching production traffic
(it prints a `*.workers.dev` preview URL — a deliberate, temporary exception to
`workers_dev: false`):

```bash
npx --no-install wrangler versions upload
```

The API is public at `https://api.fondeo.store` through the `fondeo-api` Worker; the
backend itself runs on Render behind it. `PANEL_URL` and `CORS_ORIGINS` must list the
panel origins (`https://fondeo.store`, `https://www.fondeo.store`).

**Origin token (second entry point closed).** `fondeo-api.onrender.com` serves the same
instance and the same database without the zone's WAF and rate limits. The API refuses
any request whose raw `Host` ends in `.onrender.com` unless it carries a valid
`x-origin-token`; `/health` and `/health/ready` stay open for the keepalive cron. The
gate is only active once `ORIGIN_TOKEN` is set on the API, so a missing secret cannot
take production down. Deploy in this order, never the reverse:

1. generate one random value and store it in both places (Render → Environment →
   `ORIGIN_TOKEN`; then `cd deploy/cloudflare/api-proxy && npx wrangler secret put ORIGIN_TOKEN`);
2. deploy the **Worker** (`npx wrangler deploy` in `deploy/cloudflare/api-proxy`) — it
   now marks every request with the token;
3. redeploy or restart the **API** on Render so it starts enforcing the gate.

Check, in this order: `curl -s -o /dev/null -w '%{http_code}' https://api.fondeo.store/v1/billing/plans`
→ `200`, `curl -s -o /dev/null -w '%{http_code}' https://fondeo-api.onrender.com/health`
→ `200`, `curl -s -o /dev/null -w '%{http_code}' https://fondeo-api.onrender.com/v1/billing/plans`
→ `403`. Before enforcing, make sure every provider callback (Shop2Topup, Polar,
LemonSqueezy) is registered on `https://api.fondeo.store` and none on the Render
hostname: a callback aimed at `onrender.com` starts failing with `403` the moment the
API is restarted with the token.

**Security headers and second origin.** `frontend/_headers` carries HSTS, `nosniff`,
`X-Frame-Options: DENY`, the anti-framing CSP, `Referrer-Policy` and
`Permissions-Policy`; static assets apply it, nothing else has to run. `_headers` is
read by `wrangler` 4.x at upload time, not at request time: verify with
`curl -sI https://fondeo.store` after a deploy. If the deployed wrangler ignores it
(the five headers are absent while `Wrangler` reports `No keys matched` for the file),
fall back to `"run_worker_first": true` in `wrangler.jsonc` with a minimal Worker that
copies the same headers onto `env.ASSETS.fetch(request)` — do not silently drop them.

`workers_dev: false` on both Workers removes the `*.workers.dev` hostnames: neither the
panel nor the proxy is reachable off its zone any more, which is why
`fondeo.selnekerdino.workers.dev` is also absent from the proxy's `ALLOWED_ORIGINS`.
Re-enable it temporarily only with an explicit `wrangler deploy` on a throwaway
environment, never on the production Worker.

> The zone is `fondeo.store` (the task/`config.js` value). Older sections of this file still
> refer to `fondeo.app`; they are out of scope for the frontend rollout and are updated
> separately.

## 6. Rollback

- App: `ln -sfn /opt/fondeo/releases/<previous-sha> /opt/fondeo/current && systemctl restart fondeo-api`.
- Database: Prisma migrations have **no down step**. Take a `pg_dump` before every
  `migrate deploy` on a live database and restore it if a release must be undone:

```bash
pg_dump --format=custom "$DATABASE_URL" > /var/backups/fondeo-$(date +%F-%H%M).dump
```

A dump on the same disk is not a backup. Schedule a daily dump, copy it off-host, and
restore it into a scratch database at least monthly:

```bash
sudo install -d -m 700 /var/backups/fondeo
sudo tee /etc/cron.daily/fondeo-backup >/dev/null <<'SH'
#!/bin/sh
set -eu
umask 077
. /etc/fondeo/fondeo.env
pg_dump --format=custom "$DATABASE_URL" > "/var/backups/fondeo/fondeo-$(date +%F).dump"
find /var/backups/fondeo -name 'fondeo-*.dump' -mtime +14 -delete
SH
sudo chmod +x /etc/cron.daily/fondeo-backup
# then copy /var/backups/fondeo off-host (rsync/rclone/scp)

# Restore test — never into the live database
sudo -u postgres createdb fondeo_restore
sudo -u postgres pg_restore --dbname=fondeo_restore --clean --if-exists /var/backups/fondeo/fondeo-<date>.dump
sudo -u postgres psql -d fondeo_restore -c 'select code, "priceMonthly", currency from plans order by "sortOrder";'
sudo -u postgres dropdb fondeo_restore
```

The restore test passes only if the three plans come back and the API boots against the
scratch database; an untested dump is not a backup.

- Cloudflare: Pages deployments can be rolled back from the dashboard; tunnel and DNS
  changes are reverted in the dashboard (no CLI undo).

## Existing database (baseline, never executed by a deploy)

If a target database already contains these tables (created earlier with `db push`),
do **not** run `0_init` on it. Instead:

```bash
npx prisma migrate diff --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma --exit-code   # expect 0 = no drift
npx prisma migrate resolve --applied 0_init                # record, do not execute
npx prisma migrate status                                  # expect "Database schema is up to date"
```

Any non-zero diff must be resolved before `resolve --applied`, otherwise the drift stays
invisible to Prisma and the next migration fails unpredictably.

## Not done yet (honest limits)

- No host, no domain, no provider/billing credentials exist yet: nothing here has been
  deployed or booted in production.
- The `0_init` baseline was applied once on a disposable PostgreSQL 18.3 (T1) and
  `migrate diff` reported no difference; it has never been applied to a production host.
- PostgreSQL is pinned to 16 in this runbook; the migrations were verified on 18.3 only,
  so run `migrate deploy` and one restore test on the exact host version before opening.
- No CI: builds currently run on the host. Add a GitHub Actions workflow (build, test,
  artifact, SSH deploy) before scaling past one operator.
