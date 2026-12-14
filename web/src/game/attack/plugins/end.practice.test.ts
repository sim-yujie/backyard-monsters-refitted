// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttackSavePayload, BaseLoadResponse, BaseSaveResponse } from "@/api/types";
import { AttackPresentation } from "@/game/attack/attackPresentation";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { LINES } from "@/game/guide/steps";
import { RETURN_HOME } from "@/game/inferno/descentText";
import { MAIN_YARD } from "@/game/yard/ownYards";
import { Notices } from "@/ui/maproom/Notices";
import { createEndPlugin } from "./end";

/**
 * The guided start's practice attack ends on a panel that leads on by itself
 * (tutorial-fix, 14 Dec 2026): won, Bob says what comes next and Return Home
 * goes home, where Goals waits; lost, Try again gives Bob's free retry
 * straight away and opens the map, with no Return to map first. Bob's line is
 * a row of the panel, above its button, so it covers none of the result.
 */

const campYard = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "1",
    type: "tribe",
    buildingdata: { "1": { id: 1, t: 14, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 1000, r3: 0, r4: 0 },
    attackid: 91,
  }) as unknown as BaseLoadResponse;

const target = (baseid = "1"): AttackTarget => ({
  baseid,
  kind: "wild",
  name: "Practice camp",
  roster: {
    monsters: { C1: 15 },
    levels: {},
    champions: [],
    flingerLevel: 1,
    flingCapacity: 120,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  },
  load: campYard(),
  mapversion: 1,
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

describe("the practice attack's end panel", () => {
  let modal: HTMLElement;
  let notices: Notices;
  let goToOutpost: ReturnType<typeof vi.fn>;
  let goToMap: ReturnType<typeof vi.fn>;
  let teardown: (() => void) | void;

  beforeEach(() => {
    modal = document.createElement("div");
    document.body.append(modal);
    notices = new Notices().mount(document.body);
    goToOutpost = vi.fn();
    goToMap = vi.fn();
  });

  afterEach(() => {
    teardown?.();
    notices.destroy();
    modal.remove();
  });

  type Outcome = "retry" | "won" | "failed";
  const run = async (damage: number, retry = vi.fn(async (): Promise<Outcome> => "retry"), on = target()) => {
    const session = new AttackSession({ target: on, seed: 1 });
    session.start();
    const save = vi.fn(async (_payload: AttackSavePayload) => ({ error: 0, basesaveid: 0 }) as unknown as BaseSaveResponse);
    teardown = createEndPlugin({ save, saveOnLeave: save, now: () => 0, practiceRetry: retry })({
      session,
      target: on,
      modal,
      notices,
      goToMap,
      goToOutpost,
      showResources: vi.fn(),
      presentation: new AttackPresentation(),
      creditLoot: vi.fn(),
    } as unknown as AttackMounts);
    const real = session.state.bind(session);
    vi.spyOn(session, "state").mockImplementation(() => ({ ...real(), damagePercent: damage }));
    session.appendFling({ x: 360, y: 0, monsters: { C1: 15 } });
    session.retreat();
    await flush();
    return { retry };
  };

  const returnButton = () => modal.querySelector<HTMLButtonElement>(".attack-end__return")!;
  const bob = () => modal.querySelector<HTMLElement>(".attack-end__bob");

  it("won: Bob says what comes next, above Return Home, which goes home", async () => {
    await run(100);
    expect(bob()?.textContent).toBe(LINES.won);
    // Bob is in the button row, before the buttons, after the result and the loot.
    expect(bob()?.parentElement?.classList.contains("attack-end__actions")).toBe(true);
    expect(bob()?.nextElementSibling).not.toBeNull();
    expect(returnButton().textContent).toBe(RETURN_HOME);
    returnButton().click();
    expect(goToOutpost).toHaveBeenCalledWith(MAIN_YARD);
    expect(goToMap).not.toHaveBeenCalled();
  });

  it("lost: Try again gives the free retry at once and opens the map", async () => {
    const { retry } = await run(60);
    expect(bob()?.textContent).toBe(LINES.lostHere);
    expect(returnButton().textContent).toBe("Try again");
    returnButton().click();
    returnButton().click();
    await flush();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(goToMap).toHaveBeenCalledTimes(1);
  });

  it("lost, but the server's copy of the camp says beaten: home instead", async () => {
    await run(60, vi.fn(async (): Promise<Outcome> => "won"));
    returnButton().click();
    await flush();
    expect(goToOutpost).toHaveBeenCalledWith(MAIN_YARD);
    expect(goToMap).not.toHaveBeenCalled();
  });

  it("any other Map Room 1 tribe keeps its own panel: no Bob, Return to map", async () => {
    await run(100, undefined, target("2"));
    expect(bob()).toBeNull();
    expect(returnButton().textContent).toBe("Return to map");
  });
});
