import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (!TEST_DATABASE_URL) {
  console.error('TEST_DATABASE_URL is required to run real-Postgres gate tests.');
  process.exit(1);
}

// Ensure connection pool >= 10 for concurrency verification
const urlObj = new URL(TEST_DATABASE_URL);
if (!urlObj.searchParams.has('connection_limit')) {
  urlObj.searchParams.set('connection_limit', '15');
}
const POOLED_URL = urlObj.toString();

test('A.2-1: Verifies real PostgreSQL version() and distinct pg_backend_pid() >= 2 under concurrency', async () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: POOLED_URL } },
  });

  try {
    const verRows = await prisma.$queryRawUnsafe('SELECT version() AS version');
    const versionStr = verRows[0]?.version || '';
    assert.match(versionStr, /PostgreSQL/i);
    assert.ok(!/PGlite/i.test(versionStr), 'Must not be PGlite');

    const pidResults = await Promise.all(
      Array.from({ length: 15 }, () =>
        prisma.$queryRawUnsafe('SELECT pg_backend_pid() AS pid, pg_sleep(0.05)::text AS slept'),
      ),
    );
    const distinctPids = new Set(pidResults.map((r) => r[0]?.pid));
    assert.ok(
      distinctPids.size > 1,
      `Expected > 1 distinct pg_backend_pid() under concurrency, got ${distinctPids.size}`,
    );
  } finally {
    await prisma.$disconnect();
  }
});

test('A.2-2: Proves pre-Milestone-A seeded DB -> prisma migrate deploy preserves totals and backfills publicToken & paise', async () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: POOLED_URL } },
  });

  try {
    // Reset schema cleanly on throwaway test DB
    await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
    await prisma.$executeRawUnsafe('CREATE SCHEMA public');

    // 1. Apply baseline pre-Milestone-A migration only
    const initSql = execSync(
      'type apps\\api\\prisma\\migrations\\00000000000000_init\\migration.sql',
      { shell: 'cmd.exe', encoding: 'utf8' },
    );
    for (const stmt of initSql.split(';').map((s) => s.trim()).filter(Boolean)) {
      await prisma.$executeRawUnsafe(stmt);
    }

    // 2. Seed pre-Milestone-A data in rupees
    await prisma.$executeRawUnsafe(
      `INSERT INTO "users" ("id","name","email","password_hash","updated_at") VALUES ('u1','Seed Owner','seed@test.local','hash',NOW())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "shops" ("id","owner_id","name","slug","pricing_config","updated_at") VALUES ('s1','u1','Seed Shop','seed-shop','{}',NOW())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "orders" ("id","shop_id","order_code","ticket_number","subtotal","total_amount","queue_position","updated_at") VALUES ('o1','s1','SP-SEED-0001',1,12.50,12.50,1,NOW())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "documents" ("id","order_id","shop_id","original_filename","storage_key","mime_type","page_count","file_size","estimated_price") VALUES ('d1','o1','s1','a.pdf','k1','application/pdf',5,100,12.50)`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "payments" ("id","order_id","amount","payment_method","payment_status","recorded_by") VALUES ('p1','o1',5.00,'CASH','PARTIALLY_PAID','u1')`,
    );
  } finally {
    await prisma.$disconnect();
  }

  // 3. Mark baseline as applied, then run `prisma migrate deploy` for Milestone A + A.2
  const env = { ...process.env, DATABASE_URL: POOLED_URL };
  execSync(
    'npx prisma migrate resolve --applied 00000000000000_init --schema=apps/api/prisma/schema.prisma',
    { env, stdio: 'inherit' },
  );
  execSync('npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma', {
    env,
    stdio: 'inherit',
  });

  // 4. Verify old data is intact and backfilled to paise + publicToken
  const prismaAfter = new PrismaClient({
    datasources: { db: { url: POOLED_URL } },
  });
  try {
    const order = await prismaAfter.order.findUnique({
      where: { id: 'o1' },
      include: { documents: true, payments: true },
    });
    assert.ok(order);
    assert.ok(order.publicToken && order.publicToken.length >= 24);
    assert.equal(order.subtotalPaise, 1250);
    assert.equal(order.totalAmountPaise, 1250);
    assert.equal(order.documents[0].totalPricePaise, 1250);
    assert.equal(order.payments[0].amountPaise, 500);
  } finally {
    await prismaAfter.$disconnect();
  }
});

test('A.2-2b: Fresh empty DB -> prisma migrate deploy -> prisma migrate status clean', async () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: POOLED_URL } },
  });
  try {
    await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
    await prisma.$executeRawUnsafe('CREATE SCHEMA public');
  } finally {
    await prisma.$disconnect();
  }

  const env = { ...process.env, DATABASE_URL: POOLED_URL };
  execSync('npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma', {
    env,
    stdio: 'inherit',
  });
  execSync('npx prisma migrate status --schema=apps/api/prisma/schema.prisma', {
    env,
    stdio: 'inherit',
  });
});
