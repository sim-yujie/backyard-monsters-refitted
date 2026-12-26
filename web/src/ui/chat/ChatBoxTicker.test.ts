// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi, ChatLineWire } from "@/api/chat";
import { ChatSession, type ChatSocket } from "@/game/chat/chatSession";
import { ChatBox, SHEET_FLICK, TICKER_GLOBAL_LABEL, sheetAfterDrag } from "./ChatBox";
import { CHAT_TICKER_TEXT, atNodes, levelOf, mentions, nameOnly } from "./chatTicker";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));

/**
 * The Ticker Dock (owner, beta 12): the folded two-line ticker with its new
 * lines count and "@", the open window's sign, close disc and level stamps
 * and @names, and a phone's bottom sheet. Built with `ticker: true`, whatever CHAT_TICKER says, so going
 * back to the old box (ChatBox.test.ts) keeps this honest too.
 */

const CHANNEL = "chat:mr2-global";
const PH = "chat:country:PH";

const fakeSocket = () => {
  const socket: ChatSocket & { hear(message: object): void } = {
    send() {},
    close() {},
    onopen: null,
    onmessage: null,
    onclose: null,
    hear(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    },
  };
  return socket;
};

const wire = (userId: number, body: string, ts: number, displayName = `[12] p${userId}`): ChatLineWire => ({
  userId,
  displayName,
  body,
  ts,
});

let socket: ReturnType<typeof fakeSocket>;
let session: ChatSession;
let box: ChatBox;

const mount = (history: ChatLineWire[], country = false) => {
  session = new ChatSession(() => (socket = fakeSocket()));
  session.configure({
    url: "ws://x",
    userId: 2503,
    token: "t",
    channel: CHANNEL,
    countryChannel: country ? PH : null,
    country: country ? "PH" : null,
  });
  socket.onopen?.();
  socket.hear({ type: "auth_ok", userId: 2503, displayName: "[38] yardtester" });
  socket.hear({ type: "joined", channel: CHANNEL, history });
  if (country) socket.hear({ type: "joined", channel: PH, history: [] });
  box = new ChatBox({
    session,
    api: { report: vi.fn() } as unknown as ChatApi,
    container: document.body,
    onViewYard: vi.fn(),
    ticker: true,
  });
};

const say = (line: ChatLineWire, channel = CHANNEL) => socket.hear({ type: "message", channel, ...line });
const tab = () => box.element.querySelector<HTMLButtonElement>(".chat-box__tab")!;
const ticks = () => [...box.element.querySelectorAll(".chat-box__tick")].map((tick) => tick.textContent);
const badge = () => box.element.querySelector<HTMLElement>(".chat-box__badge")!;
const ping = () => box.element.querySelector<HTMLElement>(".chat-box__ping")!;

beforeEach(() => {
  document.body.replaceChildren();
});

describe("chatTicker helpers", () => {
  it("splits the server's [level] name", () => {
    expect(nameOnly("[45] Bob")).toBe("Bob");
    expect(levelOf("[45] Bob")).toBe("45");
    expect(nameOnly("Bob")).toBe("Bob");
    expect(levelOf("Bob")).toBeNull();
  });

  it("finds an @name, whole and in any case, never inside a longer name or an email", () => {
    expect(mentions("hey @yardtester!", "yardtester")).toBe(true);
    expect(mentions("@YardTester gg", "yardtester")).toBe(true);
    expect(mentions("@yardtester2 gg", "yardtester")).toBe(false);
    expect(mentions("mail me@yardtester", "yardtester")).toBe(false);
    expect(mentions("yardtester gg", "yardtester")).toBe(false);
    expect(mentions("@yardtester", null)).toBe(false);
  });

  it("puts each @name in its own span, the player's own marked, the words unchanged", () => {
    const holder = document.createElement("span");
    holder.append(...atNodes("hi @Bob and @yardtester!", "yardtester"));
    expect(holder.textContent).toBe("hi @Bob and @yardtester!");
    const ats = [...holder.querySelectorAll(".chat-line__at")];
    expect(ats.map((at) => at.textContent)).toEqual(["@Bob", "@yardtester"]);
    expect(ats.map((at) => at.classList.contains("chat-line__at--me"))).toEqual([false, true]);
  });
});

describe("the folded ticker", () => {
  it("shows the room's two newest messages, the level in a chip before the name", () => {
    mount([wire(5, "one", 1, "[20] Ann"), wire(6, "two", 2, "[21] Bea"), wire(7, "three", 3, "[22] Cal")]);
    expect(box.element.classList.contains("chat-box--ticker")).toBe(true);
    expect(tab().getAttribute("aria-expanded")).toBe("false");
    expect(tab().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.open);
    expect(ticks()).toEqual(["21Beatwo", "22Calthree"]);
    say(wire(8, "four", 4, "[23] Dee"));
    expect(ticks()).toEqual(["22Calthree", "23Deefour"]);
    expect(box.element.querySelector(".chat-box__tick .chat-box__tick-lv")?.getAttribute("title")).toBe("Level 22");
    // A name the server sent without a level has no chip.
    say(wire(9, "five", 5, "Eve"));
    expect(ticks()).toEqual(["23Deefour", "Evefive"]);
  });

  it("counts lines that come in while folded, not the history nor the player's own", () => {
    mount([wire(5, "old", 1), wire(6, "older @yardtester", 2)]);
    expect(badge().hidden).toBe(true);
    expect(ping().hidden).toBe(true);
    say(wire(7, "new", 3));
    say(wire(2503, "mine", 4, "[38] yardtester"));
    say(wire(8, "newer", 5));
    expect(badge().hidden).toBe(false);
    expect(badge().textContent).toBe("2");
    expect(badge().title).toBe(CHAT_TICKER_TEXT.newLines(2));
    expect(ping().hidden).toBe(true);
  });

  it("an @ for the player lights the ping until the chat is opened", () => {
    mount([wire(5, "old", 1)]);
    say(wire(7, "gg @YardTester, nice yard", 3, "[40] Cinder"));
    expect(ping().hidden).toBe(false);
    expect(box.element.dataset["mention"]).toBe("true");
    expect(box.element.querySelector(".chat-box__tick--mention")).not.toBeNull();
    box.setOpen(true);
    box.setOpen(false);
    expect(ping().hidden).toBe(true);
    expect(badge().hidden).toBe(true);
    expect(box.element.dataset["mention"]).toBe("false");
  });

  it("marks the game team's line in the ticker with GM", () => {
    mount([]);
    say({ ...wire(9, "Server restart soon", 3, "[80] Gorgon"), gm: true });
    const tick = box.element.querySelector(".chat-box__tick--gm")!;
    expect(tick.querySelector(".chat-box__tick-gm")?.textContent).toBe("GM");
    expect(tick.textContent).toBe("GM80GorgonServer restart soon");
  });
});

describe("the open dock", () => {
  it("keeps the [level] name for a screen reader and stamps the level on the picture", () => {
    mount([wire(5, "hello", 1, "[34] Fizz")]);
    box.setOpen(true);
    const line = box.element.querySelector<HTMLElement>(".chat-line")!;
    expect(line.dataset["level"]).toBe("34");
    expect(line.querySelector(".chat-line__name")!.textContent).toBe("[34] Fizz");
    expect(line.textContent).toBe("[34] Fizzhello");
  });

  it("picks out a line that names the player, and its @name", () => {
    mount([wire(5, "hey @yardtester look", 1), wire(6, "hi @Other", 2), wire(2503, "@yardtester me", 3, "[38] yardtester")]);
    box.setOpen(true);
    const lines = [...box.element.querySelectorAll(".chat-line")];
    expect(lines.map((line) => line.classList.contains("chat-line--mention"))).toEqual([true, false, false]);
    expect(lines[0]!.querySelector(".chat-line__at--me")?.textContent).toBe("@yardtester");
    expect(lines[1]!.querySelector(".chat-line__at")?.textContent).toBe("@Other");
    expect(lines[1]!.querySelector(".chat-line__at--me")).toBeNull();
  });

  it("shows Global's tab even when it is the only room", () => {
    mount([wire(5, "hello", 1)]);
    box.setOpen(true);
    const rooms = box.element.querySelector<HTMLElement>(".chat-box__rooms")!;
    expect(rooms.hidden).toBe(false);
    expect([...rooms.querySelectorAll(".chat-box__room")].map((room) => room.textContent)).toEqual([TICKER_GLOBAL_LABEL]);
  });

  it("marks another room's new line on its tab, as the old box did", () => {
    mount([wire(5, "hello", 1)], true);
    box.setOpen(true);
    say(wire(6, "kumusta", 2), PH);
    const tabs = [...box.element.querySelectorAll(".chat-box__room")];
    expect(tabs.map((room) => room.classList.contains("chat-box__room--unread"))).toEqual([false, true]);
  });

  it("open, is a game window: the Chat sign and the close disc, which folds it; no full screen", () => {
    mount([wire(5, "hello", 1)]);
    tab().click();
    const head = box.element.querySelector<HTMLElement>(".chat-box__head")!;
    expect(head.classList.contains("panel__titlebar")).toBe(true);
    expect(head.querySelector(".panel__title")?.textContent).toBe(CHAT_TICKER_TEXT.title);
    const close = head.querySelector<HTMLButtonElement>(".chat-box__close")!;
    expect(close.getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.close);
    expect(close.getAttribute("aria-label")?.startsWith("Close")).toBe(true);
    expect(box.element.querySelector(".chat-box__full, .chat-box__chevron")).toBeNull();
    close.click();
    expect(box.isOpen).toBe(false);
  });

  it("the folded ticker shows the painted bubble, kept beside a count", () => {
    mount([wire(5, "hello", 1)]);
    expect(box.element.querySelector(".chat-box__mark img.chat-box__bubble")).not.toBeNull();
  });

  it("a phone's sheet opens half way, goes full while typing, and folds back to half", () => {
    const query = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      mount([wire(5, "hello", 1)]);
      tab().click();
      expect(box.element.dataset["sheet"]).toBe("half");
      box.element.querySelector<HTMLTextAreaElement>(".chat-box__input")!.dispatchEvent(new FocusEvent("focus"));
      expect(box.sheetHeight).toBe("full");
      box.setOpen(false);
      expect(box.element.dataset["sheet"]).toBe("half");
    } finally {
      window.matchMedia = query;
    }
  });

  it("a drag of the sheet's head moves a step per flick, two for a long one, folding at the bottom", () => {
    expect(sheetAfterDrag("half", 20)).toBe("half");
    expect(sheetAfterDrag("half", SHEET_FLICK + 1)).toBe("full");
    expect(sheetAfterDrag("half", -(SHEET_FLICK + 1))).toBeNull();
    expect(sheetAfterDrag("full", -(SHEET_FLICK + 1))).toBe("half");
    expect(sheetAfterDrag("full", -(SHEET_FLICK * 4 + 1))).toBeNull();
    expect(sheetAfterDrag("full", 500)).toBe("full");
  });

  it("the ticker opens the chat and then steps out of the Tab order, named for what it does", () => {
    mount([wire(5, "hello", 1)]);
    expect(tab().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.open);
    tab().click();
    expect(tab().getAttribute("aria-expanded")).toBe("true");
    expect(tab().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.fold);
    expect(tab().tabIndex).toBe(-1);
  });
});

describe("the old box (CHAT_TICKER off)", () => {
  it("has none of the Ticker Dock's parts", () => {
    session = new ChatSession(() => (socket = fakeSocket()));
    session.configure({ url: "ws://x", userId: 2503, token: "t", channel: CHANNEL });
    socket.onopen?.();
    box = new ChatBox({
      session,
      api: { report: vi.fn() } as unknown as ChatApi,
      container: document.body,
      onViewYard: vi.fn(),
      ticker: false,
    });
    expect(box.element.classList.contains("chat-box--ticker")).toBe(false);
    expect(box.element.querySelector(".chat-box__head, .chat-box__ticker, .chat-box__badge")).toBeNull();
  });
});

describe("a line coming in (bug report 113: chat lag on a phone)", () => {
  /** Counts reads of the lines' layout, each of which makes the browser lay out the whole page. */
  const watchLayout = () => {
    const lines = box.element.querySelector<HTMLElement>(".chat-box__lines")!;
    let reads = 0;
    let top = 0;
    Object.defineProperty(lines, "scrollHeight", { configurable: true, get: () => ((reads += 1), 500) });
    Object.defineProperty(lines, "clientHeight", { configurable: true, get: () => ((reads += 1), 100) });
    Object.defineProperty(lines, "scrollTop", {
      configurable: true,
      get: () => ((reads += 1), top),
      set: (value: number) => (top = value),
    });
    return { reads: () => reads, top: () => top };
  };
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

  it("folded, reads no layout at all", async () => {
    mount([wire(5, "old", 1)]);
    const layout = watchLayout();
    say(wire(6, "new", 2));
    say(wire(7, "newer", 3));
    await nextFrame();
    expect(layout.reads()).toBe(0);
    expect(ticks()).toEqual(["12p6new", "12p7newer"]);
  });

  it("open and at the newest line, scrolls to it once in the next frame, not while the message is handled", async () => {
    mount([wire(5, "old", 1)]);
    tab().click();
    const layout = watchLayout();
    say(wire(6, "new", 2));
    say(wire(7, "newer", 3));
    expect(layout.reads()).toBe(0);
    await nextFrame();
    expect(layout.reads()).toBe(1);
    expect(layout.top()).toBe(500);
  });

  it("open and scrolled up to read, stays where the player is", async () => {
    mount([wire(5, "old", 1)]);
    tab().click();
    const layout = watchLayout();
    const lines = box.element.querySelector<HTMLElement>(".chat-box__lines")!;
    lines.scrollTop = 50;
    lines.dispatchEvent(new Event("scroll"));
    const before = layout.reads();
    say(wire(6, "new", 2));
    await nextFrame();
    expect(layout.reads()).toBe(before);
    expect(layout.top()).toBe(50);
  });
});

describe("scrolling up through the open lines (owner, 19 Dec 2026: jittery on a phone)", () => {
  const lines = () => box.element.querySelector<HTMLElement>(".chat-box__lines")!;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  const fakeLayout = () => {
    let top = 0;
    Object.defineProperty(lines(), "scrollHeight", { configurable: true, get: () => 500 });
    Object.defineProperty(lines(), "clientHeight", { configurable: true, get: () => 100 });
    Object.defineProperty(lines(), "scrollTop", { configurable: true, get: () => top, set: (value: number) => (top = value) });
    return { top: () => top };
  };
  /** A finger on the lines: down at `y`, or lifted at `y`. */
  const finger = (type: "touchstart" | "touchend", y: number) => {
    const event = new Event(type);
    const point = [{ clientY: y }];
    Object.defineProperty(event, "touches", { value: type === "touchstart" ? point : [] });
    Object.defineProperty(event, "changedTouches", { value: point });
    lines().dispatchEvent(event);
  };

  it("opening draws every line in full for one frame, so each keeps its real height out of sight", async () => {
    mount([wire(5, "one", 1), wire(6, "two", 2)]);
    tab().click();
    expect(lines().classList.contains("chat-box__lines--measure")).toBe(true);
    await nextFrame();
    expect(lines().classList.contains("chat-box__lines--measure")).toBe(true);
    await nextFrame();
    await nextFrame();
    expect(lines().classList.contains("chat-box__lines--measure")).toBe(false);
  });

  it("a line coming in waits while a finger holds the lines, and follows when it lifts", async () => {
    mount([wire(5, "old", 1)]);
    tab().click();
    const layout = fakeLayout();
    finger("touchstart", 300);
    say(wire(6, "new", 2));
    await nextFrame();
    expect(layout.top()).toBe(0);
    finger("touchend", 305);
    await nextFrame();
    expect(layout.top()).toBe(500);
  });

  it("a finger that pulled the lines down to read leaves them there", async () => {
    mount([wire(5, "old", 1)]);
    tab().click();
    const layout = fakeLayout();
    finger("touchstart", 300);
    say(wire(6, "new", 2));
    finger("touchend", 360);
    await nextFrame();
    expect(layout.top()).toBe(0);
  });

  it("a finger coming down before the frame's scroll stops it too", async () => {
    mount([wire(5, "old", 1)]);
    tab().click();
    const layout = fakeLayout();
    say(wire(6, "new", 2));
    finger("touchstart", 300);
    await nextFrame();
    expect(layout.top()).toBe(0);
  });
});
