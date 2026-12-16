// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi } from "@/api/chat";
import { ChatSession, type ChatSocket } from "@/game/chat/chatSession";
import { CHAT_PAGE, ChatBox } from "./ChatBox";
import { WorldChatBox } from "./WorldChatBox";

/**
 * The open chat's second tab (owner, 16 Dec 2026, the new HUD): Chat and My
 * yards under the sign, Chat shown on opening, the second page filled by the
 * yard switcher.
 */

const socket = (): ChatSocket => ({ send() {}, close() {}, onopen: null, onmessage: null, onclose: null });

let box: ChatBox;
const pages = () => [...box.element.querySelectorAll<HTMLButtonElement>(".chat-box__page-tab")];

const mount = (page = true) => {
  const session = new ChatSession(socket);
  box = new ChatBox({
    session,
    api: {} as ChatApi,
    container: document.body,
    onViewYard: vi.fn(),
    ticker: true,
    ...(page && { page: { id: "yards", label: "My yards" } }),
  });
};

beforeEach(() => document.body.replaceChildren());
afterEach(() => box.destroy());

describe("ChatBox's second tab", () => {
  it("is not there without the option", () => {
    mount(false);
    expect(pages()).toEqual([]);
    expect(box.pageElement).toBeNull();
  });

  it("opens on Chat, the second page hidden", () => {
    mount();
    expect(pages().map((tab) => tab.textContent)).toEqual(["Chat", "My yards"]);
    box.setOpen(true);
    expect(box.page).toBe(CHAT_PAGE);
    expect(box.pageElement!.hidden).toBe(true);
    expect(pages()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("switches tabs, tells its listeners, and opens on Chat again after folding", () => {
    mount();
    const heard: (string | null)[] = [];
    box.onPage((page) => heard.push(page));
    box.setOpen(true);
    pages()[1]!.click();
    expect(box.page).toBe("yards");
    expect(box.element.dataset["page"]).toBe("yards");
    expect(box.pageElement!.hidden).toBe(false);
    box.setOpen(false);
    expect(box.page).toBeNull();
    box.setOpen(true);
    expect(box.page).toBe(CHAT_PAGE);
    expect(heard).toEqual([CHAT_PAGE, "yards", null, CHAT_PAGE]);
  });

  it("opens straight on the second tab when asked (the switcher's list)", () => {
    mount();
    box.setOpen(true, "yards");
    expect(box.page).toBe("yards");
    expect(box.pageElement!.hidden).toBe(false);
  });

  it("hides the tabs (and goes back to Chat) where the second page is not offered", () => {
    mount();
    box.setOpen(true, "yards");
    box.setPageAvailable(false);
    expect(box.element.querySelector<HTMLElement>(".chat-box__pages")!.hidden).toBe(true);
    expect(box.page).toBe(CHAT_PAGE);
  });

  it("says it is gone when the box goes (World chat turned off)", () => {
    mount();
    const heard: (string | null)[] = [];
    box.onPage((page) => heard.push(page));
    box.setOpen(true, "yards");
    box.destroy();
    expect(heard.at(-1)).toBeNull();
    mount();
  });
});

describe("WorldChatBox's second tab", () => {
  it("passes the page, its opening and its listeners through", () => {
    const session = new ChatSession(socket);
    const world = new WorldChatBox({
      session,
      api: {} as ChatApi,
      container: document.body,
      onViewYard: vi.fn(),
      ticker: true,
      page: { id: "yards", label: "My yards" },
    });
    const heard: (string | null)[] = [];
    world.onPage((page) => heard.push(page));
    world.setOpen(true, "yards");
    expect(world.pageElement).not.toBeNull();
    expect(world.current?.page).toBe("yards");
    world.setPageAvailable(false);
    expect(world.current?.page).toBe(CHAT_PAGE);
    world.destroy();
    expect(heard).toEqual(["yards", CHAT_PAGE, null]);
    mount();
  });
});
