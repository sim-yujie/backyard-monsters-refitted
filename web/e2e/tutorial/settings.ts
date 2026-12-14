/**
 * Ports, database and limits for the tutorial walk, from the environment.
 *
 * Like the layout check, the walk starts its own game server and built web
 * page on ports away from the owner's game (3001 / 5173), with its own Redis
 * slot, and refuses the shared `bym` database: it signs up new accounts.
 */

const env = (name: string, fallback: string): string => {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
};

const serverPort = Number(env("TUTORIAL_SERVER_PORT", "3381"));
const chatPort = Number(env("TUTORIAL_CHAT_PORT", "3382"));
const webPort = Number(env("TUTORIAL_WEB_PORT", "5381"));

export const settings = {
  serverPort,
  chatPort,
  webPort,
  serverUrl: `http://localhost:${serverPort}`,
  webUrl: `http://localhost:${webPort}`,
  /** Any value passes unless the server has USE_VERSION_MANAGEMENT on (web/src/config.ts). */
  apiVersion: env("TUTORIAL_API_VERSION", "v1.6.1-beta"),
  dbName: process.env["TUTORIAL_DB_NAME"] ?? "",
  redisUrl: env("TUTORIAL_REDIS_URL", "redis://localhost:6379/12"),
  /** The first load builds the new yard and draws it without a graphics card. */
  bootTimeout: Number(env("TUTORIAL_BOOT_TIMEOUT_MS", "150000")),
  /**
   * How long one step of the guide may take before the walk calls it stuck,
   * in seconds (the practice attack and the staged raid get their own, longer
   * limits in walk.ts). A real player needs seconds for most steps.
   */
  stepLimit: Number(env("TUTORIAL_STEP_LIMIT_S", "90")),
  /** Reuse a server and page already running on the ports (a developer's quick re-run). */
  reuse: env("TUTORIAL_REUSE", "") === "1",
} as const;

/** Stops a run that would touch the owner's database or ports. */
export const assertSafeSettings = (): void => {
  if (!settings.dbName) {
    throw new Error(
      "Set TUTORIAL_DB_NAME to a throwaway database with the game's schema (e.g. bym_tutorial). " +
        "See the header of e2e/tutorial/playwright.config.ts.",
    );
  }
  if (settings.dbName === "bym")
    throw new Error("TUTORIAL_DB_NAME=bym is the owner's database: refused.");
  for (const port of [settings.serverPort, settings.chatPort, settings.webPort]) {
    if ([3001, 3010, 3021, 5173].includes(port))
      throw new Error(`Port ${port} belongs to the owner's game: refused.`);
  }
};
