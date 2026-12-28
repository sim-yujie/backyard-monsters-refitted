import { SQL } from "bun";
import { checkClocks, fillClocks, type RunSql } from "../services/yard/clockFill.js";

/**
 * Step 4's slow batch and its check (`docs/design/yard-clock.md` §10). Run
 * from the server directory, beside the running game:
 *
 *   bun src/scripts/yard-clock-fill.ts           stores the clock of every yard that has none
 *   bun src/scripts/yard-clock-fill.ts --check   compares every stored clock with its row; writes nothing
 *
 * Ctrl+C stops either after the row in hand; the fill goes on from there when
 * it is started again. It prints counts and row ids, never names or yards, and
 * never imports `server.ts`.
 */

const { DB_NAME, DB_HOST, DB_PORT, DB_USER, DB_PASSWORD } = process.env;
const sql = new SQL({
  adapter: "postgres",
  database: DB_NAME,
  hostname: DB_HOST,
  port: Number(DB_PORT || 5432),
  username: DB_USER,
  password: DB_PASSWORD,
  max: 1,
});
const run: RunSql = async <Row>(query: string, params: readonly unknown[]) =>
  [...(await sql.unsafe(query, [...params]))] as Row[];

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stopping = true));
const stopped = () => stopping;

try {
  if (process.argv.includes("--check")) {
    const check = await checkClocks(run, { stopped });
    console.log(JSON.stringify(check, null, 2));
    if (check.different > 0) console.log("STORED CLOCKS DIFFER: turn YARD_CLOCK_STORE off.");
    else console.log(check.same > 0 ? "Every stored clock agrees with its row." : "No clock is stored yet.");
    if (check.different > 0) process.exitCode = 1;
  } else {
    let told = 0;
    const count = await fillClocks(run, {
      stopped,
      onBatch: ({ filled, last }) => {
        if (filled - told < 500) return;
        told = filled;
        console.log(`${filled} stored, at row ${last}`);
      },
    });
    console.log(`${stopping ? "Stopped" : "Done"}: ${JSON.stringify(count)}`);
  }
} finally {
  await sql.close();
}
