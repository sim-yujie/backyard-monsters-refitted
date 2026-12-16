// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttackSavePayload, BaseLoadResponse, BaseSaveResponse } from "@/api/types";
import type { WastelandLanded } from "@/api/wastelandAttack";
import { AttackPresentation } from "@/game/attack/attackPresentation";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { FROSTMAW_ANSWERS, FROSTMAW_LINES, FROSTMAW_LOST_REPLY, FROSTMAW_SPEAKER, type WastelandClearMoment } from "@/game/raid/frostmawLines";
import { takeWastelandReturn } from "@/game/wasteland/wastelandAttack";
import { Notices } from "@/ui/maproom/Notices";
import { createEndPlugin } from "./end";

/**
 * A Frozen Wasteland attack's end (owner, 12 Dec 2026: "after a battle is
 * completed just like moloch's lines in the descent yards"): once the server
 * has landed it, Frostmaw's face and line over the end panel in Moloch's
 * popup, the biggest clear's line first.
 */

const wastelandYard = (baseid: string): BaseLoadResponse =>
  ({
    error: 0,
    baseid,
    frostmaw: true,
    buildingdata: { "1": { id: 1, t: 14, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 1000, r3: 0, r4: 0 },
    attackid: 91,
  }) as unknown as BaseLoadResponse;

const targetOf = (baseid = "337", throne = false): AttackTarget => ({
  baseid,
  kind: "wild",
  name: "Frostmaw",
  roster: { monsters: { C1: 3 }, levels: {}, champions: [], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
  mapversion: 1,
  load: wastelandYard(baseid),
  frostmaw: true,
  wasteland: { owner: null, throne },
});

const landing = (wasteland: Partial<WastelandLanded>) => ({
  error: 0,
  basesaveid: 0,
  lootcredited: { r1: 10, r2: 0, r3: 0, r4: 0 },
  wasteland: { baseid: "337", owner: null, damage: 95, cleared: true, throneCleared: false, ring: 3, helperShiny: 0, ...wasteland },
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const buttonNamed = (root: ParentNode, label: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll("button")].find((one) => one.textContent === label);

describe("a Frozen Wasteland attack's end", () => {
  let modal: HTMLElement;
  let notices: Notices;
  let teardown: (() => void) | void;

  beforeEach(() => {
    modal = document.createElement("div");
    document.body.append(modal);
    notices = new Notices().mount(document.body);
  });

  afterEach(() => {
    teardown?.();
    notices.destroy();
    modal.remove();
    takeWastelandReturn();
  });

  const answered = vi.fn(async (_baseid: string, _attackid: number, answer: "trash" | "polite") => ({
    error: 0,
    answer,
    angry: answer === "trash",
  }));

  const run = async (target: AttackTarget, response: unknown) => {
    const session = new AttackSession({ target, seed: 1 });
    session.start();
    const save = vi.fn(async (_payload: AttackSavePayload) => response as BaseSaveResponse);
    answered.mockClear();
    teardown = createEndPlugin({ save, saveOnLeave: save, now: () => 0, answerFrostmaw: answered })({
      session,
      target,
      modal,
      notices,
      goToMap: vi.fn(),
      goToOutpost: vi.fn(),
      presentation: new AttackPresentation(),
      creditLoot: vi.fn(),
    } as unknown as AttackMounts);
    session.appendFling({ x: -100, y: -100, monsters: { C1: 1 } });
    session.retreat();
    await flush();
    return { save };
  };

  const said = (): HTMLElement | null => modal.querySelector(".inferno-popup--frostmaw");

  it("a Keep cleared: his face, name and Keep line over the end panel, in Moloch's popup", async () => {
    await run(targetOf("337"), landing({ ring: 3 }));
    const popup = said();
    expect(popup).not.toBeNull();
    expect(popup!.classList.contains("inferno-popup")).toBe(true);
    expect(popup!.textContent).toContain(FROSTMAW_SPEAKER);
    for (const line of FROSTMAW_LINES.keepCleared) expect(popup!.textContent).toContain(line);
    expect(popup!.querySelector(".inferno-says .frostmaw-face")).not.toBeNull();
    // Over the end panel: mounted after it.
    expect(modal.lastElementChild?.contains(popup)).toBe(true);
    buttonNamed(popup!, FROSTMAW_ANSWERS.keepCleared.polite)!.click();
    expect(said()).toBeNull();
  });

  it("two answers after a clear (owner, 13 Dec 2026): trash talk, red with a warning sign, and polite; no hint line", async () => {
    await run(targetOf("337"), landing({ ring: 3 }));
    const popup = said()!;
    const buttons = [...popup.querySelectorAll<HTMLButtonElement>(".inferno-popup__actions button")];
    expect(buttons.map((one) => one.textContent)).toEqual([FROSTMAW_ANSWERS.keepCleared.trash, FROSTMAW_ANSWERS.keepCleared.polite]);
    expect(buttons[0]!.classList.contains("frostmaw-answer--trash")).toBe(true);
    expect(buttons[0]!.querySelector("svg.inferno-popup__answer-icon")).not.toBeNull();
    expect(buttons[1]!.querySelector("svg")).toBeNull();
    expect(popup.querySelector(".inferno-says__note")).toBeNull();
    for (const answers of Object.values(FROSTMAW_ANSWERS)) {
      expect(answers.trash.length).toBeLessThanOrEqual(25);
      expect(answers.polite.length).toBeLessThanOrEqual(25);
    }
  });

  const clears: readonly [WastelandClearMoment, Partial<WastelandLanded>][] = [
    ["yardWon", { ring: 0 }],
    ["keepCleared", { ring: 3 }],
    ["throneCleared", { baseid: "343", ring: 4, throneCleared: true }],
    // An outer camp cleared last, after the Throne (patch 11.10: the Throne's own clear plays its line).
    ["mapCleared", { baseid: "301", ring: 0, mapCleared: true }],
  ];
  it.each(clears)("%s: the two answers", async (moment, landed) => {
    await run(targetOf(landed.baseid ?? "337"), landing(landed));
    const labels = [...said()!.querySelectorAll(".inferno-popup__actions button")].map((one) => one.textContent);
    expect(labels).toEqual([FROSTMAW_ANSWERS[moment].trash, FROSTMAW_ANSWERS[moment].polite]);
  });

  it("a loss (the yard still stands): his line and one OK, no answer sent, no anger (owner, Patch 11.4 review)", async () => {
    await run(targetOf("305"), landing({ baseid: "305", ring: 0, damage: 40, cleared: false }));
    const popup = said()!;
    for (const line of FROSTMAW_LINES.yardLost) expect(popup.textContent).toContain(line);
    const buttons = [...popup.querySelectorAll<HTMLButtonElement>(".inferno-popup__actions button")];
    expect(buttons.map((one) => one.textContent)).toEqual([FROSTMAW_LOST_REPLY]);
    expect(popup.querySelector(".frostmaw-answer--trash, .inferno-says__note")).toBeNull();
    buttons[0]!.click();
    expect(said()).toBeNull();
    expect(answered).not.toHaveBeenCalled();
  });

  it("a helper held at 89% (owner, 13 Dec 2026): weakened, his line and one OK, and the panel says the friend finishes it", async () => {
    const target = { ...targetOf("319"), wasteland: { owner: 3259, throne: false } };
    await run(target, landing({ baseid: "319", owner: 3259, ring: 0, damage: 89, capped: true, cleared: false, helperShiny: 5 }));
    const popup = said()!;
    for (const line of FROSTMAW_LINES.yardWeakened) expect(popup.textContent).toContain(line);
    const buttons = [...popup.querySelectorAll<HTMLButtonElement>(".inferno-popup__actions button")];
    expect(buttons.map((one) => one.textContent)).toEqual([FROSTMAW_LOST_REPLY]);
    const panel = modal.querySelector(".attack-end")!;
    expect(panel.textContent).toContain("Yard weakened");
    expect(panel.querySelector(".attack-end__outcome")!.textContent).toBe("Weakened to 89%: your friend lands the final blow.");
    expect(panel.textContent).not.toContain("destroyed.");
    buttons[0]!.click();
    expect(answered).not.toHaveBeenCalled();
  });

  it("a helper's words name the caller (owner, 13 Dec 2026: the actual username)", async () => {
    const name = "FrostyHelperName2026";
    const target = { ...targetOf("319"), wasteland: { owner: 3259, ownerName: name, throne: false } };
    await run(target, landing({ baseid: "319", owner: 3259, ring: 0, damage: 89, capped: true, cleared: false, helperShiny: 5 }));
    const popup = said()!;
    expect(popup.textContent).toContain("Weakened, not beaten.");
    expect(popup.textContent).toContain(`${name} still has to face me.`);
    expect(popup.textContent).not.toContain("Your friend");
    const panel = modal.querySelector(".attack-end")!;
    expect(panel.querySelector(".attack-end__outcome")!.textContent).toBe(`Weakened to 89%: ${name} lands the final blow.`);
  });

  it("the trash talk is sent to the server with the landed attack, once, and closes the popup", async () => {
    await run(targetOf("337"), landing({ ring: 3, attackid: 4242 }));
    buttonNamed(said()!, FROSTMAW_ANSWERS.keepCleared.trash)!.click();
    expect(said()).toBeNull();
    expect(answered).toHaveBeenCalledTimes(1);
    expect(answered).toHaveBeenCalledWith("337", 4242, "trash");
  });

  it("the polite answer is sent too; a landing that names no attack uses the attack's own id", async () => {
    await run(targetOf("305"), landing({ baseid: "305", ring: 0 }));
    buttonNamed(said()!, FROSTMAW_ANSWERS.yardWon.polite)!.click();
    expect(answered).toHaveBeenCalledWith("305", 91, "polite");
  });

  it("closing him without an answer sends nothing", async () => {
    await run(targetOf("337"), landing({ ring: 3 }));
    teardown?.();
    teardown = undefined;
    expect(answered).not.toHaveBeenCalled();
  });

  it("the Throne as the map's last yard: the Throne's line, not the whole map's (patch 11.10, owner 16 Dec 2026)", async () => {
    await run(targetOf("343", true), landing({ baseid: "343", ring: 4, throneCleared: true, mapCleared: true }));
    for (const line of FROSTMAW_LINES.throneCleared) expect(said()!.textContent).toContain(line);
    for (const line of FROSTMAW_LINES.mapCleared) expect(said()!.textContent).not.toContain(line);
    expect(modal.querySelectorAll(".inferno-popup--frostmaw")).toHaveLength(1);
  });

  it("says nothing when the server landed nothing", async () => {
    await run(targetOf("337"), { error: 0, basesaveid: 0 });
    expect(said()).toBeNull();
  });

  it("goes with the scene", async () => {
    await run(targetOf("337"), landing({}));
    expect(said()).not.toBeNull();
    teardown?.();
    teardown = undefined;
    expect(said()).toBeNull();
  });
});
