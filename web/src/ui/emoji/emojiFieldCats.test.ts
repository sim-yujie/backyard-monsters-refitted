// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutLine, LINE_STORED } from "@/game/emoji/emojiText";
import { MESSAGE_LIMIT } from "@/game/mail/mailbox";
import { MessageWriter } from "@/ui/messages/MessageWriter";
import { CAT_CHARS } from "./catChars";
import { EmojiField } from "./emojiField";

/** A cat in the box. */
const CAT = /[\uEE00-\uEEFF]/;
const cat = async (code: string): Promise<string> => (await import("./catPictures")).toChars(code);
const layer = (): HTMLElement | null => document.querySelector(".emoji-cats");
const drawn = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".emoji-cats__cat")].map((one) => /([a-z]+)\.webp/.exec(one.style.backgroundImage)?.[1] ?? "");

let input: HTMLInputElement;
let field: EmojiField;
let asked: { src: string; fail: () => void }[];

beforeEach(() => {
  Object.defineProperty(document, "fonts", { configurable: true, value: { load: async () => [{}] } });
  asked = [];
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      fail = (): void => {};
      constructor() {
        asked.push(this);
      }
      addEventListener(_: string, fail: () => void): void {
        this.fail = fail;
      }
    },
  );
  const form = document.createElement("form");
  input = document.createElement("input");
  input.maxLength = LINE_STORED;
  field = new EmojiField({ input, host: () => ({ parent: document.body, before: form }), cut: cutLine });
  form.append(input, field.button);
  document.body.append(form);
  input.focus();
});

afterEach(() => {
  field.destroy();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "fonts");
  vi.unstubAllGlobals();
  localStorage.clear();
});

const type = (text: string, caret = text.length): void => {
  input.value = text;
  input.setSelectionRange(caret, caret);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const shown = (): Promise<void> => vi.waitFor(() => expect(input.value).toMatch(CAT));
const clip = (type: "copy" | "cut"): { event: Event; taken: Record<string, string> } => {
  const taken: Record<string, string> = {};
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { clipboardData: { setData: (kind: string, text: string) => (taken[kind] = text) } });
  input.dispatchEvent(event);
  return { event, taken };
};

describe("a cat in the typing box", () => {
  it("typed out in full: one character with its picture, and its code to send", async () => {
    type("so :catangry:");
    await shown();
    expect(input.value).toHaveLength(4);
    expect(input.selectionStart).toBe(4);
    expect(drawn()).toEqual(["catangry"]);
    expect(input.getAttribute("aria-description")).toBe("so :catangry:");
    expect(field.toSend()).toBe("so :catangry:");
  });

  it("from the picker and from the suggestions", async () => {
    type("gg wp", 2);
    field.button.click();
    await vi.waitFor(() => expect(document.querySelector(".emoji-picker")).not.toBeNull());
    document.querySelector<HTMLElement>('[data-set="neocat"]')!.click();
    document.querySelector<HTMLElement>('[aria-label=":cathappy:"]')!.click();
    await shown();
    expect(input.value).toHaveLength(6);
    expect(input.selectionStart).toBe(3);
    field.close();
    input.focus();
    type(`${input.value} :catangr`);
    await vi.waitFor(() => expect(document.querySelector(".emoji-suggest__row")).not.toBeNull());
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(field.text).toBe("gg:cathappy: wp :catangry:");
    expect(drawn()).toEqual(["cathappy", "catangry"]);
  });

  it("keeps the caret by its words, wherever the code is", async () => {
    type("a :catangry: and :cathappy: b", 16);
    await shown();
    expect(input.selectionStart).toBe(7);
    expect(field.text).toBe("a :catangry: and :cathappy: b");
  });

  it("goes with one Backspace, picture and all", async () => {
    type("hi :catangry:");
    await shown();
    type(input.value.slice(0, -1));
    expect(field.text).toBe("hi ");
    expect(layer()).toBeNull();
    expect(input.hasAttribute("aria-description")).toBe(false);
  });

  it("leaves an unknown code, and a Pepe while they are off", async () => {
    type(":catangry: :catnosuch: :pepehappy:");
    await shown();
    expect(input.value.slice(1)).toBe(" :catnosuch: :pepehappy:");
  });

  it("copies and cuts as codes", async () => {
    type("x :catangry: y");
    await shown();
    input.setSelectionRange(2, 4);
    expect(clip("copy").taken).toEqual({ "text/plain": ":catangry: " });
    expect(input.value).toHaveLength(5);
    const { event, taken } = clip("cut");
    expect(event.defaultPrevented).toBe(true);
    expect(taken).toEqual({ "text/plain": ":catangry: " });
    expect(input.value).toBe("x y");
    input.setSelectionRange(0, 1);
    expect(clip("copy").event.defaultPrevented).toBe(false);
  });

  it("never gives out a private character", async () => {
    type("a\uEEFFb\uEE00c");
    expect(field.toSend()).toBe("abc");
    type("a :catangry:");
    await shown();
    type(`${input.value}\uEEFFb\uEE01`);
    expect(field.toSend()).not.toMatch(CAT);
    expect(field.toSend()).toBe("a :catangry:b:catlaugh:");
  });

  it("costs what its code does", async () => {
    type(":catangry: hi");
    await shown();
    expect(input.maxLength).toBe(LINE_STORED - 9);
    type(":catlaughtears:".repeat(60));
    expect(field.text.length).toBeLessThanOrEqual(LINE_STORED);
    expect(field.text).toBe(cutLine(":catlaughtears:".repeat(60)));
    type("");
    expect(input.maxLength).toBe(LINE_STORED);
  });

  it("does not touch the box while an input method is at work", async () => {
    type(":catangry:");
    await shown();
    input.dispatchEvent(new Event("compositionstart"));
    type(`${input.value}:cathappy:`);
    expect(input.value.slice(1)).toBe(":cathappy:");
    input.dispatchEvent(new Event("compositionend"));
    expect(input.value).toHaveLength(2);
  });

  it("goes back to its code when its picture does not come", async () => {
    type("oh :catmelt:");
    await shown();
    asked.find((picture) => picture.src.includes("catmelt"))!.fail();
    expect(input.value).toBe("oh :catmelt:");
    expect(input.selectionStart).toBe(12);
    expect(layer()).toBeNull();
  });

  it("put back as text (a line turned away) shows its picture, and no picture is left once sent", async () => {
    field.text = "again :catangry:";
    await shown();
    expect(drawn()).toEqual(["catangry"]);
    field.text = "";
    expect(layer()).toBeNull();
  });
});

describe("a cat in a message", () => {
  const write = (initial: string, send = vi.fn(async (): Promise<string | null> => null)) => {
    const writer = new MessageWriter({ label: "Send", name: "Message", placeholder: "Write", initial, send });
    document.body.append(writer.element);
    return { writer, send, box: writer.element.querySelector("textarea")! };
  };

  it("sends the code, stays when refused and goes when sent", async () => {
    const send = vi.fn(async (): Promise<string | null> => "No.");
    const { writer, box } = write("hi :catangry:", send);
    const angry = await cat(":catangry:");
    await vi.waitFor(() => expect(box.value).toBe(`hi ${angry}`));
    writer.element.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(send).toHaveBeenCalledWith("hi :catangry:");
    await vi.waitFor(() => expect(box.readOnly).toBe(false));
    expect(box.value).toHaveLength(4);
    send.mockResolvedValue(null);
    writer.element.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(box.value).toBe(""));
    writer.destroy();
  });

  it("counts a cat as its code", async () => {
    const { writer, box } = write(`${"x".repeat(MESSAGE_LIMIT - 10)}:catangry:`);
    await vi.waitFor(() => expect(box.value).toMatch(CAT_CHARS));
    expect(writer.element.querySelector(".messages__counter")!.textContent).toBe(`${MESSAGE_LIMIT} / ${MESSAGE_LIMIT}`);
    expect(box.maxLength).toBe(box.value.length);
    expect(writer.text).toHaveLength(MESSAGE_LIMIT);
    writer.destroy();
  });
});
