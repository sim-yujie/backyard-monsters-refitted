/**
 * Whether the screens show developer details (#150): a building's type id,
 * footprint, position, building id and art file in its Details, a cell's
 * alliance id. Players see names and the facts they decide with; the details
 * are for whoever is building the client.
 *
 * Owner, 18 Dec, on a Sniper Tower's Details ("Type id 21 / Footprint 70 x 70
 * yard units / … / Art buildings/snipertower/body.t3@2x.webp"): "Please dont
 * show these details to users." The owner plays and runs try-outs on the dev
 * server, so a dev build alone no longer turns them on: they are opt-in in
 * every build, through `bymr.devDetails` (`DEV_DETAILS_KEY`). The frame-time
 * readout a player can still open to report lag is the separate PerfOverlay
 * (backtick or F8, `ui/PerfOverlay.ts`).
 *
 * The status lines' counts and frame times are a separate, opt-in switch
 * (`devStats`): the owner plays on the dev server, and they cluttered the
 * yard (beta 6).
 */

/**
 * Where a developer opts in to the developer details (`devDetails`):
 * `localStorage.setItem("bymr.devDetails", "1")` in the browser console, then
 * reload. Removing it turns them off again.
 */
export const DEV_DETAILS_KEY = "bymr.devDetails";

let forced: boolean | null = null;

const storedDetails = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(DEV_DETAILS_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * Whether Details show the developer rows. Off by default in every build, the
 * dev server included (owner, 18 Dec); on only once the `bymr.devDetails`
 * switch is set to "1" (or a test forces it).
 */
export const devDetails = (): boolean => forced ?? storedDetails();

/** For tests: shows the details, or hides them, whatever the switch says; null goes back to the switch. */
export const setDevDetails = (on: boolean | null): void => {
  forced = on;
};

/**
 * Where a developer opts in to the status lines' counts (`devStats`):
 * `localStorage.setItem("bymr.devStats", "1")` in the browser console, then
 * reload. Removing it turns them off again.
 */
export const DEV_STATS_KEY = "bymr.devStats";

let forcedStats: boolean | null = null;

const storedStats = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(DEV_STATS_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * Whether the yard's and Map Room 2's status lines show their counts
 * ("575 buildings · … · 4.2 ms/frame", "12 zones · 0 queued · …"). Off for
 * normal play, the dev server included: a dev build shows them only once the
 * `bymr.devStats` switch is set, and a production build never does.
 */
export const devStats = (): boolean => forcedStats ?? (import.meta.env.DEV && storedStats());

/** For tests: shows the counts, or hides them, whatever the build and switch; null goes back to those. */
export const setDevStats = (on: boolean | null): void => {
  forcedStats = on;
};
