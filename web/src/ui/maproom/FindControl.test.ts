// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { FindControl } from "./FindControl";
import { NavPanel } from "./NavPanel";

/**
 * Find (#176): the Navigate panel behind one button, closed until wanted.
 */

const make = () => {
  const options = {
    onHome: vi.fn(),
    onJump: vi.fn(),
    onGoTo: vi.fn(),
    onRefresh: vi.fn(),
    onBookmarkJump: vi.fn(),
    onBookmarkAdd: vi.fn(),
    onBookmarkRemove: vi.fn(),
  };
  const nav = new NavPanel(options);
  const onOpenChange = vi.fn();
  const find = new FindControl(nav, onOpenChange);
  const host = document.createElement("div");
  find.mount(host);
  const toggle = host.querySelector<HTMLButtonElement>(".mr2-find__button")!;
  const sheet = host.querySelector<HTMLElement>(".mr2-find__sheet")!;
  return { find, host, toggle, sheet, onOpenChange, options };
};

describe("FindControl", () => {
  it("starts closed and opens and closes on its button", () => {
    const { toggle, sheet, onOpenChange, find } = make();
    expect(sheet.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    expect(sheet.hidden).toBe(false);
    expect(find.isOpen).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    toggle.click();
    expect(sheet.hidden).toBe(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("holds the Navigate panel as Find a place, with a close button and Escape", () => {
    const { toggle, sheet } = make();
    toggle.click();
    expect(sheet.querySelector(".panel__title")?.textContent).toBe("Find a place");
    const labels = [...sheet.querySelectorAll("button")].map((node) => node.textContent);
    expect(labels).toEqual(expect.arrayContaining(["Home", "Refresh"]));
    // No World button (#332): fog of war hides most of it.
    expect(labels).not.toContain("World");
    sheet.querySelector<HTMLButtonElement>("[aria-label='Close']")!.click();
    expect(sheet.hidden).toBe(true);

    toggle.click();
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(sheet.hidden).toBe(true);
  });
});

describe("go to X and Y (owner, 31 Dec 2026)", () => {
  it("stands first in the panel, over the world map, and hands the cell on", () => {
    const { sheet, options, toggle } = make();
    toggle.click();
    const form = sheet.querySelector<HTMLFormElement>(".panel__body > :first-child")!;
    expect(form.className).toBe("map-goto");
    const [x, y] = form.querySelectorAll("input");
    x!.value = "240";
    y!.value = "209";
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    expect(options.onGoTo).toHaveBeenCalledExactlyOnceWith(240, 209);
  });
});

/**
 * Report 136: the folded chat stands over the Find button, and the open panel ran down behind it.
 * The panel is lifted by what the chat takes over the button (maproom.css reads `--find-chat-lift`).
 */
describe("the open Find panel and the map's chat", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The map's layer with the chat's bar from `chatTop` (null: not shown) over a Find button at 563. */
  const onMap = (chatTop: number | null) => {
    const watched: { element: Element; changed: () => void }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly changed: () => void) {}
        observe(element: Element): void {
          if (element.matches(".chat-box")) watched.push({ element, changed: this.changed });
        }
        disconnect(): void {
          for (let at = watched.length - 1; at >= 0; at -= 1) if (watched[at]!.changed === this.changed) watched.splice(at, 1);
        }
      },
    );
    const made = make();
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const chat = document.createElement("section");
    chat.className = "chat-box chat-box--ticker chat-box--map";
    layer.append(made.host, chat);
    const at = (top: number, height: number) => () => ({ top, height, bottom: top + height }) as DOMRect;
    made.toggle.getBoundingClientRect = at(563, 52);
    const place = (top: number | null): void => {
      chat.getBoundingClientRect = top === null ? at(0, 0) : at(top, 551 - top);
      for (const one of watched) one.changed();
    };
    place(chatTop);
    const lift = (): string => made.sheet.style.getPropertyValue("--find-chat-lift");
    return { ...made, chat, place, lift, watched };
  };

  it("ends above the chat's bar", () => {
    const { toggle, lift } = onMap(487);
    toggle.click();
    expect(lift()).toBe("76px");
  });

  it("follows the bar as it grows with a longer line, goes, or opens into the chat window", () => {
    const { toggle, lift, place, chat } = onMap(487);
    toggle.click();
    place(460);
    expect(lift()).toBe("103px");
    place(null);
    expect(lift()).toBe("0px");
    chat.classList.add("chat-box--open");
    place(100);
    expect(lift()).toBe("0px");
  });

  it("stands on its button without a chat, or with the button above it (a phone)", () => {
    const { toggle, lift } = onMap(null);
    toggle.click();
    expect(lift()).toBe("0px");
    const phone = onMap(700);
    phone.toggle.click();
    expect(phone.lift()).toBe("0px");
  });

  it("stops watching once closed", () => {
    const { toggle, watched, find } = onMap(487);
    toggle.click();
    expect(watched).toHaveLength(1);
    toggle.click();
    expect(watched).toHaveLength(0);
    toggle.click();
    find.destroy();
    expect(watched).toHaveLength(0);
  });
});
