// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { SHIELDED_OUTPOSTS_TEXT, SHIELDED_ROWS, confirmUseShieldedOutposts } from "./ShieldedOutpostsWarning";

/** Desk card pvp-war1 (owner, 15 Dec 2026): the warning before flinging from shielded outposts. */

const NOW = 1_000_000;
const outpost = (index: number) => ({ baseid: `o${index}`, col: 240 + index, row: 208, ends: NOW + 2 * 3600 + 60 * index });

afterEach(() => document.body.replaceChildren());

describe("confirmUseShieldedOutposts", () => {
  it("names each outpost with its shield left, and resolves true on Use them", async () => {
    const modal = document.createElement("div");
    document.body.append(modal);
    const answer = confirmUseShieldedOutposts(modal, [outpost(1), outpost(2)], NOW);
    const dialog = modal.querySelector(".shielded-outposts-dialog")!;
    expect(dialog.querySelector(".panel__title")?.textContent).toBe(SHIELDED_OUTPOSTS_TEXT.title);
    const rows = [...dialog.querySelectorAll(".shielded-outposts-dialog__row")];
    expect(rows.map((row) => row.querySelector(".shielded-outposts-dialog__name")?.textContent)).toEqual([
      "Outpost 241, 208",
      "Outpost 242, 208",
    ]);
    expect(rows[0]!.querySelector(".shielded-outposts-dialog__left")?.textContent).toBe("2 h left");
    dialog.querySelector<HTMLButtonElement>("[data-use-shielded]")!.click();
    expect(await answer).toBe(true);
  });

  it("lists a few and counts the rest; Cancel resolves false", async () => {
    const modal = document.createElement("div");
    document.body.append(modal);
    const many = Array.from({ length: SHIELDED_ROWS + 3 }, (_, index) => outpost(index));
    const answer = confirmUseShieldedOutposts(modal, many, NOW);
    expect(modal.querySelectorAll(".shielded-outposts-dialog__row")).toHaveLength(SHIELDED_ROWS);
    expect(modal.querySelector(".shielded-outposts-dialog__more")?.textContent).toBe("+3 more");
    modal.querySelector<HTMLButtonElement>(".takeover-dialog__actions .btn--ghost")!.click();
    expect(await answer).toBe(false);
  });
});
