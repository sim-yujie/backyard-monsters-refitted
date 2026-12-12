// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  applyByReload,
  holdReload,
  RELOAD_NOTICE_MS,
  RELOAD_SETTLE_MS,
  RELOAD_TEXT,
  RELOAD_WAIT_CHECK_MS,
  reloadHeldBy,
  resetSettingsReloadForTests,
  setReloadHost,
  showReloadNotice,
  type ReloadPage,
} from "./settingsReload";

/** A page on a hand-turned clock: timers run when the test moves time on. */
const fakePage = () => {
  let at = 0;
  const timers: { due: number; run: () => void }[] = [];
  const notices: string[] = [];
  let reloads = 0;
  const page: ReloadPage = {
    reload: () => (reloads += 1),
    notice: (text) => notices.push(text),
    later: (run, ms) => void timers.push({ due: at + ms, run }),
    now: () => at,
  };
  const advance = (ms: number): void => {
    const until = at + ms;
    for (;;) {
      timers.sort((a, b) => a.due - b.due);
      const next = timers[0];
      if (!next || next.due > until) break;
      timers.shift();
      at = next.due;
      next.run();
    }
    at = until;
  };
  return { page, advance, notices, reloads: () => reloads };
};

afterEach(() => resetSettingsReloadForTests());

describe("settingsReload (owner, 9 Dec 2026)", () => {
  it("says Applying… and reloads at once when nothing holds it", () => {
    const { page, advance, notices, reloads } = fakePage();
    expect(applyByReload(page)).toBeNull();
    expect(notices).toEqual([RELOAD_TEXT.applying]);
    expect(reloads()).toBe(0);
    advance(RELOAD_NOTICE_MS);
    expect(reloads()).toBe(1);
  });

  it("never reloads mid-fight: it waits for the fight to end, then a settle, then goes", () => {
    const { page, advance, notices, reloads } = fakePage();
    const release = holdReload(() => "fight");
    expect(applyByReload(page)).toBe("fight");
    advance(60_000);
    expect(reloads()).toBe(0);
    expect(notices).toEqual([]);
    // Asked again mid-fight (Music after Style): still one wait.
    expect(applyByReload(page)).toBe("fight");
    release();
    advance(RELOAD_WAIT_CHECK_MS);
    expect(reloads()).toBe(0);
    advance(RELOAD_SETTLE_MS + RELOAD_NOTICE_MS);
    expect(notices).toEqual([RELOAD_TEXT.applying]);
    expect(reloads()).toBe(1);
  });

  it("waits for unsaved Yard Planner work to be saved or dropped", () => {
    const { page, advance, reloads } = fakePage();
    let unsaved = true;
    holdReload(() => (unsaved ? "planner" : null));
    expect(applyByReload(page)).toBe("planner");
    advance(30_000);
    expect(reloads()).toBe(0);
    unsaved = false;
    advance(RELOAD_WAIT_CHECK_MS + RELOAD_SETTLE_MS + RELOAD_NOTICE_MS);
    expect(reloads()).toBe(1);
  });

  it("lets a hold that throws hold nothing", () => {
    holdReload(() => {
      throw new Error("torn down");
    });
    expect(reloadHeldBy()).toBeNull();
  });

  it("shows Applying… in a card on the game's host", () => {
    const host = document.createElement("div");
    setReloadHost(host);
    showReloadNotice(RELOAD_TEXT.applying);
    const card = host.querySelector(".apply-notice")!;
    expect(card.textContent).toBe("Applying…");
    expect(card.getAttribute("role")).toBe("status");
  });
});
