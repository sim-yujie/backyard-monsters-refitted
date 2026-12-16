import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { assertSafeSettings, settings } from "./settings";

/**
 * The tutorial walk (owner, 14 Dec 2026: "the tutorial ... must be smooth and
 * unproblematic no matter if patch or release and cannot be skipped").
 *
 * Each test signs up a brand-new account and plays Bob's whole guided start,
 * from his welcome to the protection step, by doing what Bob asks: his button,
 * the hole in his spotlight, the Build here button, the windows he sends the
 * player to. It fails naming the step that could not be finished in time,
 * with a picture. One test per screen (the projects below); every step's
 * picture is kept in e2e/tutorial/shots/<screen>/.
 *
 * Why: in beta 11 an upright-phone dead end at the practice attack trapped 48
 * of 53 phone players for 30 hours. It made no errors and no bug reports; only
 * a real walk-through catches that (notes/decisions/tutorial.md).
 *
 * It starts its own game server (bun, ../server) with the guided start on and
 * NO quiet login (a new player sees every pop-up a real one would), and its
 * own built web page, on ports away from the owner's game. It needs Postgres
 * and Redis with a throwaway database that has the game's schema.
 *
 * Run it on a developer PC:
 *   1. once: a database for it
 *        docker exec bymr-database createdb -U postgres bym_tutorial
 *        cd server && DB_NAME=bym_tutorial bun run db:init
 *   2. once per Playwright version: cd web && npx playwright install webkit chromium
 *   3. each run:
 *        cd web && TUTORIAL_DB_NAME=bym_tutorial npm run test:tutorial
 *      (on the WSL PC prefix PATH="$HOME/.bun/bin:$PATH" NODE_OPTIONS=--no-webstorage)
 *   One screen only: npm run test:tutorial -- --project phone-upright.
 *   TUTORIAL_REUSE=1 uses a server and page already running on the ports.
 *
 * CI runs the same command in the `tutorial` job of .github/workflows/ci.yml,
 * and the release checklist (.claude/skills/release-prep) needs it green.
 */

assertSafeSettings();

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "../..");
const server = resolve(web, "../server");
const ci = Boolean(process.env["CI"]);
const home = process.env["HOME"] ?? "";

const iphone = devices["iPhone 13"];
const chrome = devices["Desktop Chrome"];

/** A device preset at the given size, CSS pixels (as the layout check's profiles). */
const screen = (base: (typeof devices)[string], width: number, height: number) => {
  // The preset's browser type is set per project here.
  const { defaultBrowserType: _browser, ...options } = base;
  return {
    ...options,
    viewport: { width, height },
    screen: { width, height },
    // The WebGL yard draws far faster at 1 on a runner with no graphics card.
    deviceScaleFactor: 1,
  };
};

export default defineConfig({
  testDir: here,
  testMatch: /.*\.spec\.ts$/,
  outputDir: resolve(here, "results"),
  // The whole guide, about four minutes on a CI runner; each step has its own limit (walk.ts).
  timeout: 12 * 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: Number(process.env["TUTORIAL_WORKERS"] ?? 2),
  // No retries: a step that only sometimes sticks is a real player's dead end too.
  retries: 0,
  globalTimeout: 40 * 60_000,
  reporter: [
    ["list"],
    ["html", { outputFolder: resolve(here, "report"), open: "never" }],
    ...(ci ? ([["github"]] as const) : []),
  ],
  use: {
    baseURL: settings.webUrl,
    actionTimeout: 10_000,
    // No sound from test browsers (owner, 15 Nov 2026).
    launchOptions: { env: { ...process.env, PULSE_SERVER: "unix:/nonexistent/no-sound" } },
  },
  projects: [
    // Upright phone, Safari's engine: the screen of the beta 11 dead end.
    { name: "phone-upright", use: { ...screen(iphone, 390, 844), browserName: "webkit" } },
    { name: "phone-side", use: { ...screen(iphone, 844, 390), browserName: "webkit" } },
    {
      name: "desktop",
      use: {
        ...screen(chrome, 1366, 768),
        browserName: "chromium",
        launchOptions: { args: ["--mute-audio"] },
      },
    },
    // The Classic look (Account Settings) on the upright phone.
    {
      name: "phone-upright-classic",
      use: { ...screen(iphone, 390, 844), browserName: "webkit" },
      metadata: { look: "classic" },
    },
    // The new HUD arrangement behind ?hud=new (owner's grilling, 16 Dec 2026): Bob's
    // pointer follows the buttons to their new places (data-tut).
    { name: "phone-upright-hudnew", use: { ...screen(iphone, 390, 844), browserName: "webkit" }, metadata: { hud: "new" } },
    { name: "phone-side-hudnew", use: { ...screen(iphone, 844, 390), browserName: "webkit" }, metadata: { hud: "new" } },
    {
      name: "desktop-hudnew",
      use: {
        ...screen(chrome, 1366, 768),
        browserName: "chromium",
        launchOptions: { args: ["--mute-audio"] },
      },
      metadata: { hud: "new" },
    },
  ],
  webServer: [
    {
      name: "game server",
      command: "bun src/server.ts",
      cwd: server,
      url: `${settings.serverUrl}/api/${settings.apiVersion}/player/signupoptions`,
      timeout: 120_000,
      reuseExistingServer: settings.reuse,
      stdout: process.env["TUTORIAL_SERVER_LOG"] === "1" ? "pipe" : "ignore",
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
        SECRET_KEY: process.env["SECRET_KEY"] || "tutorial-walk-only-secret-key-not-for-production",
        // The guided start as live has it, and every login pop-up a new player would get.
        GUIDED_START: "1",
        QUIET_LOGIN: "0",
        DEV_SANDBOX: "false",
        INFERNO_ENABLED: process.env["INFERNO_ENABLED"] ?? "on",
        USE_VERSION_MANAGEMENT: "disabled",
        ATTACK_FINALISER_SWEEP: "off",
        RETENTION_SWEEP: "off",
        ALLIANCE_PROGRESS: "off",
        DASHBOARD_STATS: "off",
      },
    },
    {
      name: "web page",
      // A built page, as players get it; `vite preview` proxies to the game server (vite.config.ts).
      command: `npx vite build && npx vite preview --port ${settings.webPort} --strictPort`,
      cwd: web,
      url: settings.webUrl,
      timeout: 300_000,
      reuseExistingServer: settings.reuse,
      env: { VITE_PROXY_TARGET: settings.serverUrl },
    },
  ],
});
