// Run SQL against the trailer DB copy over the network: bun q.mjs "select 1"  (DB name is fixed to trailer_gameplay_db)
import { createRequire } from "node:module";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer-gameplay/server/package.json");
const { Client } = require("pg");
const fs = require("node:fs");
const env = Object.fromEntries(fs.readFileSync("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer-gameplay/server/.env", "utf8").split("\n").filter(l => l.includes("=")).map(l => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, "")]; }));
const c = new Client({ host: "localhost", port: 5432, user: env.DB_USER, password: env.DB_PASSWORD, database: "trailer_gameplay_db" });
await c.connect();
const sql = process.argv[2] === "-f" ? fs.readFileSync(process.argv[3], "utf8") : process.argv[2];
try { const r = await c.query(sql); const rows = Array.isArray(r) ? r.at(-1).rows : r.rows; console.log(JSON.stringify(rows, null, process.argv.includes("--pretty") ? 1 : 0)); }
catch (e) { console.log("ERR", e.message); }
await c.end();
