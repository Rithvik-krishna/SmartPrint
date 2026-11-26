# SmartPrint

QR-based multi-tenant printing shop management SaaS platform. See [PRD.md](./PRD.md) for the full Product Requirements Document (v2.0).

## Monorepo Structure

- `apps/api` — NestJS + Prisma (PostgreSQL) + Socket.IO backend
- `apps/web` — Next.js (App Router) + React + TypeScript + Tailwind CSS frontend
- `packages/shared` — Shared TypeScript types, formal order state machine, slug validation, and integer-paise pricing engine

## Database Setup

### Option 1: Docker PostgreSQL (Recommended for concurrency & isolation tests)
```bash
docker compose up -d
# Set DATABASE_URL="postgresql://smartprint:smartprint@localhost:5432/smartprint?schema=public"
npm run prisma:generate
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
```

### Real-Postgres Gate Tests (`TEST_DATABASE_URL`)
```bash
# Run real-Postgres version/concurrency & migration proof (empty DB + seeded pre-Milestone-A DB):
npm run test:pg
# Check migration status:
npx prisma migrate status --schema=apps/api/prisma/schema.prisma
# If resolving an already-initialized DB:
npx prisma migrate resolve --applied 00000000000000_init --schema=apps/api/prisma/schema.prisma
```

### Option 2: Quick Local Dev (PGlite — zero external install)
```bash
node apps/api/scripts/dev-db.mjs
# Use DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public&connection_limit=1&pgbouncer=true"
node --env-file=apps/api/.env apps/api/scripts/migrate-milestone-a.mjs
npm run prisma:generate
```

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` and `apps/api/.env` (`APP_BASE_URL`, `DOCUMENT_SIGNING_SECRET`, `JWT_SECRET`, `DATABASE_URL`).
3. **Start development servers:**
   ```bash
   npm run dev:api
   npm run dev:web
   ```
   - Web app: `http://localhost:3000`
   - API server: `http://localhost:4000`

## Tests

- Unit tests (paise pricing, state machine, slug validation): `npm test --workspace=packages/shared`
- Milestone A E2E & API security tests: `npx playwright test`
