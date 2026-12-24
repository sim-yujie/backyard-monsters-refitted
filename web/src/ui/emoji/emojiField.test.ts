// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutLine } from "@/game/emoji/emojiText";
import { EmojiField } from "./emojiField";

let form: HTMLFormElement;
let input: HTMLInputElement;
let field: EmojiField;

beforeEach(() => {
  form = document.createElement("form");
  input = document.createElement("input");
  field = new EmojiField({ input, host: () => ({ parent: document.body, before: form }), cut: cutLine });
  form.append(input, field.button);
  document.body.append(form);
});

afterEach(() => {
  field.destroy();
  document.body.replaceChildren();
  localStorage.clear();
});

const type = (text: string): void => {
  input.focus();
  input.value = text;
  input.setSelectionRange(text.length, text.length);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const picker = (): HTMLElement | null => document.querySelector(".emoji-picker");
const suggested = (): string[] => [...document.querySelectorAll(".emoji-suggest__row")].map((row) => row.textContent ?? "");

describe("EmojiField without the cats' font (jsdom has none)", () => {
  it("opens the picker with a tab per set, no Pepe, and puts the pick where the caret is", async () => {
    type("gg wp");
    input.setSelectionRange(2, 2);
    field.button.click();
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    expect([...picker()!.querySelectorAll("[role=tab]")].map((tab) => tab.getAttribute("aria-label"))).toEqual(["Emoji", "Cats"]);
    picker()!.querySelector<HTMLElement>('[data-set="neocat"]')!.click();
    picker()!.querySelector<HTMLElement>('[aria-label=":cathappy:"]')!.click();
    expect(input.value).toBe("gg:cathappy: wp");
    field.button.click();
    expect(picker()).toBeNull();
  });

  it("searches, and Escape in the picker closes only the picker", async () => {
    field.button.click();
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    const search = picker()!.querySelector("input")!;
    search.value = "zzzzz";
    search.dispatchEvent(new Event("input"));
    expect(picker()!.textContent).toContain("Nothing found");
    const outer = vi.fn();
    document.body.addEventListener("keydown", outer, { once: true });
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(picker()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
  });

  it("suggests while a code is typed; Enter takes it and does not send", async () => {
    type("so :catangr");
    await vi.waitFor(() => expect(suggested()).toContain(":catangry:"));
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(input.value).toBe("so :catangry:");
    expect(suggested()).toEqual([]);
  });

  it("does not take a time for a code", async () => {
    type("at 10:30");
    await new Promise((done) => setTimeout(done, 20));
    expect(suggested()).toEqual([]);
  });

  it("turns a finished ordinary code into the emoji", async () => {
    type("ha :joy:");
    await vi.waitFor(() => expect(input.value).toBe("ha 😂"));
  });
});
