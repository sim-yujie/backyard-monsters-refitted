// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVE_LEAD_MS,
  ACTIVE_RETRY_MS,
  PROTECTION_TIMINGS,
  ProtectionWatch,
  RESUME_GRACE_MS,
  protectionTimingsFor,
  type ProtectionAnswer,
} from "./protectionWatch";

/**
 * "Stay protected?" (#275): nine minutes after the last real action, on the
 * server's clock, a prompt; any real action or the tap takes it down. The
 * idle "Still there?" countdown comes first.
 */

/** The server's clock runs 500 seconds ahead of the browser's. */
const SKEW_S = 500;
const T0_MS = 1_900_000_000_000;
const serverNow = () => Math.floor(Date.now() / 1000) + SKEW_S;

let shown: number[];
let hides: number;
let account: string | null;
let stayAnswer: (plan?: string) => Promise<ProtectionAnswer>;
let watch: ProtectionWatch;

const make = (timings = PROTECTION_TIMINGS) =>
  new ProtectionWatch({
    timings,
    onShow: (endsAt) => shown.push(endsAt),
    onHide: () => {
      hides += 1;
    },
    stay: (plan) => stayAnswer(plan),
    account: () => account,
    now: () => Date.now(),
  });

const minutes = (count: number) => count * 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0_MS);
  shown = [];
  hides = 0;
  account = "token-a";
  stayAnswer = async () => ({ now: serverNow(), lastAction: serverNow() });
  watch = make();
  watch.hold();
});

afterEach(() => {
  watch.stop();
  vi.useRealTimers();
});

describe("ProtectionWatch", () => {
  it("asks at 9 minutes since the last real action, on the server's clock", () => {
    // The answer says the last action was two minutes ago on the server.
    watch.hear({ now: serverNow(), lastAction: serverNow() - 120 });
    vi.advanceTimersByTime(minutes(7) - 1);
    expect(shown).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(shown).toHaveLength(1);
    expect(watch.showing).toBe(true);
    // It counts down to the end of the ten minutes, in browser time.
    expect(shown[0]).toBe(Date.now() + minutes(1));
  });

  it("goes the moment a real action's answer says so, and comes back nine minutes after it", () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    expect(watch.showing).toBe(true);

    // A collect: its answer carries only `lastAction`.
    watch.hear({ lastAction: serverNow() });
    expect(watch.showing).toBe(false);
    expect(hides).toBe(1);
    vi.advanceTimersByTime(minutes(9));
    expect(watch.showing).toBe(true);
  });

  it("before any real action is known, counts from the first answer", () => {
    watch.hear({ now: serverNow(), lastAction: 0 });
    vi.advanceTimersByTime(minutes(5));
    // Later pings saying "none" do not move it.
    watch.hear({ now: serverNow(), lastAction: 0 });
    vi.advanceTimersByTime(minutes(4));
    expect(watch.showing).toBe(true);
  });

  it("the tap is heard like a ping, and takes the prompt down", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9) + 30_000);
    expect(watch.due).toBe(true);
    await watch.stay();
    expect(watch.showing).toBe(false);
    expect(watch.due).toBe(false);
  });

  it("waits while the idle countdown is up, and shows a moment after it goes", () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    watch.suppress(true);
    vi.advanceTimersByTime(minutes(9));
    expect(watch.due).toBe(true);
    expect(watch.showing).toBe(false);

    watch.suppress(false);
    expect(watch.showing).toBe(false);
    vi.advanceTimersByTime(RESUME_GRACE_MS);
    expect(watch.showing).toBe(true);
  });

  it("shows only while a game screen holds it", () => {
    const fresh = make();
    fresh.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    expect(fresh.showing).toBe(false);
    const release = fresh.hold();
    expect(fresh.showing).toBe(true);
    release();
    expect(fresh.showing).toBe(false);
    fresh.stop();
  });

  it("starts again for another account, and never shows after the idle disconnect", () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() - 500 });
    account = "token-b";
    watch.hear({ now: serverNow(), lastAction: 0 });
    vi.advanceTimersByTime(minutes(8));
    expect(watch.showing).toBe(false);
    vi.advanceTimersByTime(minutes(1));
    expect(watch.showing).toBe(true);
    watch.stop();
    expect(watch.showing).toBe(false);
  });

  it("a sign-out in the page stops it until the next sign-in, which starts it again (15 Dec 2026)", () => {
    let signIn = 1;
    const fresh = new ProtectionWatch({
      onShow: (endsAt) => shown.push(endsAt),
      onHide: () => {},
      stay: (plan) => stayAnswer(plan),
      account: () => account,
      signIn: () => signIn,
      now: () => Date.now(),
    });
    const release = fresh.hold();
    fresh.stop();
    release();
    account = null;
    fresh.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    expect(fresh.showing).toBe(false);
    // Signed in again in the same page: a new token, a new sign-in.
    account = "token-a2";
    signIn = 2;
    fresh.hold();
    fresh.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    expect(fresh.showing).toBe(true);
    fresh.stop();
  });
});

describe("ProtectionWatch: the protection running out", () => {
  it("says so at ten minutes since the last real action, and takes it back on the next", () => {
    const lapses: boolean[] = [];
    const lapsing = new ProtectionWatch({
      onShow: () => {},
      onHide: () => {},
      onLapse: (lapsed) => lapses.push(lapsed),
      stay: (plan) => stayAnswer(plan),
      account: () => account,
      now: () => Date.now(),
    });
    lapsing.hold();
    lapsing.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(10) - 1);
    expect(lapses).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(lapses).toEqual([true]);
    lapsing.hear({ lastAction: serverNow() });
    expect(lapses).toEqual([true, false]);
    lapsing.stop();
  });

  // 18 Dec 2026: the lapse disconnects, which stops the watch from inside
  // its own lapse; the prompt used to come straight back up after (over the
  // Away screen, and over Daydream, which leaves the prompt's host on show).
  it("keeps the prompt down when the lapse stops the watch", () => {
    let up = false;
    let lapsing: ProtectionWatch | null = null;
    lapsing = new ProtectionWatch({
      onShow: () => {
        up = true;
      },
      onHide: () => {
        up = false;
      },
      onLapse: (lapsed) => {
        if (lapsed) lapsing?.stop();
      },
      stay: (plan) => stayAnswer(plan),
      account: () => account,
      now: () => Date.now(),
    });
    lapsing.hold();
    lapsing.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    expect(up).toBe(true);
    vi.advanceTimersByTime(minutes(1));
    expect(up).toBe(false);
    expect(lapsing.showing).toBe(false);
    vi.advanceTimersByTime(minutes(5));
    expect(up).toBe(false);
  });

  // 3 Nov: a player who reloaded, or came back to the tab, near the end of
  // the ten minutes was disconnected at once, before the prompt could be
  // seen, let alone tapped.
  describe("never before the prompt has been on a visible screen for its minute", () => {
    let visibility: DocumentVisibilityState;
    let lapses: boolean[];
    let lapsing: ProtectionWatch;
    const setVisibility = (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event("visibilitychange"));
    };

    beforeEach(() => {
      visibility = "visible";
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
      lapses = [];
      shown = [];
      lapsing = new ProtectionWatch({
        onShow: (endsAt) => shown.push(endsAt),
        onHide: () => {},
        onLapse: (lapsed) => lapses.push(lapsed),
        stay: (plan) => stayAnswer(plan),
        account: () => account,
        now: () => Date.now(),
      });
      lapsing.hold();
    });

    afterEach(() => {
      lapsing.stop();
    });

    it("gives a page loaded seconds before the end the whole minute", () => {
      lapsing.hear({ now: serverNow(), lastAction: serverNow() - 599 });
      expect(lapsing.showing).toBe(true);
      expect(shown.at(-1)).toBe(Date.now() + minutes(1));
      vi.advanceTimersByTime(minutes(1) - 1);
      expect(lapses).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(lapses).toEqual([true]);
    });

    it("gives a tab hidden through the warning the minute when it comes back", () => {
      lapsing.hear({ now: serverNow(), lastAction: serverNow() });
      vi.advanceTimersByTime(minutes(8));
      setVisibility("hidden");
      vi.advanceTimersByTime(minutes(3));
      expect(lapses).toEqual([]);
      setVisibility("visible");
      expect(lapsing.showing).toBe(true);
      expect(shown.at(-1)).toBe(Date.now() + minutes(1));
      vi.advanceTimersByTime(minutes(1));
      expect(lapses).toEqual([true]);
    });

    it("still runs out on time for a prompt seen, whatever the screen changes", () => {
      lapsing.hear({ now: serverNow(), lastAction: serverNow() });
      vi.advanceTimersByTime(minutes(9) + 30_000);
      expect(lapsing.showing).toBe(true);
      // Yard to map: the hold passes over.
      const map = lapsing.hold();
      vi.advanceTimersByTime(30_000);
      expect(lapses).toEqual([true]);
      map();
    });

    it("waits out the idle countdown, then gives the minute", () => {
      lapsing.hear({ now: serverNow(), lastAction: serverNow() });
      lapsing.suppress(true);
      vi.advanceTimersByTime(minutes(10) + 30_000);
      expect(lapses).toEqual([]);
      lapsing.suppress(false);
      vi.advanceTimersByTime(RESUME_GRACE_MS + minutes(1) - 1);
      expect(lapses).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(lapses).toEqual([true]);
    });
  });
});

describe("ProtectionWatch.active: work in the Yard Planner", () => {
  let taps: number;
  beforeEach(() => {
    taps = 0;
    stayAnswer = async () => {
      taps += 1;
      return { now: serverNow(), lastAction: serverNow() };
    };
  });

  it("sends nothing while the prompt is far off", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(8) - 1);
    watch.active();
    await vi.advanceTimersByTimeAsync(0);
    expect(taps).toBe(0);
  });

  it("taps for a player busy rearranging, so the prompt never comes", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    // A planner move every 20 seconds for half an hour.
    for (let step = 0; step < 90; step += 1) {
      await vi.advanceTimersByTimeAsync(20_000);
      watch.active();
      expect(watch.showing).toBe(false);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(shown).toHaveLength(0);
    // A minute before each nine-minute mark, at 8, 16 and 24 minutes.
    expect(taps).toBe(3);
  });

  it("still asks a player who sits idle in the planner", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    watch.active();
    await vi.advanceTimersByTimeAsync(minutes(9));
    expect(taps).toBe(0);
    expect(watch.showing).toBe(true);
  });

  it("takes the prompt down when the player gets back to work", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9) + 10_000);
    expect(watch.showing).toBe(true);
    watch.active();
    await vi.advanceTimersByTimeAsync(0);
    expect(taps).toBe(1);
    expect(watch.showing).toBe(false);
  });

  it("sends one at a time, and waits after a failure (a drag calls it on every move)", async () => {
    let fail = true;
    let settle: (() => void) | null = null;
    stayAnswer = () =>
      new Promise((resolve, reject) => {
        taps += 1;
        settle = () => (fail ? reject(new Error("offline")) : resolve({ now: serverNow(), lastAction: serverNow() }));
      });
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    watch.active();
    watch.active();
    watch.active();
    expect(taps).toBe(1);
    settle!();
    await vi.advanceTimersByTimeAsync(0);
    watch.active();
    expect(taps).toBe(1);
    await vi.advanceTimersByTimeAsync(ACTIVE_RETRY_MS);
    fail = false;
    watch.active();
    expect(taps).toBe(2);
    settle!();
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.showing).toBe(false);
  });

  it("sends nothing while held back, off a game screen, or after the idle disconnect", async () => {
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    watch.suppress(true);
    watch.active();
    const fresh = make();
    fresh.hear({ now: serverNow(), lastAction: serverNow() - minutes(9) / 1000 });
    fresh.active();
    fresh.stop();
    watch.suppress(false);
    watch.stop();
    watch.active();
    await vi.advanceTimersByTimeAsync(0);
    expect(taps).toBe(0);
  });

  it("carries the planner's plan, read only when the tap goes", async () => {
    const carried: (string | undefined)[] = [];
    stayAnswer = async (plan) => {
      carried.push(plan);
      return { now: serverNow(), lastAction: serverNow() };
    };
    const plan = vi.fn(() => '{"version":2}');
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    watch.active(plan);
    expect(plan).not.toHaveBeenCalled();
    vi.advanceTimersByTime(minutes(8) + 1_000);
    watch.active(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(plan).toHaveBeenCalledTimes(1);
    expect(carried).toEqual(['{"version":2}']);
  });

  it("still taps, plainly, when the plan cannot be read", async () => {
    const carried: (string | undefined)[] = [];
    stayAnswer = async (plan) => {
      carried.push(plan);
      return { now: serverNow(), lastAction: serverNow() };
    };
    watch.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(minutes(9));
    watch.active(() => {
      throw new Error("no plan");
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(carried).toEqual([undefined]);
    expect(watch.showing).toBe(false);
  });

  it("keeps to half the quiet time under a short DEV ?protect=", async () => {
    const short = make({ windowMs: 40_000, warningMs: 20_000 });
    short.hold();
    short.hear({ now: serverNow(), lastAction: serverNow() });
    short.active();
    await vi.advanceTimersByTimeAsync(9_000);
    short.active();
    await vi.advanceTimersByTimeAsync(0);
    expect(taps).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);
    short.active();
    await vi.advanceTimersByTimeAsync(0);
    expect(taps).toBe(1);
    expect(ACTIVE_LEAD_MS).toBe(60_000);
    short.stop();
  });
});

describe("protectionTimingsFor", () => {
  it("takes ?protect= in a dev build only", () => {
    expect(protectionTimingsFor("?protect=40,20", true)).toEqual({ windowMs: 40_000, warningMs: 20_000 });
    expect(protectionTimingsFor("?protect=40", true)).toEqual({ windowMs: 40_000, warningMs: 20_000 });
    expect(protectionTimingsFor("?protect=40,90", true)).toEqual({ windowMs: 40_000, warningMs: 40_000 });
    expect(protectionTimingsFor("?protect=40,20", false)).toBe(PROTECTION_TIMINGS);
    expect(protectionTimingsFor("?protect=nope", true)).toBe(PROTECTION_TIMINGS);
    expect(PROTECTION_TIMINGS).toEqual({ windowMs: 600_000, warningMs: 60_000 });
  });

  it("asks at the shortened time", () => {
    const fast = make(protectionTimingsFor("?protect=40,20", true));
    fast.hold();
    fast.hear({ now: serverNow(), lastAction: serverNow() });
    vi.advanceTimersByTime(19_999);
    expect(fast.showing).toBe(false);
    vi.advanceTimersByTime(1);
    expect(fast.showing).toBe(true);
    fast.stop();
  });
});
