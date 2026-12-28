// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import { noteShinyLock, resetShinyLockForTests } from "@/game/shinyLock";
import { RelocateDialog, type RelocateDialogOptions } from "./RelocateDialog";

/**
 * "Move Main Yard Here" (outposts WP7, #186): Flash's warning and price, the
 * outpost's monsters that are lost with it, a confirm before the move, the
 * day's cooldown, and the server's refusal.
 */

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

const RICH = { r1: 500_000_000, r2: 500_000_000, r3: 500_000_000, r4: 500_000_000 };

let host: HTMLElement;

const open = (overrides: Partial<RelocateDialogOptions> = {}) => {
  host = document.createElement("div");
  document.body.append(host);
  const options: RelocateDialogOptions = {
    lost: { C1: 40, C12: 2 },
    cell: { col: 240, row: 208 },
    shiny: () => 2_000,
    held: () => RICH,
    storage: () => 23_050_000,
    move: vi.fn(async () => ({ error: 0, coords: [241, 208] as [number, number] })),
    onMoved: vi.fn(),
    ...overrides,
  };
  const dialog = new RelocateDialog(options).mount(host);
  return { dialog, options };
};

const buttonNamed = (name: string): HTMLButtonElement =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node.textContent === name && !node.closest("[hidden]"),
  )!;

afterEach(() => {
  host.remove();
  resetShinyLockForTests();
});

/** Escape on the page, as after a click on the dialog's text left focus there (#191). */
const escapeOnPage = (): void => {
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
};

describe("RelocateDialog", () => {
  it("shows Flash's warning, the price and every monster that is lost", () => {
    open();
    expect(host.querySelector(".panel__title")?.textContent).toBe("Move Main Yard Here");
    expect(host.textContent).toContain(
      "Relocating your yard to this outpost will destroy the outpost and all buildings on it. " +
        "Wild Monsters will claim your old main yard location.",
    );
    const lost = [...host.querySelectorAll(".relocate-dialog__lost-item")].map((row) =>
      row.textContent?.replace(/\s+/g, " ").trim(),
    );
    expect(lost).toHaveLength(2);
    expect(lost[0]).toContain("× 40");
    expect(lost[1]).toContain("× 2");
    expect(host.querySelectorAll(".takeover-dialog__cost li")).toHaveLength(4);
    expect(host.querySelector(".takeover-dialog__cost")?.textContent).toContain("30,000,000");
    expect(host.querySelector(".relocate-dialog__price")?.textContent).toBe("Price: 30M of each resource, or 1,500 Shiny.");
    expect(host.textContent).toContain("Have 500,000,000");
    expect(host.textContent).toContain("You have 2,000.");
    expect(buttonNamed("Pay 1,500 Shiny").disabled).toBe(false);
    expect(buttonNamed("Pay 30M of each").disabled).toBe(false);
  });

  it("says so when no monsters are lost", () => {
    open({ lost: {} });
    expect(host.querySelector(".relocate-dialog__lost-title")?.textContent).toBe(
      "No monsters live here, so none are lost.",
    );
    expect(host.querySelector(".relocate-dialog__lost-list")).toBeNull();
  });

  it("asks again with the spot and the price, the price tiles put away", () => {
    open();
    buttonNamed("Pay 30M of each").click();
    expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toContain(
      "Move your main yard to (240, 208) for 30,000,000 of each resource?",
    );
    expect(host.querySelector<HTMLElement>(".takeover-dialog__cost")?.hidden).toBe(true);
    buttonNamed("Back").click();
    expect(host.querySelector<HTMLElement>(".takeover-dialog__cost")?.hidden).toBe(false);
  });

  it("pays with Shiny: asks again with that price, then moves", async () => {
    const { options } = open({ held: () => ({ r1: 0, r2: 0, r3: 0, r4: 0 }) });
    expect(buttonNamed("Pay 30M of each").disabled).toBe(true);
    buttonNamed("Pay 1,500 Shiny").click();
    expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toContain(
      "Move your main yard to (240, 208) for 1,500 Shiny?",
    );
    buttonNamed("Move here").click();
    await flush();
    expect(options.move).toHaveBeenCalledWith("shiny", 1_500);
    expect(options.onMoved).toHaveBeenCalledWith([241, 208]);
  });

  it("too little Shiny, or Shiny locked: says so, and only resources can pay", () => {
    open({ shiny: () => 1_499 });
    expect(buttonNamed("Pay 1,500 Shiny").disabled).toBe(true);
    expect(host.textContent).toContain("Not enough Shiny. You have 1,499.");
    host.remove();

    // The balance reads 0 while the lock is on: it is not what is said.
    noteShinyLock(true);
    open({ shiny: () => 0 });
    expect(buttonNamed("Pay 1,500 Shiny").disabled).toBe(true);
    expect(host.textContent).toContain("Your Shiny is locked.");
    expect(host.textContent).not.toContain("You have 0");
    expect(buttonNamed("Pay 30M of each").disabled).toBe(false);
  });

  it("says what the player can store when that is below the price", () => {
    open({ held: () => ({ ...RICH, r2: 5 }) });
    expect(host.querySelector(".takeover-dialog__short")?.textContent).toBe(
      "The move costs 30,000,000 of each resource, but you can store only 23,050,000 of each.",
    );
  });

  it("marks each short resource, names them, and cannot be paid", () => {
    open({ held: () => ({ ...RICH, r2: 5, r4: 29_999_999 }), storage: () => 60_410_000 });
    const short = [...host.querySelectorAll(".relocate-dialog__tile--short")].map((tile) => tile.textContent);
    expect(short).toHaveLength(2);
    expect(short[0]).toContain("Have 5");
    expect(short[1]).toContain("Have 29,999,999");
    expect(host.querySelector(".takeover-dialog__short")?.textContent).toBe("Not enough Pebbles and Goo.");
    expect(buttonNamed("Pay 30M of each").disabled).toBe(true);
  });

  it("cannot be paid while the player's resources are not known", () => {
    open({ held: () => null });
    expect(buttonNamed("Pay 30M of each").disabled).toBe(true);
    expect(host.textContent).not.toContain("Have ");
  });

  it("a price that went up meanwhile: nothing moves, the new price shows and is what is paid next", async () => {
    const changed = new ApiError("the price is now 31,200,000 of each resource. Nothing was charged.", {
      status: 409,
      details: { status: 409, data: { reason: "priceChanged", price: 31_200_000 } } as never,
    });
    const move = vi
      .fn<RelocateDialogOptions["move"]>()
      .mockRejectedValueOnce(changed)
      .mockResolvedValueOnce({ error: 0, coords: [241, 208] });
    const { options } = open({ move });
    buttonNamed("Pay 30M of each").click();
    buttonNamed("Move here").click();
    await flush();
    expect(options.onMoved).not.toHaveBeenCalled();
    expect(host.querySelector(".takeover-dialog__status")?.textContent).toContain("the price is now 31,200,000");
    expect(host.querySelector(".takeover-dialog__cost")?.textContent).toContain("31,200,000");

    buttonNamed("Pay 31.2M of each").click();
    expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toContain("31,200,000 of each resource");
    buttonNamed("Move here").click();
    await flush();
    expect(move.mock.calls).toEqual([["resources", 30_000_000], ["resources", 31_200_000]]);
    expect(options.onMoved).toHaveBeenCalledWith([241, 208]);
  });

  it("confirms before moving, then moves and hands back the new cell", async () => {
    const { dialog, options } = open();
    buttonNamed("Pay 30M of each").click();
    expect(dialog.currentStep).toBe("confirm");
    expect(options.move).not.toHaveBeenCalled();
    expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toContain(
      "30,000,000 of each resource",
    );
    expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toContain(
      "its 42 monsters are lost",
    );
    buttonNamed("Move here").click();
    await flush();
    expect(options.move).toHaveBeenCalledWith("resources", 30_000_000);
    expect(options.onMoved).toHaveBeenCalledWith([241, 208]);
    expect(host.querySelector(".popup-backdrop")).toBeNull();
  });

  describe("the free move (patch 13.1)", () => {
    const UNTIL = new Date(2027, 0, 8, 14, 30).getTime() / 1000;
    const POOR = { r1: 5, r2: 0, r3: 0, r4: 0 };
    const free = (overrides: Partial<RelocateDialogOptions> = {}) =>
      open({ freeUntil: UNTIL, now: () => UNTIL - 60, held: () => POOR, ...overrides });
    const shown = (selector: string): boolean => !host.querySelector<HTMLElement>(selector)!.hidden;

    it("stands where the price is, with its end date, and can be used with no resources", async () => {
      const { options } = free();
      expect(host.querySelector(".relocate-dialog__free-title")?.textContent).toBe("Free move");
      expect(host.querySelector(".relocate-dialog__free-until")?.textContent).toBe(
        "You can use it once, until 8 January 2027, 14:30.",
      );
      expect(shown(".takeover-dialog__cost")).toBe(false);
      expect(shown(".relocate-dialog__price")).toBe(false);
      expect(shown(".takeover-dialog__short")).toBe(false);
      expect(buttonNamed("Use free move").disabled).toBe(false);
      expect(buttonNamed("Pay 1,500 Shiny")).toBeUndefined();
      buttonNamed("Use free move").click();
      expect(host.querySelector(".takeover-dialog__confirm-text")?.textContent).toBe(
        "Move your main yard to (240, 208) with your free move? This outpost and its buildings are destroyed, " +
          "and its 42 monsters are lost.",
      );
      expect(shown(".relocate-dialog__free")).toBe(false);
      buttonNamed("Move here").click();
      await flush();
      expect(options.move).toHaveBeenCalledWith("resources", 0);
      expect(options.onMoved).toHaveBeenCalledWith([241, 208]);
    });

    it("can be used while the player's resources are not known", () => {
      free({ held: () => null });
      expect(buttonNamed("Use free move").disabled).toBe(false);
    });

    it("none, or one that has ended: the normal price", () => {
      for (const overrides of [{ freeUntil: null }, { now: () => UNTIL }]) {
        free({ held: () => RICH, ...overrides });
        expect(shown(".relocate-dialog__free")).toBe(false);
        expect(buttonNamed("Pay 30M of each").disabled).toBe(false);
        host.remove();
      }
    });

    it("ran out before confirming: the normal price takes its place", async () => {
      const changed = new ApiError("the price is now 30,000,000 of each resource. Nothing was charged.", {
        status: 409,
        details: { status: 409, data: { reason: "priceChanged", price: 30_000_000 } } as never,
      });
      free({ held: () => RICH, move: vi.fn(async () => Promise.reject(changed)) });
      buttonNamed("Use free move").click();
      buttonNamed("Move here").click();
      await flush();
      expect(shown(".relocate-dialog__free")).toBe(false);
      expect(shown(".takeover-dialog__cost")).toBe(true);
      expect(host.querySelector(".takeover-dialog__cost")?.textContent).toContain("30,000,000");
      expect(buttonNamed("Pay 30M of each").disabled).toBe(false);
    });

    it("used in another window: the wait and the normal price show", async () => {
      free({ held: () => RICH, move: vi.fn(async () => ({ error: 0, cantMoveTill: 10_000 + 7_260, currenttime: 10_000 })) });
      buttonNamed("Use free move").click();
      buttonNamed("Move here").click();
      await flush();
      expect(host.querySelector(".takeover-dialog__status")?.textContent).toContain("Try again in 2h 1m");
      expect(shown(".relocate-dialog__free")).toBe(false);
      expect(buttonNamed("Pay 30M of each").disabled).toBe(true);
    });

    it("is kept when the move is refused for another reason", async () => {
      const refusal = new ApiError("that yard is under attack. Try again when the attack is over.", { status: 409 });
      free({ move: vi.fn(async () => Promise.reject(refusal)) });
      buttonNamed("Use free move").click();
      buttonNamed("Move here").click();
      await flush();
      expect(shown(".relocate-dialog__free")).toBe(true);
      expect(buttonNamed("Use free move").disabled).toBe(false);
    });
  });

  it("closes on Escape even when focus has left it, without moving (#191)", () => {
    const { options } = open();
    buttonNamed("Pay 30M of each").click();
    escapeOnPage();
    expect(host.querySelector("[role='dialog']")).toBeNull();
    expect(options.move).not.toHaveBeenCalled();
  });

  it("goes back without moving", () => {
    const { dialog, options } = open();
    buttonNamed("Pay 30M of each").click();
    buttonNamed("Back").click();
    expect(dialog.currentStep).toBe("choose");
    expect(options.move).not.toHaveBeenCalled();
  });

  it("shows the cooldown the server answers with, and offers no payment until it ends", async () => {
    const { dialog, options } = open({
      move: vi.fn(async () => ({ error: 0, cantMoveTill: 10_000 + 7_260, currenttime: 10_000 })),
    });
    buttonNamed("Pay 30M of each").click();
    buttonNamed("Move here").click();
    await flush();
    expect(options.onMoved).not.toHaveBeenCalled();
    expect(dialog.currentStep).toBe("choose");
    expect(host.querySelector(".takeover-dialog__status")?.textContent).toBe(
      "You have already moved your main yard. Try again in 2h 1m",
    );
    expect(buttonNamed("Pay 30M of each").disabled).toBe(true);
  });

  it("shows a refusal in Flash's words and offers the choice again", async () => {
    const refusal = new ApiError("that yard is under attack. Try again when the attack is over.", {
      status: 409,
    });
    const { dialog, options } = open({ move: vi.fn(async () => Promise.reject(refusal)) });
    buttonNamed("Pay 30M of each").click();
    buttonNamed("Move here").click();
    await flush();
    expect(options.onMoved).not.toHaveBeenCalled();
    expect(dialog.currentStep).toBe("choose");
    expect(host.querySelector(".takeover-dialog__status")?.textContent).toBe(
      "There was a problem relocating your yard: that yard is under attack. Try again when the attack is over.",
    );
  });
});
