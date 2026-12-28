/**
 * Adds up what the yard clock's silent comparison logged
 * (`services/yard/clockWatch.ts`, `docs/design/yard-clock.md` §10). Reads log
 * lines only: no database, nothing written.
 *
 *   bun src/scripts/yard-clock-report.ts logs/bymr-*.jsonl
 *   ssh <server> "grep -h yard-clock- /opt/bymr/server/logs/bymr-*.jsonl*" | bun src/scripts/yard-clock-report.ts
 */
import { readFileSync } from "node:fs";
import { reportOf } from "../services/yard/clockReport.js";

const files = process.argv.slice(2);
const text = files.length > 0 ? files.map((file) => readFileSync(file, "utf8")).join("\n") : await Bun.stdin.text();
console.log(reportOf(text.split("\n")));
