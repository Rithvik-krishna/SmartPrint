import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../.pgdata');

const db = await PGlite.create(dataDir);
const server = new PGLiteSocketServer({
  db,
  port: 5432,
  host: '127.0.0.1',
});

await server.start();
console.log(`SmartPrint local PGlite PostgreSQL server listening on 127.0.0.1:5432 (data: ${dataDir})`);

process.on('SIGINT', async () => {
  await server.stop();
  await db.close();
  process.exit(0);
});
