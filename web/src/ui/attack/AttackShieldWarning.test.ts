// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { ATTACK_SHIELD_TEXT, confirmAttackEndsShield } from "./AttackShieldWarning";

const click = (host: HTMLElement, label: string): void => {
  [...host.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
};

describe("confirmAttackEndsShield (owner, 14 Dec 2026)", () => {
  it("asks in the owner's words, says the shield left, and resolves true on Attack", async () => {
    const host = document.createElement("div");
    const answer = confirmAttackEndsShield(host, 6 * 86_400 + 23 * 3_600);
    expect(host.textContent).toContain("Attacking will end your shield. Attack anyway?");
    expect(host.textContent).toContain("6 d 23 h of shield left");
    expect(host.querySelector(".attack-shield-dialog")).not.toBeNull();
    click(host, ATTACK_SHIELD_TEXT.go);
    expect(await answer).toBe(true);
    expect(host.querySelector(".attack-shield-dialog")).toBeNull();
  });

  it("resolves false on Cancel", async () => {
    const host = document.createElement("div");
    const answer = confirmAttackEndsShield(host, 3_600);
    click(host, ATTACK_SHIELD_TEXT.cancel);
    expect(await answer).toBe(false);
  });
});
