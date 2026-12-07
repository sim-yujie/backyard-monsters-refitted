import { beforeEach, describe, expect, it } from "vitest";
import { GAME_VERSION } from "@/data/gameVersion";
import { LATEST_RELEASE } from "@/data/changelog";
import {
  FAIL_LIMIT,
  LATCH_MS,
  LATCH_RELEASE,
  OLD_PREPARE_RESCUE_KEY,
  PREPARE_RESCUE_KEY,
  clearPrepareRescue,
  failedPrepares,
  lowMapHere,
  mapHoldHere,
  notePrepareFinished,
  notePrepareStalled,
  plainMapHere,
  resetOldRescueDrop,
} from "./prepareRescue";

const memoryStore = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    items,
  };
};

/** A fixed clock and release, so the stamp and its expiry are testable. */
const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
/** The stamp is the release (a full beta), never the patch: see {@link LATCH_RELEASE}. */
const VER = "2.0.0-beta.10";

beforeEach(() => {
  resetOldRescueDrop();
});

describe("the Preparing map rescue (bug report 72)", () => {
  it("keeps the painted look while nothing went wrong", () => {
    const store = memoryStore();
    expect(failedPrepares(store, NOW + 1_000, VER)).toBe(0);
    expect(lowMapHere(store)).toBe(false);
    expect(mapHoldHere(store, NOW, VER)).toBe("ok");
  });

  it("holds the map at Low once the card really failed twice in a row", () => {
    const store = memoryStore();
    expect(notePrepareStalled(store, false, NOW, VER)).toEqual({ low: false, plain: false });
    expect(lowMapHere(store, NOW, VER)).toBe(false);
    expect(notePrepareStalled(store, false, NOW + 1_000, VER)).toEqual({ low: true, plain: false });
    expect(lowMapHere(store, NOW + 1_000, VER)).toBe(true);
    expect(mapHoldHere(store, NOW + 1_000, VER)).toBe("low");
  });

  it("ONE failure never holds it: a lost context can be a passing thing (patch 10.3)", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    expect(lowMapHere(store, NOW, VER)).toBe(false);
    expect(failedPrepares(store, NOW, VER)).toBe(1);
  });

  it("an open that finished clears the run, so two failures with a good open between hold nothing", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareFinished(store, NOW + 1_000, VER);
    expect(failedPrepares(store, NOW + 1_000, VER)).toBe(0);
    notePrepareStalled(store, false, NOW + 2_000, VER);
    expect(lowMapHere(store, NOW + 2_000, VER)).toBe(false);
  });

  it("a device already held at Low stays there when an open at Low finishes", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    notePrepareFinished(store, NOW + 1_000, VER);
    expect(lowMapHere(store, NOW + 1_000, VER)).toBe(true);
  });

  it("is reported once: the second failure latches, a third says nothing new", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    expect(notePrepareStalled(store, false, NOW, VER).low).toBe(true);
    expect(notePrepareStalled(store, true, NOW, VER)).toEqual({ low: false, plain: false });
  });

  it("stamps what it keeps with the day and the release", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    expect(JSON.parse(store.items.get(PREPARE_RESCUE_KEY) ?? "{}")).toEqual({ low: true, at: NOW, ver: VER });
  });

  it("stamps the release the game is on, which is the beta and not the patch", () => {
    // `LATCH_RELEASE` is the changelog's newest entry (`2.0.0-beta.10`), not `GAME_VERSION`
    // (`2.0.0-beta.10.2`): patches go out most days and must not send stuck devices round again.
    expect(LATCH_RELEASE).toBe(LATEST_RELEASE?.version);
    expect(GAME_VERSION.startsWith(LATCH_RELEASE)).toBe(true);
    expect(/^\d+\.\d+\.\d+-beta\.\d+$/.test(LATCH_RELEASE)).toBe(true);
  });

  it("the player picking a Quality forgets it all", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    clearPrepareRescue(store);
    expect(lowMapHere(store, NOW, VER)).toBe(false);
  });

  it("is off with site data blocked or something unreadable kept", () => {
    expect(lowMapHere(null)).toBe(false);
    const store = memoryStore();
    store.setItem(PREPARE_RESCUE_KEY, "not json");
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    expect(lowMapHere(store, NOW, VER)).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => notePrepareStalled(throwing)).not.toThrow();
    expect(lowMapHere(throwing)).toBe(false);
  });
});

/** The owner's fix (desk card `mr2-diagnosis`, fix=ba): the mark earns itself, and it heals. */
describe("the mark earns itself and heals (patch 10.3)", () => {
  it("two page-closes while the card is up cost nothing at all", () => {
    // The card appearing writes nothing now, so there is nothing a closed tab can leave behind:
    // the renderer no longer calls into this file when it shows the card (`MapRenderer.ts`).
    const store = memoryStore();
    expect(store.items.size).toBe(0);
    expect(lowMapHere(store, NOW, VER)).toBe(false);
    expect(store.items.size).toBe(0);
  });

  it("the latch runs out after a week and the player's own level is tried again", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    expect(lowMapHere(store, NOW + LATCH_MS - 1, VER)).toBe(true);
    expect(lowMapHere(store, NOW + LATCH_MS, VER)).toBe(false);
    expect(mapHoldHere(store, NOW + LATCH_MS, VER)).toBe("ok");
  });

  it("a new release tries the player's own level again at once", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    expect(lowMapHere(store, NOW + DAY, VER)).toBe(true);
    expect(lowMapHere(store, NOW + DAY, "2.0.0-beta.11")).toBe(false);
  });

  it("a PATCH does not: only a new beta and the week let a device try again", () => {
    // The fix for the retry storm: patches ship most days, so a stuck device must sit them out.
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, "2.0.0-beta.10");
    notePrepareStalled(store, false, NOW, "2.0.0-beta.10");
    // What the next patch day looks like: same release, a day on.
    expect(lowMapHere(store, NOW + DAY, "2.0.0-beta.10")).toBe(true);
    expect(lowMapHere(store, NOW + 6 * DAY, "2.0.0-beta.10")).toBe(true);
    // The week, or the next beta, and not before.
    expect(lowMapHere(store, NOW + LATCH_MS, "2.0.0-beta.10")).toBe(false);
  });

  it("a run of failures older than a week does not count towards the next one", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW + LATCH_MS, VER);
    expect(lowMapHere(store, NOW + LATCH_MS, VER)).toBe(false);
    expect(failedPrepares(store, NOW + LATCH_MS, VER)).toBe(1);
  });

  it("a latch that ran out is reported again when the device really fails again", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    expect(notePrepareStalled(store, false, NOW, VER).low).toBe(true);
    const later = NOW + LATCH_MS;
    notePrepareStalled(store, false, later, VER);
    expect(notePrepareStalled(store, false, later, VER).low).toBe(true);
  });

  it("drops patch 9.2/9.3's value unread, so the devices stuck under the old rules are free", () => {
    const store = memoryStore();
    // What a stuck live device holds: two closed tabs, latched for ever, with no stamp to expire.
    store.setItem(OLD_PREPARE_RESCUE_KEY, JSON.stringify({ unfinished: 0, low: true, plain: true }));
    expect(lowMapHere(store, NOW, VER)).toBe(false);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
    expect(store.items.has(OLD_PREPARE_RESCUE_KEY)).toBe(false);
  });
});

/** Patch 9.3: the step below Low, after the same tablet's browser lost its graphics at Low too. */
describe("the plain tiles, a step below Low (patch 9.3)", () => {
  it("two failures at Low put the map on its plain tiles", () => {
    const store = memoryStore();
    notePrepareStalled(store, true, NOW, VER);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
    expect(notePrepareStalled(store, true, NOW, VER)).toEqual({ low: false, plain: true });
    expect(plainMapHere(store, NOW, VER)).toBe(true);
    expect(lowMapHere(store, NOW, VER)).toBe(true);
    expect(mapHoldHere(store, NOW, VER)).toBe("plain");
  });

  it("failures above Low never reach the plain tiles on their own", () => {
    const store = memoryStore();
    for (let open = 0; open < FAIL_LIMIT + 2; open += 1) notePrepareStalled(store, false, NOW, VER);
    expect(lowMapHere(store, NOW, VER)).toBe(true);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
  });

  it("the whole way down: two failures above Low, then two at Low", () => {
    const store = memoryStore();
    notePrepareStalled(store, false, NOW, VER);
    notePrepareStalled(store, false, NOW, VER);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
    notePrepareStalled(store, true, NOW, VER);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
    notePrepareStalled(store, true, NOW, VER);
    expect(plainMapHere(store, NOW, VER)).toBe(true);
  });

  it("an open at Low that finished clears that run too", () => {
    const store = memoryStore();
    notePrepareStalled(store, true, NOW, VER);
    notePrepareFinished(store, NOW, VER);
    notePrepareStalled(store, true, NOW, VER);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
  });

  it("the plain tiles run out with the rest of it", () => {
    const store = memoryStore();
    notePrepareStalled(store, true, NOW, VER);
    notePrepareStalled(store, true, NOW, VER);
    expect(plainMapHere(store, NOW + LATCH_MS - 1, VER)).toBe(true);
    expect(plainMapHere(store, NOW + LATCH_MS, VER)).toBe(false);
  });

  it("the player picking a Quality clears the plain tiles too", () => {
    const store = memoryStore();
    notePrepareStalled(store, true, NOW, VER);
    notePrepareStalled(store, true, NOW, VER);
    clearPrepareRescue(store);
    expect(plainMapHere(store, NOW, VER)).toBe(false);
    expect(lowMapHere(store, NOW, VER)).toBe(false);
  });
});
