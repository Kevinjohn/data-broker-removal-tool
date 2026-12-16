# Data Broker Removal Tool (AdonisJS)

A private, self-hosted **AdonisJS** web application and Ace worker for managing UK GDPR, EU GDPR, and international data-broker removal cases for yourself and your family.

## Key Design Principles

- **Staged Disclosure & Encrypted PII at Rest:** New family profiles default to `minimal` disclosure (Full Name + Primary Email only). Emails, aliases, UK postcodes, and Irish Eircodes are encrypted at rest in SQLite using AdonisJS's `encryption` service (`APP_KEY`).
- **10-Minute "Last Friday" Monthly Wizard (`/monthly`):** Three focused steps — triage broker replies, approve this month's exact checkbox-selected emails, and knock out 2 quick-win web forms.
- **Built-In Setup & System Check (`/setup`):** Live status cards for your database, broker registry, mailer, IMAP connection, and batch worker, plus one-click **Send Test Email** and **Test IMAP Connection** buttons.
- **One Case Per Person × Broker (`broker_cases` + `case_entries`):** Every outbound attempt, manual form submission, and inbound reply appends to an immutable correspondence log tied to one authoritative case, and brokers that bounce twice are automatically flagged for registry review.
- **Urgent Verification Alerts:** Schedule `node build/ace.js eraser:check --notify=you@example.com` daily so 24–72 hour verification links alert you immediately instead of expiring before the end of the month.
- **Private Household Access:** Public `/signup` is disabled. Provision your operator account once via `pnpm run setup` or `node ace eraser:create-operator`.
- **Advisory Reply Review:** Inbound replies from your dedicated privacy mailbox are recorded as `case_entries` with an advisory suggested status (`confirmed_removed`, `suppressed`, `no_data_found`, `refused`, `awaiting_verification`, `bounced`) for human confirmation — never silently auto-marking ambiguous broker text as deleted or poisoning the broker registry from unverified inbound mail.
- **Fair Monthly Scheduling & Embedded/Background Worker:** Queued batches are persisted in SQLite (`batch_runs`) and dispatched asynchronously — either automatically inside the web process when `ERASER_EMBEDDED_WORKER=true` (default in local dev and Docker) or via a separate `node ace eraser:work` cron/scheduler job in production. Initial requests are interleaved with follow-ups (capped at 1 reminder per case) so uncontacted brokers are never starved.
- **Exact Calendar-Month Deadlines:** Statutory deadlines follow ICO / EU Regulation 1182/71 calendar-month + weekend-rollover rules.

## Quick Start (Local)

Requires **Node.js 24+** and **pnpm**.

```bash
pnpm install
pnpm run setup
pnpm run dev
```

`pnpm run setup` creates `.env` (if missing), generates `APP_KEY` (only if empty), runs SQLite migrations, seeds the 72 active data brokers, and prompts you to create your private operator account.

Open `http://localhost:3333/setup`, sign in, and click **Send Test Email** to confirm your mail configuration before queuing your first monthly batch.

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Generate a 32-character APP_KEY (e.g. `openssl rand -hex 16`) and configure MAIL_MAILER / RESEND_API_KEY in .env
docker compose up -d --build
docker compose exec app node ace.js eraser:create-operator
```

Your SQLite database is persisted in the `eraser_data` Docker volume (`/data/db.sqlite3`), and `ERASER_EMBEDDED_WORKER=true` is enabled automatically so no second worker container is needed. Open `http://localhost:3333/setup` to verify everything.

## Deploying on DigitalOcean + Laravel Forge

1. Create a persistent shared directory **outside** the site/build directory so redeployments never wipe your SQLite database:
   ```bash
   mkdir -p /home/forge/shared/data-broker-removal-tool
   chmod 700 /home/forge/shared/data-broker-removal-tool
   ```
2. Configure Forge → Site → **Environment** (see `.env.example`):
   - Set `ERASER_DB_PATH=/home/forge/shared/data-broker-removal-tool/db.sqlite3`
   - Set `MAIL_MAILER=resend` and `RESEND_API_KEY=...` (DigitalOcean Droplets block outbound SMTP ports 25/465/587 by default)
   - Set `ERASER_EMBEDDED_WORKER=false` if you prefer running `eraser:work` via Forge Scheduler (or leave `true` to let the single Forge web daemon dispatch queued batches automatically)
   - Optionally configure `ERASER_IMAP_*` for a dedicated privacy mailbox
3. Forge Deploy Script:
   ```bash
   git pull origin main
   pnpm install --frozen-lockfile
   pnpm run build
   ln -sf "$PWD/.env" build/.env
   node build/ace.js migration:run --force
   node build/ace.js db:seed
   ```
   _(Restart your Forge Daemon after deploy. Back up both `APP_KEY` and your SQLite database using `sqlite3 "$ERASER_DB_PATH" ".backup /path/to/backup.sqlite3"` — never raw `cp` while WAL is active — because `APP_KEY` is required to decrypt stored family PII.)_
4. Provision your operator account once over SSH:
   ```bash
   node build/ace.js eraser:create-operator
   ```
5. Add a **Forge Daemon** for the web app (`node build/bin/server.js`), plus optional **Forge Scheduler** jobs:
   - Every 5 minutes (if `ERASER_EMBEDDED_WORKER=false`): `node build/ace.js eraser:work`
   - Daily (if IMAP is configured): `node build/ace.js eraser:check --days=7 --notify=you@example.com`

## Ace Commands

```bash
node ace eraser:setup                                    # Interactive first-time setup
node ace eraser:create-operator                          # Provision or update operator account
node ace db:seed                                         # Validate, seed, and retire brokers
node ace eraser:work                                     # Process queued live batches
node ace eraser:run --operator=you@example.com           # CLI dry-run preview
node ace eraser:check --days=45                          # Scan optional IMAP mailbox
```

## Verification

```bash
pnpm run typecheck
pnpm run lint
pnpm test --suites=unit,functional
pnpm run build
```

## Contributing

Contributions — especially updates to broker privacy emails, opt-out URLs, or newly retired brokers in `database/data/brokers.json` — are very welcome.

1. Fork the repository and create a feature branch.
2. Make your changes and run `pnpm run typecheck`, `pnpm run lint`, `pnpm test --suites=unit,functional`, and `pnpm run build`.
3. Open a pull request describing what changed and (for broker registry updates) the source URL where the privacy address or opt-out form was verified.

## Disclaimer

This software is provided for personal and household privacy management and **does not constitute legal advice**. Broker privacy addresses and opt-out portals change over time — review queued requests before sending, ensure you hold signed authority before acting on behalf of another adult, and verify current UK ICO or Irish DPC guidance before escalating a complaint.

## License

MIT — see [LICENSE.md](LICENSE.md).
