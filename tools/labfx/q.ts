// A tiny SQL runner against this rig's own database copy only: bun q.ts "<sql>" [max chars]
// LABFX_DB names it (sourced from env.sh); the password is the worktree's server/.env DB_PASSWORD.

const pg = (await import(`${process.env.LABFX_WT}/server/node_modules/pg/lib/index.js`)).default;
const db = process.env.LABFX_DB ?? "labfx_pilot_db";
if (db === "bym" || db.startsWith("bym_")) throw new Error(`refusing to touch ${db}`);
const env = await Bun.file(`${process.env.LABFX_WT}/server/.env`).text();
const pw = /DB_PASSWORD='?([^'\n]*)'?/.exec(env)?.[1];
const client = new pg.Client({ host: "localhost", port: 5432, user: "postgres", password: pw, database: process.argv[4] ?? db });
await client.connect();
const result = await client.query(process.argv[2]!);
console.log(JSON.stringify(result.rows, null, 0).slice(0, Number(process.argv[3] ?? 4000)));
await client.end();
