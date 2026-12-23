// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi } from "@/api/chat";
import { ChatSession } from "@/game/chat/chatSession";
import { setWorldChatOn } from "@/game/chat/worldChatSetting";
import { WorldChatBox } from "./WorldChatBox";

const tab = () => ({ element: Object.assign(document.createElement("div"), { className: "messages" }), setShown: vi.fn(), focus: vi.fn() });
let messages: ReturnType<typeof tab>;
let box: WorldChatBox;

beforeEach(() => {
  setWorldChatOn(true);
  messages = tab();
  box = new WorldChatBox({
    session: new ChatSession(() => ({ send() {}, close() {}, onopen: null, onmessage: null, onclose: null })),
    api: {} as ChatApi,
    container: document.body,
    onViewYard: async () => {},
    messages,
  });
});

afterEach(() => {
  box.destroy();
  setWorldChatOn(true);
  document.body.replaceChildren();
});

const $ = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;

describe("the chat's Messages tab", () => {
  it("shows the unread number on the folded chat and on the tab; the number opens the tab", () => {
    box.setUnreadMessages(3);
    expect($(".chat-box__mail").textContent).toBe("3");
    expect($(".chat-box__room-count").textContent).toBe("3");
    $(".chat-box__mail").click();
    expect(box.showsMessages).toBe(true);
    expect(messages.setShown).toHaveBeenLastCalledWith(true);
    box.setUnreadMessages(0);
    expect($(".chat-box__mail").hidden).toBe(true);
    box.setOpen(false);
    expect(messages.setShown).toHaveBeenLastCalledWith(false);
  });

  it("stays, alone, when world chat is switched off", () => {
    box.setUnreadMessages(2);
    setWorldChatOn(false);
    expect($(".chat-box__mail").textContent).toBe("2");
    box.showMessages();
    expect([...document.querySelectorAll("[data-room]")].map((one) => one.getAttribute("data-room"))).toEqual(["messages"]);
    expect($(".chat-box").contains(messages.element)).toBe(true);
    setWorldChatOn(true);
    expect(box.showsMessages).toBe(true);
    expect($(".chat-box").contains(messages.element)).toBe(true);
  });
});
