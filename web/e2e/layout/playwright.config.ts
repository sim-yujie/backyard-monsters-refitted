import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { assertSafeSettings, settings } from "./settings";
import { gpuChromiumArgs, gpuEnv, gpuPossible, type GpuCard } from "../support/gpuLaunch";

/**
 * The layout check (owner, 15 Nov 2026): every window opened in Safari's
 * engine (Playwright WebKit) on phones, iPads and desktops, failing when a
 * window is cut off or its list is empty. One file, android.spec.ts, runs in
 * Chromium instead: the yard card's buttons must take Android Chrome's taps. The rules it enforces are in
 * .claude/skills/layout-rules/SKILL.md; the screens are in profiles.ts.
 *
 * It starts its own game server (bun, ../server) and its own built web page
 * (vite build + vite preview), on ports away from the owner's game, and
 * needs Postgres and Redis running with a throwaway database that has the
 * game's schema.
 *
 * Run it on a developer PC (one browser, WebKit, hidden):
 *   1. once: a database for it, from nothing
 *        docker exec bymr-database createdb -U postgres bym_layout
 *        cd server && DB_NAME=bym_layout bun run db:init
 *   2. once per Playwright version: cd web && npx playwright install webkit chromium
 *   3. each run:
 *        cd web && LAYOUT_DB_NAME=bym_layout npm run test:layout
 *      (on the WSL PC prefix PATH="$HOME/.bun/bin:$PATH" NODE_OPTIONS=--no-webstorage)
 *   Narrow it with LAYOUT_PROFILES=ipad-side-bars,phone-side (or one engine:
 *   -- --project webkit, -- --project android-chromium); LAYOUT_SHOTS=all
 *   keeps a picture of every case, LAYOUT_IGNORE_KNOWN=1 also runs the cases
 *   in knownFailures.ts (to see a fix branch cure them), LAYOUT_FPS=0 draws the yard
 *   at the screen's rate (frameCap.ts: 5 frames a second by default), LAYOUT_ANTIALIAS=1
 *   keeps its smoothed edges, LAYOUT_GPU=1 draws on the PC's graphics cards
 *   (WSL only, see ../support/gpuLaunch.ts; BYMR_GPU=5070 or 3070 picks one,
 *   else every fifth worker uses the 5070 Ti, the rest the 3070). Results: e2e/layout/report/index.html
 *   (npx playwright show-report e2e/layout/report).
 *
 * CI runs the same command in .github/workflows/ci.yml, split over five
 * `layout-shard` jobs at once (LAYOUT_PROFILES picks each one's screens,
 * LAYOUT_WORKERS=2); the `layout` job passes when all of them did.
 */

assertSafeSettings();

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "../..");
const server = resolve(web, "../server");
const ci = Boolean(process.env["CI"]);
const home = process.env["HOME"] ?? "";

/**
 * LAYOUT_GPU=1 on a developer PC (17 Dec 2026): the browsers draw WebGL on a
 * graphics card through Mesa's d3d12 driver instead of on the processor (no
 * card on CI, so CI never sets it). The config is read again in each worker,
 * so each worker picks its own card: workers 0 to 3 the 3070, 4 the 5070 Ti,
 * and so on (owner, 18 Dec: the 3070 first, the monitors are on the 5070 Ti;
 * the same four-to-one share as ../support/gpuLaunch.ts). BYMR_GPU names one card.
 */
const gpuCard = ((): GpuCard | null => {
  if (ci || process.env["LAYOUT_GPU"] !== "1" || !gpuPossible()) return null;
  const asked = process.env["BYMR_GPU"];
  if (asked === "5070" || asked === "3070") return asked;
  return Number(process.env["TEST_WORKER_INDEX"] ?? 0) % 5 === 4 ? "5070" : "3070";
})();
const browserEnv = { ...process.env, PULSE_SERVER: "unix:/nonexistent/no-sound" };
const gpuBrowserEnv = gpuCard ? { ...browserEnv, ...gpuEnv(gpuCard, browserEnv) } : browserEnv;

export default defineConfig({
  testDir: here,
  testMatch: /.*\.spec\.ts$/,
  outputDir: resolve(here, "results"),
  globalSetup: resolve(here, "globalSetup.ts"),
  // A window test clicks through up to eight tabs, each polled until settled.
  timeout: 150_000,
  expect: { timeout: 10_000 },
  // One test per screen, each booting its own signed-in page; the screens
  // spread over the workers one by one (not a spec file's group at a time),
  // one account per worker. CI: three workers on the runner's 4 processors
  // (16 Dec 2026: with two, the 12 screens' 60+ minutes of work came to
  // 34-37 minutes on a slow runner and once ran past the 40-minute limit).
  // Since 17 Dec CI splits the screens over runners (five since 18 Dec) with two workers
  // each (LAYOUT_WORKERS), as three workers slowed every screen.
  fullyParallel: true,
  workers: Number(process.env["LAYOUT_WORKERS"] ?? (ci ? 3 : 1)),
  // One retry, for a browser crash only (crashRetry.ts, 18 Dec 2026): a
  // first try that failed on the layout fails its retry at once, as a layout
  // fault that only shows sometimes should be seen, not hidden. LAYOUT_RETRIES=0 turns it off.
  retries: Number(process.env["LAYOUT_RETRIES"] ?? 1),
  // Under the CI job's 60 minutes, so the report is still written and uploaded.
  // (Every step in the new HUD and its own step, beta 12: 50 of the job's 60 minutes.)
  // CI's shards set a shorter one under their own job limit (LAYOUT_GLOBAL_TIMEOUT_MIN).
  globalTimeout: Number(process.env["LAYOUT_GLOBAL_TIMEOUT_MIN"] ?? 50) * 60_000,
  reporter: [
    ["list"],
    ["html", { outputFolder: resolve(here, "report"), open: "never" }],
    ...(ci ? ([["github"]] as const) : []),
  ],
  use: {
    browserName: "webkit",
    // As long as a dock press may wait (game.ts BUSY_PAGE_TIMEOUT): a page busy
    // drawing the yard without a graphics card answered a plain click in 5-10 s
    // on CI, and once in more (17 Dec 2026; frameCap.ts eases the drawing).
    actionTimeout: 20_000,
    // No sound from test browsers (owner, 15 Nov 2026): point WebKit at a sound server that does not exist.
    launchOptions: { env: gpuBrowserEnv },
  },
  projects: [
    { name: "webkit", use: { browserName: "webkit" }, testIgnore: /android\.spec\.ts$/ },
    // Android Chrome's taps on the yard card (live bug, 29 Nov 2026): only android.spec.ts, in Chromium, muted.
    {
      name: "android-chromium",
      testMatch: /android\.spec\.ts$/,
      use: {
        browserName: "chromium",
        launchOptions: {
          args: ["--mute-audio", ...(gpuCard ? gpuChromiumArgs(gpuCard) : [])],
          ...(gpuCard ? { env: gpuBrowserEnv } : {}),
        },
      },
    },
  ],
  webServer: [
    {
      name: "game server",
      command: "bun src/server.ts",
      cwd: server,
      url: `${settings.serverUrl}/api/${settings.apiVersion}/player/signupoptions`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: process.env["LAYOUT_SERVER_LOG"] === "1" ? "pipe" : "ignore",
      env: {
        // Bun does not let server/.env override anything set here.
        PATH: `${home}/.bun/bin:${process.env["PATH"] ?? ""}`,
        ENV: "local",
        PORT: String(settings.serverPort),
        BASE_URL: "http://localhost",
        CHAT_WS_PORT: String(settings.chatPort),
        CHAT_POLICY_PORTS: String(settings.chatPort),
        CHAT_WS_HOST: `localhost:${settings.chatPort}`,
        DB_NAME: settings.dbName,
        REDIS_URL: settings.redisUrl,
        SECRET_KEY:
          process.env["SECRET_KEY"] || "layout-check-only-secret-key-not-for-production",
        // Straight into the yard with no pop-ups, on the maxed sandbox yard.
        QUIET_LOGIN: "1",
        DEV_SANDBOX: "true",
        INFERNO_ENABLED: process.env["INFERNO_ENABLED"] ?? "on",
        // Beta 12's Inferno part (`INFERNO_NEXT`, off on live until opened): on, so its windows are checked too.
        INFERNO_NEXT: process.env["INFERNO_NEXT"] ?? "on",
        USE_VERSION_MANAGEMENT: "disabled",
        // Background sweeps a short test run does not need.
        ATTACK_FINALISER_SWEEP: "off",
        RETENTION_SWEEP: "off",
        ALLIANCE_PROGRESS: "off",
        DASHBOARD_STATS: "off",
      },
    },
    {
      name: "web page",
      // A built page loads in one go; the dev server would send every module
      // separately on each of the many page loads. `vite preview` uses the
      // dev proxy (vite.config.ts) to reach the game server.
      command: `npx vite build && npx vite preview --port ${settings.webPort} --strictPort`,
      cwd: web,
      url: settings.webUrl,
      timeout: 300_000,
      reuseExistingServer: false,
      // VITE_LAYOUT_CHECK: the build installs the openers of windows the
      // sandbox yard cannot reach (the Repeat attack's result).
      env: { VITE_PROXY_TARGET: settings.serverUrl, VITE_LAYOUT_CHECK: "1" },
    },
  ],
});
