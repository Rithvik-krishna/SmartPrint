import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlPath = path.resolve(
  __dirname,
  '../prisma/migrations/20261126000000_milestone_a/migration.sql',
);
const sql = fs.readFileSync(sqlPath, 'utf8');

const prisma = new PrismaClient();
try {
  // Split top-level statements cleanly (excluding the DO $$ ... END $$; block)
  const [beforeDo, doBlock] = sql.split('DO $$');
  const cleanedBeforeDo = beforeDo
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements = cleanedBeforeDo
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
  }
  if (doBlock) {
    await prisma.$executeRawUnsafe('DO $$' + doBlock);
  }
  console.log('Milestone A migration applied successfully.');
} finally {
  await prisma.$disconnect();
}
