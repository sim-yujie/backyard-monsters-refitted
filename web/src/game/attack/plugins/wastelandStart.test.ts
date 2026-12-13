// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { FROSTMAW_ANGRY_NOTE, FROSTMAW_LINES, FROSTMAW_SPEAKER, FROSTMAW_START_REPLY } from "@/game/raid/frostmawLines";
import { wastelandTarget } from "@/game/wasteland/wastelandAttack";
import type { WastelandAttackStart } from "@/api/wastelandAttack";
import type { BaseLoadResponse } from "@/api/types";
import { wastelandStartPlugin } from "./wastelandStart";

/**
 * Frostmaw's line as a Frozen Wasteland battle starts (owner, 13 Dec 2026),
 * as Moloch's taunt as a Descent yard opens; on an angry yard (the player's
 * trash talk after their last battle) one line says what that means.
 */

const targetOf = (wasteland: AttackTarget["wasteland"]): AttackTarget =>
  ({ baseid: "305", kind: "wild", name: "Frostmaw", mapversion: 1, frostmaw: true, ...(wasteland && { wasteland }) }) as AttackTarget;

describe("Frostmaw as a Wasteland battle starts", () => {
  let modal: HTMLElement;
  let teardown: (() => void) | void;

  beforeEach(() => {
    modal = document.createElement("div");
    document.body.append(modal);
  });

  afterEach(() => {
    teardown?.();
    teardown = undefined;
    modal.remove();
  });

  const said = (): HTMLElement | null => modal.querySelector(".inferno-popup--frostmaw");
  const mount = (target: AttackTarget) => {
    teardown = wastelandStartPlugin({ target, modal } as unknown as AttackMounts);
  };

  it("welcomes the player with his face, name, line and the player's one answer", () => {
    mount(targetOf({ owner: null, throne: false }));
    const popup = said()!;
    expect(popup.textContent).toContain(FROSTMAW_SPEAKER);
    for (const line of FROSTMAW_LINES.wastelandStart) expect(popup.textContent).toContain(line);
    expect(popup.querySelector(".frostmaw-face")).not.toBeNull();
    const buttons = [...popup.querySelectorAll(".inferno-popup__actions button")].map((one) => one.textContent);
    expect(buttons).toEqual([FROSTMAW_START_REPLY]);
    // Not angry: no warning line.
    expect(popup.querySelector(".inferno-says__note")).toBeNull();
    (popup.querySelector(".inferno-popup__actions button") as HTMLButtonElement).click();
    expect(said()).toBeNull();
  });

  it("an angry yard says so in one short line", () => {
    mount(targetOf({ owner: null, throne: false, angry: true }));
    const popup = said()!;
    expect(popup.classList.contains("inferno-popup--frostmaw-angry")).toBe(true);
    expect(popup.querySelector(".inferno-says__note")!.textContent).toBe(FROSTMAW_ANGRY_NOTE);
  });

  it("says nothing on any other attack, and goes with the scene", () => {
    mount(targetOf(undefined));
    expect(said()).toBeNull();
    mount(targetOf({ owner: null, throne: false }));
    expect(said()).not.toBeNull();
    teardown?.();
    teardown = undefined;
    expect(said()).toBeNull();
  });

  it("the server's angry start reaches the attack's target", () => {
    const start = { error: 0, kind: "wasteland", attackid: 7, base: {}, defenderforces: {}, owner: null, throne: false } as unknown as WastelandAttackStart;
    const save = { buildingdata: {}, monsters: {} } as unknown as BaseLoadResponse;
    expect(wastelandTarget(save, start, "305").wasteland).toEqual({ owner: null, throne: false });
    expect(wastelandTarget(save, { ...start, angry: true }, "305").wasteland).toEqual({ owner: null, throne: false, angry: true });
  });
});
