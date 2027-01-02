// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_ATTACKS as serverLimit } from "../../../../server/src/services/dominion/rules";
import { DAILY_ATTACKS } from "./dailyAttacks";
import { dialWords, forgetDial, needleAngle, WarDial, type WarDialView } from "./WarDial";

const START = 1_900_000_000;
const DAY = 86_400;
const view: WarDialView = { now: START + 4 * DAY + 3600, startsAt: START, day: 5, endsAt: START + 14 * DAY, attacksLeft: 46 };
const needle = (dial: WarDial) => dial.element.querySelector<HTMLElement>(".war-dial__needle")!.style.transform;
const plain = (words: string) => words.replaceAll("\u00a0", " ");
const make = () => {
  const dial = new WarDial(() => view.now);
  document.body.append(dial.element);
  return dial;
};

beforeEach(forgetDial);
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("the war dial", () => {
  it("counts from the server's own daily limit", () => {
    expect(DAILY_ATTACKS).toBe(serverLimit);
  });

  it("leans left with every attack left, stands at half and leans right with none", () => {
    expect([100, 50, 0].map(left => needleAngle(left))).toEqual([-86, 0, 86]);
    expect(needleAngle(140)).toBe(-86);
  });

  it("shows the number, and dims once the day's attacks are used", () => {
    const dial = make();
    dial.update(view);
    expect(dial.element.textContent).toBe("46");
    expect(dial.element.dataset["state"]).toBe("ready");
    dial.update({ ...view, attacksLeft: 0 });
    expect(dial.element.textContent).toBe("0");
    expect(dial.element.dataset["state"]).toBe("spent");
    expect(dial.element.getAttribute("aria-label")).toBe("0 of 100 attacks left today");
  });

  it("swings from where the last screen's dial stood, and only then", () => {
    const first = make();
    first.update(view);
    expect(first.element.classList.contains("war-dial--turning")).toBe(false);
    const stops: string[] = [];
    const next = make();
    vi.spyOn(next.element, "getBoundingClientRect").mockImplementation(() => { stops.push(needle(next)); return new DOMRect(); });
    next.update({ ...view, attacksLeft: 45 });
    expect(stops).toEqual([needle(first)]);
    expect(next.element.classList.contains("war-dial--turning")).toBe(true);
    expect(needle(next)).toBe(`rotate(${needleAngle(45)}deg)`);
  });

  it("does not swing for a player who asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const dial = make();
    dial.update(view);
    dial.update({ ...view, attacksLeft: 45 });
    expect(dial.element.classList.contains("war-dial--turning")).toBe(false);
    expect(needle(dial)).toBe(`rotate(${needleAngle(45)}deg)`);
  });

  it("says on a tap when the attacks come back", () => {
    const dial = make();
    dial.update(view);
    dial.element.click();
    expect(plain(document.querySelector(".why-bubble")!.textContent!)).toBe("46 of 100 attacks left. Resets in 23h 0m.");
    expect(plain(dialWords({ ...view, attacksLeft: 0 }, view.now))).toBe("No attacks left today. Resets in 23h 0m.");
  });

  it("opens under the map's dial, which has the tools over it", () => {
    const dial = new WarDial(() => view.now, "below");
    document.body.append(dial.element);
    dial.update(view);
    dial.element.click();
    expect(document.querySelector(".why-bubble--below")).not.toBeNull();
  });

  it("promises no new attacks on the last day, and gives none before the start", () => {
    const last = { ...view, day: 14, now: view.endsAt - 7200 };
    expect(plain(dialWords(last, last.now))).toBe("46 of 100 attacks left. The season ends in 2h 0m.");
    expect(dialWords({ ...view, preparing: true }, view.now)).toBe("You get 100 attacks a day once the event begins.");
  });

  it("shows no number before the start and nothing after the season", () => {
    const dial = make();
    dial.update({ ...view, preparing: true });
    expect(dial.element.hidden).toBe(false);
    expect(dial.element.textContent).toBe("");
    expect(dial.element.dataset["state"]).toBe("waiting");
    dial.update({ ...view, now: view.endsAt, attacksLeft: 0 });
    expect(dial.element.hidden).toBe(true);
  });
});
