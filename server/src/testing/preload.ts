import { beforeEach, mock } from "bun:test";

/**
 * Runs before every `bun test` file (`bunfig.toml`).
 *
 * Achievement rewards are on by default (issue #204), but most yard tests
 * drive the action wrapper with a fake entity manager and count Shiny to the
 * coin. Paying an unlock there would write a bell line and move the balance,
 * so the suite starts with rewards off; the achievement tests turn them on
 * themselves (`achievementConfig.rewards = true`). Set here, before any test
 * imports `config/AchievementConfig.ts`, which reads it once.
 */
process.env.ACHIEVEMENT_REWARDS = "off";

/*
 * The Inferno is off unless a test turns it on, as on CI. Bun loads
 * server/.env for tests too, and a developer's `INFERNO_ENABLED=on` there let
 * Moloch's emergence hold back wild raids and reach `em.execute` on fake
 * entity managers (32 local-only failures, 2 Nov 2026).
 */
process.env.INFERNO_ENABLED = "off";

/*
 * The Inferno's next part (`INFERNO_NEXT`: beta 12's bigger yard, Brimstone
 * runes, the 1,500 Compound and its grant, the Cinder Pit and Gobbard) is ON
 * for every test, so the beta 12 tests keep testing it whatever server/.env
 * says; production ships it off (owner, 18 Dec 2026, desk inferno-hide1).
 * The switch's own tests turn it off themselves and put it back
 * (`services/inferno/infernoNext.test.ts`).
 */
process.env.INFERNO_NEXT = "on";

/*
 * The server's drop check (patch 11.4, `config/CombatConfig.ts`
 * `dropCheckConfig`) is off unless a test turns it on. The suite's attack
 * logs drop where the golden fixtures put them, straight into
 * `AttackSession.appendFling` past the tap rule, often on buildings: with the
 * check on, every battle they pin would be another. The drop check's own
 * tests turn it on (`dropCheckConfig.on = true`), and its proof against drops
 * the game itself took (`combat/tappedDrops.test.ts`) checks every drop.
 */
process.env.COMBAT_DROP_CHECK = "off";

/*
 * The bot level floor is its default, 25, unless a test sets it: a
 * developer's `BOTS_FLOOR_LEVEL` or `BOTS_TOTAL` in server/.env must not move
 * the bot tests (owner 3 Nov 2026).
 */
delete process.env.BOTS_FLOOR_LEVEL;
delete process.env.BOTS_TOTAL;

/*
 * No weekend event runs unless a test starts one. The yard actions read the
 * live settings (`services/events/weekendSettings.ts`) at the real clock, and
 * the defaults run an event every weekend from 14 Nov 2026: on a Builder's
 * Weekend nine upgrade and fortify tests were charged 30% less than they
 * expect, and the other three events would move loot, lab and hatch tests in
 * their turn. A test that needs an event passes its own settings or calls
 * `setWeekendSettings`, and puts back what it found. A developer's
 * `WEEKEND_FORCE` in server/.env must not start one either. Imported here,
 * after the lines above, so nothing reads the environment before it is set.
 */
delete process.env.WEEKEND_FORCE;
delete process.env.DOMINION_ENABLED;
delete process.env.DOMINION_START_UTC;
delete process.env.DOMINION_PRACTICE_BOTS;
/*
 * Nor does a developer's `EVENTS_FORCE_ON` (e.g. `thanksgiving-2026` in
 * server/.env) turn an event on: it failed the pumpkin hunt test locally
 * (18 Nov 2026). The event tests set it themselves and put it back.
 */
delete process.env.EVENTS_FORCE_ON;

/*
 * Map Room 2's switches are off for every test, as on CI, whatever a
 * developer keeps in server/.env. The owner's `MR2_HEX_SHAPE=pointy` turned
 * the world pointy-top for the whole suite and failed nine tests
 * (`mr2NeighbourCoords` on even and odd columns, `isAdjacentToMainYard`, main
 * yard range, three wild monster camp counts, and `takeoverQuote`, where the
 * adjacency halving flipped and an outpost's resources came back 10,000,000
 * instead of 5,000,000); his `MR2_TILT=on` failed the friends privacy
 * settings test, which expects `mapTiltAllowed: false` (6 Dec 2026). The
 * other four move numbers the same way the moment a test looks at them:
 * `MR2_LAND_FEATURES` gives every land cell a feature that changes building
 * health, tower damage, tower range and outpost income, `MR2_NEIGHBOUR_BONUS`
 * makes a cell defend better for each friendly cell around it,
 * `MR2_PAINTED_MAP` (with its `MR2_STAFF_USER_IDS` list) sets
 * `flags.mr2painted` on each base load, and `MR2_RIVERS` sends river edges
 * with the map. Each is read where it is used, so a test that needs one sets
 * it itself and puts back what it found (owner 6 Dec 2026).
 */
delete process.env.MR2_HEX_SHAPE;
delete process.env.MR2_TILT;
delete process.env.MR2_LAND_FEATURES;
delete process.env.MR2_NEIGHBOUR_BONUS;
delete process.env.MR2_PAINTED_MAP;
delete process.env.MR2_STAFF_USER_IDS;
delete process.env.MR2_RIVERS;

/*
 * No test starts the real server. Importing `server.ts` connects to the
 * database and Redis, runs migrations and listens on port 3001, and many
 * modules reach it (`isBot`, `online`, `chatChannels`, ...). Most test files
 * mock it themselves; the few that did not (chatShouts, mapSaveData,
 * viewMask, friendWorld, giftWishes, infernoProgress.db, botPicture) only
 * passed because an earlier file's mock was still in place, and run first
 * they booted the real server (18 Nov 2026). This stand-in answers for them;
 * a test that needs `postgres` or `redis` mocks `server.js` itself, and the
 * stand-in says so if it is used. Under `bun test --isolate` it is set up
 * again before every file.
 */
const notMocked = (name: string) =>
  new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === "then" || typeof key === "symbol") return undefined;
        throw new Error(`server.js stand-in: this test uses ${name}.${String(key)}; mock "server.js" in the test file`);
      },
    }
  );
mock.module("../server.js", () => ({
  app: notMocked("app"),
  PORT: 3001,
  BASE_URL: undefined,
  postgres: notMocked("postgres"),
  redis: notMocked("redis"),
}));
const { DEFAULT_WEEKEND_SETTINGS } = await import("../game-data/events/weekendEvents.js");
const { setWeekendSettings } = await import("../services/events/weekendSettings.js");
setWeekendSettings({ ...DEFAULT_WEEKEND_SETTINGS, enabled: false });

/**
 * An attack save's battle is kept a minute for a resend of the same save
 * (`services/base/combat/sharedReplay.ts`). A test's stand-in replay answers
 * the same input differently from one test to the next, so each test starts
 * with none kept.
 */
const { saveReplays } = await import("../services/base/combat/sharedReplay.js");
beforeEach(() => saveReplays.clear());

/*
 * Most tests' entity managers are stand-ins with no SQL, and every record
 * below `ACHIEVEMENTS_REV` reads `bym.achievement_past` at its first
 * evaluation: they read as a player with nothing there. The past's own tests
 * put the real read back (`services/achievements/past.db.test.ts`).
 */
const { usePastReader } = await import("../services/achievements/past.js");
usePastReader(async () => null);
