// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi, ChatLineWire } from "@/api/chat";
import { ChatSession, type ChatSocket } from "@/game/chat/chatSession";
import { ChatBox, TICKER_GLOBAL_LABEL } from "./ChatBox";
import { CHAT_TICKER_TEXT, atNodes, levelOf, mentions, nameOnly } from "./chatTicker";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));

/**
 * The Ticker Dock (owner, beta 12): the folded two-line ticker with its new
 * lines count and "@", the open dock's level stamps and @names, and full
 * screen. Built with `ticker: true`, whatever CHAT_TICKER says, so going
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
const full = () => box.element.querySelector<HTMLButtonElement>(".chat-box__full")!;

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
  it("shows the room's two newest lines, names without their level", () => {
    mount([wire(5, "one", 1, "[20] Ann"), wire(6, "two", 2, "[21] Bea"), wire(7, "three", 3, "[22] Cal")]);
    expect(box.element.classList.contains("chat-box--ticker")).toBe(true);
    expect(tab().getAttribute("aria-expanded")).toBe("false");
    expect(tab().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.open);
    expect(ticks()).toEqual(["Beatwo", "Calthree"]);
    say(wire(8, "four", 4, "[23] Dee"));
    expect(ticks()).toEqual(["Calthree", "Deefour"]);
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
    expect(tick.textContent).toBe("GMGorgonServer restart soon");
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

  it("goes full screen and back; full screen opens a folded chat, folding leaves it", () => {
    mount([wire(5, "hello", 1)]);
    expect(full().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.full);
    expect(full().getAttribute("aria-pressed")).toBe("false");
    full().click();
    expect(box.isOpen).toBe(true);
    expect(box.isFull).toBe(true);
    expect(box.element.classList.contains("chat-box--full")).toBe(true);
    expect(full().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.leaveFull);
    expect(full().getAttribute("aria-pressed")).toBe("true");
    full().click();
    expect(box.isFull).toBe(false);
    expect(box.isOpen).toBe(true);
    box.setFull(true);
    tab().click();
    expect(box.isOpen).toBe(false);
    expect(box.isFull).toBe(false);
    expect(box.element.classList.contains("chat-box--full")).toBe(false);
  });

  it("the tab folds the open dock, named for what it does", () => {
    mount([wire(5, "hello", 1)]);
    tab().click();
    expect(tab().getAttribute("aria-expanded")).toBe("true");
    expect(tab().getAttribute("aria-label")).toBe(CHAT_TICKER_TEXT.fold);
    tab().click();
    expect(box.isOpen).toBe(false);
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
    expect(box.element.querySelector(".chat-box__full, .chat-box__ticker, .chat-box__badge")).toBeNull();
    box.setFull(true);
    expect(box.isFull).toBe(false);
  });
});
