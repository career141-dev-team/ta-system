/**
 * Builds the query agent's tables in Postgres (pgtable.ts) in a process of its
 * own (8 Dec 2026), as table-build.ts does for the SQLite file: the cards and
 * the 550 MB of CV text are read and written here, not in the service that is
 * answering searches. Sends { rows, names, cvRows, ms } to the service (or
 * prints it when run by hand).
 */
import { writerPool, iterCards, readCvRows, ensureSchema } from "./pg";
import { writeAgentTables } from "./pgtable";

const pool = writerPool();
await ensureSchema(pool);
// Both read a page at a time, on two connections of the pool (the build itself holds a third).
const answer = await writeAgentTables(pool, iterCards(pool), readCvRows(pool));
await pool.end();
if (process.send) process.send(answer, () => process.exit(0));
else console.log(JSON.stringify(answer));
