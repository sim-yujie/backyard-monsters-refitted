// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatApi, ChatLineWire } from "@/api/chat";
import { ALLIANCE_ROOM, ChatSession, type ChatSocket } from "@/game/chat/chatSession";
import { ChatBox } from "./ChatBox";

/** The chat box's pinned message (beta 14): one line, tapped to read it whole; Pin and Unpin for who may. */

const GLOBAL = "chat:mr2-global";
const KEY = "chat:alliance:7";
const LONG = "War tonight at 8. Bring Zafreetis, hit the north camps first and wait for Gil's word :catangry:";

let sent: Record<string, unknown>[];
let socket: ChatSocket;
let box: ChatBox;
const hear = (message: object) => socket.onmessage?.({ data: JSON.stringify(message) });
const line = (id: string, userId: number, body: string, messageType = "message"): ChatLineWire => ({ ...(messageType === "message" && { id }), userId, displayName: `p${userId}`, body, ts: Number(id), messageType });
const pin = { id: "11", userId: 8, displayName: "Ana", body: LONG, ts: 11, by: "Gil" };

const mount = (mayPin: boolean, pinned: object = { rev: 1, pin }) => {
  sent = [];
  const session = new ChatSession(() => (socket = { send: (data) => sent.push(JSON.parse(data)), close: () => {}, onopen: null, onmessage: null, onclose: null }));
  session.configure({ url: "ws://x", userId: 2503, token: "t", channel: GLOBAL, alliance: { id: 7, name: "Goo Gang", image: 12 } });
  socket.onopen?.();
  hear({ type: "auth_ok", userId: 2503, displayName: "[30] me" });
  hear({ type: "joined", channel: GLOBAL, history: [line("5", 5, "hello")] });
  hear({ type: "joined", channel: KEY, history: [line("11", 8, LONG), line("12", 2503, "mine"), line("13", 9, "p9 joined.", "joined")], pinned, mayPin });
  box = new ChatBox({ session, api: {} as ChatApi, container: document.body, onViewYard: vi.fn() });
  box.setOpen(true);
  session.showRoom(ALLIANCE_ROOM);
  return session;
};
const $ = <T extends HTMLElement>(selector: string) => box.element.querySelector<T>(selector);
const strip = () => [...box.element.querySelectorAll<HTMLElement>(".chat-box__player .chat-box__action--icon")].map((button) => button.getAttribute("aria-label"));

afterEach(() => box.destroy());

describe("the pinned message", () => {
  it("is one line that opens to the whole message, when it was said and who pinned it", () => {
    mount(false);
    expect($(".chat-box__pin")!.hidden).toBe(false);
    expect($(".chat-box__pin-whole")).toBeNull();
    expect($(".chat-box__pin-name")!.textContent).toBe("Ana");
    $(".chat-box__pin-line")!.click();
    expect($(".chat-box__pin-whole")!.textContent).toContain("wait for Gil's word");
    expect($(".chat-box__pin-said")!.textContent).toMatch(/Pinned by Gil$/);
    expect($(".chat-box__pin-line")!.getAttribute("aria-expanded")).toBe("true");
    $(".chat-box__pin-line")!.click();
    expect($(".chat-box__pin-whole")).toBeNull();
  });

  it("opens a phone's half sheet to its full height, so the chat keeps its room", () => {
    const wide = window.innerWidth;
    window.innerWidth = 390;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: /max-width|coarse/.test(query), addEventListener() {}, removeEventListener() {} }));
    mount(false);
    expect(box.sheetHeight).toBe("half");
    $(".chat-box__pin-line")!.click();
    expect(box.sheetHeight).toBe("full");
    vi.unstubAllGlobals();
    window.innerWidth = wide;
  });

  it("is not over Global, and folds with the chat", () => {
    const session = mount(false);
    session.showRoom(GLOBAL);
    expect($(".chat-box__pin")!.hidden).toBe(true);
    session.showRoom(ALLIANCE_ROOM);
    box.setOpen(false);
    expect($(".chat-box__pin")!.hidden).toBe(true);
  });

  it("a Member sees it but gets no Pin and no Unpin, and no strip on their own lines", () => {
    mount(false);
    $(".chat-box__pin-line")!.click();
    expect($(".chat-box__unpin")).toBeNull();
    $("button.chat-line__name")!.click();
    expect(strip()).not.toContain("Pin");
    expect(strip()).not.toContain("Unpin");
    expect($(".chat-line--own button.chat-line__name")).toBeNull();
  });

  it("the Leader and Officers pin any member's message and their own, and unpin from the pin", () => {
    mount(true, { rev: 0, pin: null });
    $("button.chat-line__name")!.click();
    $('.chat-box__player [aria-label="Pin"]')!.click();
    expect(sent.at(-1)).toEqual({ type: "pin", channel: KEY, id: "11" });
    expect($(".chat-box__player")!.hidden).toBe(true);

    $(".chat-line--own button.chat-line__name")!.click();
    expect(strip()).toEqual(["Pin"]);
    $('.chat-box__player [aria-label="Pin"]')!.click();
    expect(sent.at(-1)).toEqual({ type: "pin", channel: KEY, id: "12" });

    hear({ type: "pinned", channel: KEY, rev: 1, pin });
    $("button.chat-line__name")!.click();
    expect(strip()).toContain("Unpin");
    $(".chat-box__pin-line")!.click();
    $(".chat-box__unpin")!.click();
    expect(sent.at(-1)).toEqual({ type: "unpin", channel: KEY, id: "11" });
  });

  it("picking a message marks it, folds an open pin to make room, and says Pin replaces the one up", () => {
    mount(true);
    $(".chat-box__pin-line")!.click();
    $(".chat-line--own button.chat-line__name")!.click();
    expect($(".chat-box__pin-whole")).toBeNull();
    expect($(".chat-line--picked .chat-line__body")!.textContent).toBe("mine");
    expect($('.chat-box__player [aria-label="Pin"]')!.title).toContain("in place of the one pinned now");
    $(".chat-box__player-close")!.click();
    expect($(".chat-line--picked")).toBeNull();
  });

  it("the chat's own lines have no strip to pin from", () => {
    mount(true);
    expect($(".chat-line--auto button")).toBeNull();
  });

  it("another message pinned while one is open shows on its one line", () => {
    mount(false);
    $(".chat-box__pin-line")!.click();
    hear({ type: "pinned", channel: KEY, rev: 2, pin: { ...pin, id: "12", body: "new" } });
    expect($(".chat-box__pin-whole")).toBeNull();
    expect($(".chat-box__pin-words")!.textContent).toBe("new");
    hear({ type: "pinned", channel: KEY, rev: 3, pin: null });
    expect($(".chat-box__pin")!.hidden).toBe(true);
  });
});
