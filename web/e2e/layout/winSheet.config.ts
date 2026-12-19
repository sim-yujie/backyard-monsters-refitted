import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import layout from "./playwright.config";

/**
 * The window sheet (owner, 17 Dec 2026): after every merge into revamp, a
 * picture of every window the layout check opens, on a phone (390x844) and a
 * PC (1366x768), in the Modern look, for the lead to look through
 * (.github/workflows/win-sheet.yml). The interface is the same in both looks
 * (owner, 17 Dec 2026), so Classic is shot only when asked
 * (WIN_SHEET_LOOKS=classic, or modern,classic). It judges nothing: a window that
 * will not open is listed, not failed; only a game that never boots fails.
 *
 * The layout check's own harness (playwright.config.ts: its game server, web
 * page, accounts, quiet yard and frame cap), with only the pictures' test
 * file (winSheet.shots.ts) and one WebKit project. Run on a developer PC as
 * the layout check (see its header), e.g.
 *   cd web && LAYOUT_DB_NAME=bym_layout LAYOUT_PROFILES=desktop WIN_SHEET_LOOKS=classic npm run test:win-sheet
 *   node tools/win-sheet-compose.mjs e2e/layout/win-sheet
 * Pictures: e2e/layout/win-sheet/shots/<look>-<screen>/, sheets: e2e/layout/win-sheet/sheets/.
 */

const here = dirname(fileURLToPath(import.meta.url));
const ci = Boolean(process.env["CI"]);

export default defineConfig({
  ...layout,
  testMatch: /winSheet\.shots\.ts$/,
  // Pictures, not checks: no retry (the layout check's crash retry is in its spec files).
  retries: 0,
  outputDir: resolve(here, "win-sheet/results"),
  // One screen in one look per test; CI runs each pair on its own runner.
  workers: Number(process.env["LAYOUT_WORKERS"] ?? 1),
  globalTimeout: Number(process.env["LAYOUT_GLOBAL_TIMEOUT_MIN"] ?? 50) * 60_000,
  reporter: [["list"], ...(ci ? ([["github"]] as const) : [])],
  projects: [{ name: "webkit", use: { browserName: "webkit" } }],
});
