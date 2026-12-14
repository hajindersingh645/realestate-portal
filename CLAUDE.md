# Hanu.property

Verified lead marketplace for real estate (Chandigarh Tricity). Microservices monorepo (pnpm workspaces).

## Stack

- Backend: Node.js (ESM), TypeScript, Fastify, TypeBox, MikroORM v7, Kysely, argon2, jose
- Frontend: React (Vite), React Router (SSR for public pages), TanStack Query, Zustand, Tailwind CSS
- Infra: PostgreSQL, RabbitMQ (amqplib), Azure Blob Storage (Azurite locally), run via Colima
- Tooling: Node.js 24 LTS; TypeScript 7 native for `tsc`, with `typescript` aliased to 6.0 for ESLint and other tools; ESLint, Prettier, Vitest

## Layout

- `apps/web` buyer and professional dashboard (the public site is a separate front end) · `apps/admin` staff panel
- `services/*` gateway, identity, catalog, notification, lead, listing, billing, handshake
- `packages/contracts` event schemas, permission keys, shared enums
- `packages/service-kit` auth, outbox/inbox, RabbitMQ, idempotency, internal HTTP client, keyset cursors
- `packages/web-kit` shared React UI kit, API client and session store for both apps

## Rules that must hold

- A service reads and writes only its own Postgres schema. No cross-schema joins or foreign keys.
- Ask = HTTP `/internal/*` (timeout + idempotency key). Tell = event through the outbox.
- Service code never imports `amqplib`; use `outbox.add()` and `subscribe()` from the kit.
- Consumers must be safe to run twice.
- Limits and state changes are enforced in SQL (`WHERE` conditions, unique constraints), not in application `if`s.
- Every route has a TypeBox schema and one of `permission`, `authenticated: true` (any signed-in user) or `public: true`.
- Money is `bigint` in minor units, with no currency in column names (`amount`, `price`). Country, currency, locale and timezone come from `PLATFORM_*` env vars (one deployment per country).
- IDs are UUIDs. Prices, quotas and limits are settings rows, never constants.
- All `@mikro-orm/*` packages share one exact version (no `^`).
- ID documents go to a private blob container. Listing media is public only while the listing is live.

## Naming

- Folders: kebab-case · DB tables and columns: snake_case · TypeScript: camelCase
- Exchanges: `domain.events` (topic) · Routing keys: `object.action` · Queues: `consumer-service.domain.action`

## Local defaults

- PostgreSQL: `postgresql://postgres:postgres@localhost:5433/real_estate` (host port 5433 so it does not clash with a Postgres already on 5432). One schema and two roles per service: `svc_<s>` owns the schema and runs migrations (`MIGRATION_DATABASE_URL`); `svc_<s>_app` is what the service runs as (`DATABASE_URL`) and cannot update or delete append-only tables
- RabbitMQ: `amqp://guest:guest@localhost:5672` · management UI `http://localhost:15672`

## Commands

- Infra up / down: `docker-compose up -d` / `docker-compose down` (Colima must be running)
- Install: `pnpm install`
- Migrate all services: `pnpm migrate`
- Seed master data: `pnpm seed` (safe to repeat)
- Draft a migration from entity changes: `pnpm --filter <service> migration:create --name <what>`, then `pnpm format`, read it, and add the class to `MIGRATIONS` in `orm.ts`
- Run all services: `pnpm dev` (gateway :3000, identity-service :3001, catalog-service :3002, lead-service :3003, listing-service :3004, billing-service :3005, notification-service :3006, admin panel http://localhost:5174, dashboard http://localhost:5175)
- identity-service calls catalog directly at `CATALOG_INTERNAL_URL` (`/internal/locations`), never through the gateway; lead-service and listing-service call identity at `IDENTITY_INTERNAL_URL` and catalog at `CATALOG_INTERNAL_URL`; lead-service charges unlocks and listing-service takes listing slots at `BILLING_INTERNAL_URL`; billing-service asks lead-service at `LEAD_INTERNAL_URL` and identity at `IDENTITY_INTERNAL_URL` when pricing an order
- Location pages (public): `GET /api/v1/catalog/pages/resolve?path=/flats-for-sale-in-mohali[/sector-70]` answers the page, a redirect (send it as 301) or 404; counts at `/api/v1/listing/listings/count`, `/api/v1/lead/requirements/count` and `/api/v1/professionals/count` (capped at 1000, `more: true` above). Categories and SEO overrides are edited in the admin under SEO
- Billing: what is on sale is public (`GET /api/v1/billing/plans`, `/point-packs`); staff manage it and billing's settings (prices in points, requirement fee, GST, seller, renewal mode) under `/api/v1/billing/admin/*` with `admin.billing.manage`. Plans, prices and packs are never edited: a change is a new row. Ordering needs test keys in `RAZORPAY_*` (else 503); invoice PDFs are kept in `BLOB_PRIVATE_CONTAINER` (`billing-private`); the webhook is `POST /api/v1/billing/webhooks/razorpay`. To test webhooks locally, expose the gateway with a tunnel, register `<tunnel>/api/v1/billing/webhooks/razorpay` in the Razorpay dashboard (`payment.captured`, `order.paid`, `token.cancelled`, `token.rejected`, `token.paused`) and put its secret in `RAZORPAY_WEBHOOK_SECRET`
- Money flows: professionals need an active plan to unlock leads and to list; quota first, then points. A private owner has `listing.owner.activeLimit` live listings free. Auto-renewal stays off until `subscription.renewalMode` is `auto` (needs recurring payments enabled at Razorpay)
- Blob storage (Azurite locally): `BLOB_CONNECTION_STRING`, `BLOB_PRIVATE_CONTAINER`, `BLOB_PUBLIC_CONTAINER` in listing-service (`listing-*`) and identity-service (`identity-*`); containers are created at start-up
- In development the admin and the dashboard share the localhost refresh cookie: use a private window for one of them
- Staff setup links are built from identity-service's `ADMIN_URL`; the admin copies the link from the panel and sends it by hand
- Lint and format check: `pnpm lint` · fix formatting: `pnpm format`
- Type check: `pnpm typecheck`
- Unit and route tests: `pnpm test`
- Integration tests (need infra; stop `pnpm dev` first): `pnpm test:int`
- First super admin (asks for the password): `pnpm --filter identity-service create-admin --email <e> --phone <p> --name <n>`
- OTP codes in development: printed by notification-service (`sms to …`)
- Security scan: `snyk test`
