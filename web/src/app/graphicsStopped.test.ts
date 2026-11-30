import { describe, expect, it } from "vitest";
import { GRAPHICS_STOPPED_MS, watchGraphicsStopped, type StoppedTimers } from "./graphicsStopped";

/** "Graphics stopped" (patch 9.3): the blank screen after a lost context gets a message and Reload. */
describe("watchGraphicsStopped", () => {
  const setUp = () => {
    let now = 0;
    let hidden = false;
    const timers: { at: number; run: () => void }[] = [];
    const shownListeners: (() => void)[] = [];
    const clock: StoppedTimers = {
      set: (run, ms) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return timer;
      },
      clear: (timer) => {
        const index = timers.indexOf(timer as (typeof timers)[number]);
        if (index >= 0) timers.splice(index, 1);
      },
      hidden: () => hidden,
      onShown: (run) => {
        shownListeners.push(run);
        return () => shownListeners.splice(shownListeners.indexOf(run), 1);
      },
    };
    const advance = (ms: number): void => {
      now += ms;
      for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
        if (timer.at > now) continue;
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
    };
    const canvas = new EventTarget();
    const notice = { shown: 0, hidden: 0, show: () => void notice.shown++, hide: () => void notice.hidden++ };
    const lose = () => canvas.dispatchEvent(new Event("webglcontextlost"));
    const restore = () => canvas.dispatchEvent(new Event("webglcontextrestored"));
    const setHidden = (value: boolean) => {
      hidden = value;
      if (!value) for (const run of [...shownListeners]) run();
    };
    const stop = watchGraphicsStopped(canvas, notice, clock);
    return { notice, lose, restore, advance, setHidden, stop };
  };

  it("shows the message once the graphics stay lost for a few seconds", () => {
    const { notice, lose, advance } = setUp();
    lose();
    advance(GRAPHICS_STOPPED_MS - 1);
    expect(notice.shown).toBe(0);
    advance(1);
    expect(notice.shown).toBe(1);
  });

  it("shows nothing for graphics back in time (nearly every loss on the live game)", () => {
    const { notice, lose, restore, advance } = setUp();
    lose();
    advance(1_500);
    restore();
    advance(GRAPHICS_STOPPED_MS * 2);
    expect(notice.shown).toBe(0);
  });

  it("goes by itself when the graphics come back later", () => {
    const { notice, lose, restore, advance } = setUp();
    lose();
    advance(GRAPHICS_STOPPED_MS);
    restore();
    expect(notice.hidden).toBe(1);
    lose();
    advance(GRAPHICS_STOPPED_MS);
    expect(notice.shown).toBe(2);
  });

  it("does not count time while the page is hidden (a phone drops a background tab's graphics)", () => {
    const { notice, lose, advance, setHidden, restore } = setUp();
    setHidden(true);
    lose();
    advance(GRAPHICS_STOPPED_MS * 3);
    expect(notice.shown).toBe(0);
    setHidden(false);
    advance(GRAPHICS_STOPPED_MS - 1);
    expect(notice.shown).toBe(0);
    advance(1);
    expect(notice.shown).toBe(1);
    restore();
  });

  it("hidden in the middle of the wait: it starts again once the page is back", () => {
    const { notice, lose, advance, setHidden } = setUp();
    lose();
    advance(2_000);
    setHidden(true);
    advance(GRAPHICS_STOPPED_MS);
    expect(notice.shown).toBe(0);
    setHidden(false);
    advance(GRAPHICS_STOPPED_MS);
    expect(notice.shown).toBe(1);
  });

  it("WebGPU's lost device never comes back: at once", async () => {
    const notice = { shown: 0, show: () => void notice.shown++, hide: () => undefined };
    watchGraphicsStopped(new EventTarget(), notice, undefined, Promise.resolve({ reason: "unknown" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(notice.shown).toBe(1);
    const quiet = { shown: 0, show: () => void quiet.shown++, hide: () => undefined };
    watchGraphicsStopped(new EventTarget(), quiet, undefined, Promise.resolve({ reason: "destroyed" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(quiet.shown).toBe(0);
  });

  it("stops watching and takes the message away", () => {
    const { notice, lose, advance, stop } = setUp();
    lose();
    advance(GRAPHICS_STOPPED_MS);
    stop();
    expect(notice.hidden).toBe(1);
    lose();
    advance(GRAPHICS_STOPPED_MS * 2);
    expect(notice.shown).toBe(1);
  });
});
