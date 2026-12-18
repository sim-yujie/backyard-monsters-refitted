// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import type { AttackSavePayload, BaseLoadResponse, BaseSaveResponse } from "@/api/types";
import { AttackPresentation } from "@/game/attack/attackPresentation";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { buildAttackSave } from "@/game/attack/attackSave";
import { DESCENT_GLOATS, DESCENT_TAUNTS, DESCENT_WHIMPERS, RETURN_HOME } from "@/game/inferno/descentText";
import { INFERNO_YARD, MAIN_YARD } from "@/game/yard/ownYards";
import { Notices } from "@/ui/maproom/Notices";
import { descentPlugin } from "./descent";
import { END_PANEL_MAX_WAIT_MS, REPLAY_MISMATCH_SETTLES, SERVER_RESULT_USED, createEndPlugin } from "./end";

/**
 * A Descent attack's end (Inferno WP 1.13): the save names the yard and
 * sends no `destroyed` (the server's Inferno yard derives none), Moloch's
 * word follows the server's landing (whimper, capture; or gloat),
 * and Return Home goes back to the main yard. His taunt opens the attack.
 */

const descentYard = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "207",
    type: "inferno",
    buildingdata: { "1": { id: 1, t: 14, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 1000, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const targetOf = (yard = 7): AttackTarget => ({
  baseid: String(200 + yard),
  kind: "wild",
  name: "Moloch",
  roster: { monsters: { C1: 3 }, levels: {}, champions: [], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
  load: { ...descentYard(), baseid: String(200 + yard) } as BaseLoadResponse,
  descentYard: yard,
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const buttonNamed = (root: ParentNode, label: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll("button")].find((one) => one.textContent === label);

const landing = (won: boolean, captured = false) => ({
  error: 0,
  basesaveid: 0,
  descent: {
    won,
    damage: won ? 95 : 40,
    level: won ? 8 : 7,
    loot: { r1: 120, r2: 80, r3: 0, r4: 0 },
    total: { r1: 1120, r2: 580, r3: 10, r4: 0 },
    captured,
  },
});

describe("a Descent attack's end", () => {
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

  const run = async (
    target: AttackTarget,
    response: unknown,
    presentation = new AttackPresentation(),
    refusal?: unknown,
  ) => {
    const session = new AttackSession({ target, seed: 1 });
    session.start();
    const save = vi.fn(async (_payload: AttackSavePayload) => {
      if (refusal) throw refusal;
      return response as BaseSaveResponse;
    });
    const creditLoot = vi.fn();
    teardown = createEndPlugin({ save, saveOnLeave: save, now: () => 0 })({
      session,
      target,
      modal,
      notices,
      goToMap,
      goToOutpost,
      presentation,
      creditLoot,
    } as unknown as AttackMounts);
    session.appendFling({ x: -100, y: -100, monsters: { C1: 1 } });
    session.retreat();
    await flush();
    return { save, session, creditLoot };
  };

  it("fights as an Inferno yard and saves no destroyed flag", () => {
    const session = new AttackSession({ target: targetOf(), seed: 1 });
    session.appendFling({ x: -100, y: -100, monsters: { C1: 1 } });
    const payload = buildAttackSave(session);
    expect(payload.baseid).toBe("207");
    expect(payload.destroyed).toBeUndefined();
  });

  it("a beaten yard: whimper, then home, with no second loot screen over the end panel's", async () => {
    const { save } = await run(targetOf(7), landing(true));
    expect(save).toHaveBeenCalledTimes(1);
    expect(modal.textContent).toContain(DESCENT_WHIMPERS[6]!.moloch);
    buttonNamed(modal, DESCENT_WHIMPERS[6]!.reply)!.click();
    await flush();
    expect(modal.textContent).not.toContain("You just looted one of Moloch's bases");
    expect(modal.querySelector(".descent-report")).toBeNull();
    expect(modal.querySelectorAll(".inferno-popup")).toHaveLength(0);
    expect(modal.querySelector(".descent-capture")).toBeNull();
    const home = modal.querySelector<HTMLButtonElement>(".attack-end__return")!;
    expect(home.textContent).toBe(RETURN_HOME);
    home.click();
    expect(goToOutpost).toHaveBeenCalledWith(MAIN_YARD);
    expect(goToMap).not.toHaveBeenCalled();
  });

  it("Moloch's word waits for the end panel, so it opens over it", async () => {
    vi.useFakeTimers();
    try {
      let settling = true;
      const presentation = new AttackPresentation();
      presentation.hold(() => settling);
      const { save } = await run(targetOf(7), landing(true), presentation);
      expect(save).toHaveBeenCalledTimes(1);
      expect(modal.querySelector(".attack-end__return")).toBeNull();
      expect(modal.textContent).not.toContain(DESCENT_WHIMPERS[6]!.moloch);
      settling = false;
      vi.advanceTimersByTime(END_PANEL_MAX_WAIT_MS);
      const panel = modal.querySelector(".attack-end__return")!;
      const whimper = buttonNamed(modal, DESCENT_WHIMPERS[6]!.reply)!;
      expect(panel.compareDocumentPosition(whimper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the end panel shows the landing's loot as Bone, Coal, Sulfur and Magma, and leaves the HUD's pool alone", async () => {
    const { creditLoot } = await run(targetOf(7), landing(true));
    const items = [...modal.querySelectorAll<HTMLElement>(".attack-end__loot-item")];
    expect(items.map((item) => item.title)).toEqual(["Bone: 120 gained", "Coal: 80 gained", "Sulfur: 0", "Magma: 0"]);
    expect(items.map((item) => item.querySelector<HTMLElement>(".res-icon")?.dataset["realm"])).toEqual([
      "inferno", "inferno", "inferno", "inferno",
    ]);
    expect(modal.querySelector<HTMLElement>(".attack-end__storage")!.hidden).toBe(true);
    // The landing filled the Inferno purse; the HUD here shows the main yard's.
    expect(creditLoot).not.toHaveBeenCalled();
  });

  it("a lost attack: Moloch gloats", async () => {
    await run(targetOf(3), landing(false));
    expect(modal.textContent).toContain(DESCENT_GLOATS[2]!.moloch);
    buttonNamed(modal, DESCENT_GLOATS[2]!.reply)!.click();
    await flush();
    expect(modal.querySelector(".descent-report")).toBeNull();
  });

  it("a save the server's replay refused says the attack will still be settled, never that nothing was saved", async () => {
    // Max's Descent (12 Nov 2026): the panel said "Nothing from this attack
    // was saved" while the finaliser landed the attack from its checkpoint,
    // spending the army and moving the Descent on.
    const refused = new ApiError("no", { status: 409, details: { data: { reason: "replayMismatch" } } });
    await run(targetOf(2), landing(true), new AttackPresentation(), refused);
    expect(modal.textContent).toContain(REPLAY_MISMATCH_SETTLES);
    expect(modal.textContent).not.toContain("Nothing from this attack was saved");
    // Nothing landed yet, so Moloch has no word.
    expect(modal.textContent).not.toContain(DESCENT_WHIMPERS[1]!.moloch);
  });

  it("a save the server's battle overruled lands its result: the panel says so and shows the server's outcome", async () => {
    // Owner, 12 Nov 2026: when the screen and the server disagree, the
    // Descent keeps the server's full fight (`descent.overruled`).
    const overruled = { ...landing(true), descent: { ...landing(true).descent, damage: 93, overruled: true } };
    await run(targetOf(2), overruled);
    expect(modal.querySelector(".attack-end__status")!.textContent).toContain(SERVER_RESULT_USED);
    expect(modal.querySelector(".attack-end__outcome")!.textContent).toBe("Victory! Moloch's camp is defeated.");
    // Moloch's word follows the landing, as for any landed Descent attack.
    expect(modal.textContent).toContain(DESCENT_WHIMPERS[1]!.moloch);
  });

  it("an overruled loss shows the server's damage, whatever the screen fought", async () => {
    const lost = { ...landing(false), descent: { ...landing(false).descent, damage: 61, overruled: true } };
    await run(targetOf(3), lost);
    expect(modal.querySelector(".attack-end__outcome")!.textContent).toBe("Moloch's camp still stands.");
    // The bar follows the server's damage, its win mark at 90%.
    expect(modal.querySelector(".attack-end__damage")!.getAttribute("aria-valuetext")).toBe("61% damage, 90% wins");
    expect(modal.textContent).toContain(DESCENT_GLOATS[2]!.moloch);
  });

  it("a late save the server answers as already saved shows that landing, as any saved result (patch 10.2)", async () => {
    // A phone that slept through the fight: the server landed it from its
    // checkpoint, fought on to its end, and answers the woken phone's save with it.
    await run(targetOf(7), { ...landing(true), alreadysaved: 1 });
    expect(modal.querySelector(".attack-end__status")!.textContent).toContain("Result saved.");
    expect(modal.textContent).not.toMatch(/no longer yours/);
    expect(modal.querySelector<HTMLElement>(".attack-end__retry")!.hidden).toBe(true);
    expect(modal.textContent).toContain(DESCENT_WHIMPERS[6]!.moloch);
  });

  it("a landing the server did not overrule keeps the plain saved line", async () => {
    await run(targetOf(7), landing(true));
    expect(modal.querySelector(".attack-end__status")!.textContent).toContain("Result saved.");
    expect(modal.textContent).not.toContain(SERVER_RESULT_USED);
  });

  it("the 13th win: the capture's Start Building! opens the Inferno yard", async () => {
    await run(targetOf(13), landing(true, true));
    buttonNamed(modal, DESCENT_WHIMPERS[12]!.reply)!.click();
    await flush();
    expect(modal.textContent).toContain("You Defeated Moloch!");
    buttonNamed(modal, "Start Building!")!.click();
    expect(goToOutpost).toHaveBeenCalledWith(INFERNO_YARD);
  });

  it("Moloch's taunt opens a Descent attack, and only a Descent attack", () => {
    const off = descentPlugin({ target: targetOf(4), modal } as unknown as AttackMounts);
    expect(modal.textContent).toContain(DESCENT_TAUNTS[3]!.moloch);
    expect(buttonNamed(modal, DESCENT_TAUNTS[3]!.reply)).toBeDefined();
    off?.();
    expect(modal.textContent).not.toContain(DESCENT_TAUNTS[3]!.moloch);
    const { descentYard: _, ...plain } = targetOf(4);
    expect(descentPlugin({ target: plain, modal } as unknown as AttackMounts)).toBeUndefined();
  });
});
