// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi, ChatLineWire } from "@/api/chat";
import { ApiError } from "@/api/http";
import {
  ChatSession,
  MAX_ENTRIES,
  RATE_LIMITED_TEXT,
  type ChatSocket,
} from "@/game/chat/chatSession";
import { ChatBox, MUTE_ASK_ARM_MS } from "./ChatBox";
import { FriendRelations } from "@/game/friends/friendRelations";
import { FriendsStore } from "@/game/friends/friendsStore";
import { fixtureApi, fixtureFriend, fixtureList, fixtureRequest } from "@/game/friends/friendsFixture";
import { ADD_FRIEND_TEXT } from "@/ui/friends/AddFriendButton";
import { openProfile } from "@/ui/profile/ProfileDialog";
import { setModStatus } from "@/ui/moderation/modStatus";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));

const CHANNEL = "chat:mr2-global";

/** A socket that records what the client sent and lets the test speak for the server. */
const fakeSocket = () => {
  const socket: ChatSocket & { sent: Record<string, unknown>[]; hear(message: object): void } =
    {
      sent: [],
      send(data) {
        this.sent.push(JSON.parse(data) as Record<string, unknown>);
      },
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

const wire = (
  userId: number,
  body: string,
  ts: number,
  displayName = `[12] p${userId}`,
): ChatLineWire => ({
  userId,
  displayName,
  body,
  ts,
});

let socket: ReturnType<typeof fakeSocket>;
let session: ChatSession;
let api: { report: ReturnType<typeof vi.fn>; yardOf: ReturnType<typeof vi.fn> };
let onViewYard: ReturnType<typeof vi.fn>;
let box: ChatBox;
let friends: ReturnType<typeof makeFriends>;

const makeFriends = (answers: Parameters<typeof fixtureApi>[0] = {}) => {
  const { api, calls } = fixtureApi(answers);
  const store = new FriendsStore({ api });
  const relations = new FriendRelations({ api, store, now: () => 0 });
  return { api, calls, store, relations };
};

const mount = (history: ChatLineWire[]) => {
  session = new ChatSession(() => (socket = fakeSocket()));
  session.configure({ url: "ws://x", userId: 2505, token: "t", channel: CHANNEL });
  socket.onopen?.();
  socket.hear({ type: "auth_ok", userId: 2505, displayName: "[27] agenttester" });
  socket.hear({ type: "joined", channel: CHANNEL, history });
  box = new ChatBox({
    session,
    api: api as unknown as ChatApi,
    container: document.body,
    onViewYard,
    friends: { api: friends.api, relations: friends.relations },
  });
};

const lineTexts = () =>
  [...box.element.querySelectorAll(".chat-line")].map((line) => line.textContent);
const nameButton = (name: string) =>
  [...box.element.querySelectorAll<HTMLButtonElement>("button.chat-line__name")].find(
    (button) => button.textContent === name,
  )!;
const strip = () => box.element.querySelector<HTMLElement>(".chat-box__player")!;
/** A strip button by its word: the icon buttons' aria-label, or a text button's text. */
const stripButton = (label: string) =>
  [...strip().querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === label,
  )!;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** The Mute ask's own Mute counts only after a moment (a double tap's second tap does not). */
const passMuteArm = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + MUTE_ASK_ARM_MS);
};

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  document.body.replaceChildren();
  api = { report: vi.fn(async () => {}), yardOf: vi.fn() };
  onViewYard = vi.fn(async () => {});
  friends = makeFriends();
});

describe("ChatBox", () => {
  it("shows the room's lines with the server's [level] names, and marks the player's own", () => {
    mount([wire(77, "hello", 1), wire(2505, "hi back", 2, "[27] agenttester")]);
    expect(lineTexts()).toEqual(["[12] p77hello", "[27] agenttesterhi back"]);
    const own = box.element.querySelectorAll(".chat-line")[1]!;
    expect(own.classList.contains("chat-line--own")).toBe(true);
    // Your own name offers nothing to do.
    expect(own.querySelector("button")).toBeNull();
  });

  it("shows each speaker's picture: their visible photo, else their critter (owner, 13 Nov)", () => {
    mount([
      { ...wire(77, "photo", 1), picSquare: "/avatars/bee.webp", photo: 3 },
      { ...wire(78, "critter", 2), picSquare: "/avatars/bee.webp" },
      wire(2505, "mine", 3, "[27] agenttester"),
    ]);
    const pics = [...box.element.querySelectorAll<HTMLImageElement>(".chat-line > .chat-line__pic")];
    expect(pics).toHaveLength(3);
    const [photo, critter, own] = pics;

    // The photo's address carries its upload number; it fills the round frame.
    expect(photo!.getAttribute("src")).toContain("/profile/photos/77");
    expect(photo!.getAttribute("src")).toContain("v=3");
    expect(photo!.classList.contains("is-photo")).toBe(true);
    expect(critter!.getAttribute("src")).toBe("/avatars/bee-64.webp");
    expect(critter!.classList.contains("is-photo")).toBe(false);
    // No photo field, no critter picked: the player's default critter, never a blank.
    expect(own!.getAttribute("src")).toMatch(/^\/avatars\/.+\.webp$/);
    // The name says who it is: the picture adds no words to the line.
    expect(photo!.alt).toBe("");
    expect(lineTexts()[0]).toBe("[12] p77photo");
  });

  it("a photo that will not load (taken down since) shows the critter", () => {
    mount([{ ...wire(77, "photo", 1), picSquare: "/avatars/bee.webp", photo: 3 }]);
    const pic = box.element.querySelector<HTMLImageElement>(".chat-line__pic")!;
    pic.dispatchEvent(new Event("error"));
    expect(pic.getAttribute("src")).toBe("/avatars/bee-64.webp");
    expect(pic.classList.contains("is-photo")).toBe(false);
  });

  it("open, a speaker's picture picks them as their name does", () => {
    mount([{ ...wire(77, "hello", 1), picSquare: "/avatars/bee.webp" }]);
    box.setOpen(true);
    box.element.querySelector<HTMLElement>(".chat-line__pic")!.click();
    expect(strip().hidden).toBe(false);
    // The strip leads with the speaker's card (beta 12): their name on their banner.
    expect(strip().querySelector(".chat-box__player-card .pcard__name")?.textContent).toBe("p77");
  });

  it("marks the game team's lines with GM and a moderator's with Mod, GM winning", () => {
    mount([
      { ...wire(7, "Please keep chat friendly.", 1, "[40] Owner"), gm: true },
      { ...wire(30, "Thanks!", 2, "[25] helper"), mod: true },
      wire(77, "hi", 3),
      { ...wire(8, "both", 4, "[40] Owner2"), gm: true, mod: true },
    ]);
    const [gm, mod, plain, both] = [...box.element.querySelectorAll<HTMLElement>(".chat-line")];

    expect(gm!.classList.contains("chat-line--gm")).toBe(true);
    expect(gm!.querySelector(".chat-line__gm")?.textContent).toBe("GM");
    expect(gm!.querySelector(".chat-line__mod")).toBeNull();

    expect(mod!.classList.contains("chat-line--mod")).toBe(true);
    expect(mod!.classList.contains("chat-line--gm")).toBe(false);
    const badge = mod!.querySelector<HTMLElement>(".chat-line__mod")!;
    expect(badge.textContent).toBe("Mod");
    expect(badge.title).toBe("Moderator");
    // The speaker's picture comes first, then the badge, the name and the words.
    expect(mod!.firstElementChild?.classList.contains("chat-line__pic")).toBe(true);
    expect(mod!.children[1]).toBe(badge);
    expect(mod!.textContent).toBe("Mod[25] helperThanks!");

    expect(plain!.classList.contains("chat-line--mod")).toBe(false);
    expect(plain!.querySelector(".chat-line__mod, .chat-line__gm")).toBeNull();

    expect(both!.classList.contains("chat-line--gm")).toBe(true);
    expect(both!.classList.contains("chat-line--mod")).toBe(false);
    expect(both!.querySelector(".chat-line__mod")).toBeNull();
  });

  it("marks a moderator's new line as it comes in", () => {
    mount([]);
    socket.hear({ type: "message", channel: CHANNEL, ...wire(30, "hello all", 5, "[25] helper"), mod: true });
    const line = box.element.querySelector<HTMLElement>(".chat-line")!;
    expect(line.classList.contains("chat-line--mod")).toBe(true);
    expect(line.querySelector(".chat-line__mod")?.textContent).toBe("Mod");
  });

  it("adds a new line on its own, leaving the lines already drawn alone", () => {
    mount([wire(77, "hello", 1), wire(78, "hi", 2)]);
    const first = box.element.querySelector(".chat-line");
    socket.hear({ type: "message", channel: CHANNEL, ...wire(79, "new", 3) });
    expect(lineTexts()).toEqual(["[12] p77hello", "[12] p78hi", "[12] p79new"]);
    expect(box.element.querySelector(".chat-line")).toBe(first);
  });

  it("drops the oldest line as a full room's history takes a new one", () => {
    const full = Array.from({ length: MAX_ENTRIES }, (_, index) => wire(77, `line ${index}`, index));
    mount(full);
    const second = box.element.querySelectorAll(".chat-line")[1];
    socket.hear({ type: "message", channel: CHANNEL, ...wire(78, "newest", 999) });
    const lines = box.element.querySelectorAll(".chat-line");
    expect(lines).toHaveLength(MAX_ENTRIES);
    expect(lines[0]).toBe(second);
    expect(lineTexts().at(-1)).toBe("[12] p78newest");
  });

  it("keeps a muted player's new line out, and gives an open box's new names Tab", () => {
    mount([wire(77, "noise", 1)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    stripButton("Mute").click();
    passMuteArm();
    stripButton("Mute").click(); // the ask's own Mute (18 Dec 2026)
    socket.hear({ type: "message", channel: CHANNEL, ...wire(77, "more noise", 2) });
    socket.hear({ type: "message", channel: CHANNEL, ...wire(78, "fine", 3) });
    expect(lineTexts()).toEqual(["[12] p78fine"]);
    expect(nameButton("[12] p78").tabIndex).toBe(0);
    box.setOpen(false);
    expect(nameButton("[12] p78").tabIndex).toBe(-1);
  });

  it("starts folded, and the tab opens it to the input", () => {
    mount([]);
    expect(box.isOpen).toBe(false);
    expect(box.element.classList.contains("chat-box--open")).toBe(false);
    box.element.querySelector<HTMLButtonElement>(".chat-box__tab")!.click();
    expect(box.isOpen).toBe(true);
    expect(document.activeElement).toBe(box.element.querySelector(".chat-box__input"));
  });

  it("folded, a name does nothing (the yard under it keeps its clicks)", () => {
    mount([wire(77, "hello", 1)]);
    nameButton("[12] p77").click();
    expect(strip().hidden).toBe(true);
  });

  it("sends what is typed and clears the input", () => {
    mount([]);
    box.setOpen(true);
    const input = box.element.querySelector<HTMLTextAreaElement>(".chat-box__input")!;
    input.value = "hello world";
    box.element.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(socket.sent.at(-1)).toEqual({
      type: "say",
      channel: CHANNEL,
      message: "hello world",
    });
    expect(input.value).toBe("");
  });

  it("Enter sends a pasted text as one line and closes the emojis (report 130)", async () => {
    mount([]);
    box.setOpen(true);
    const input = box.element.querySelector<HTMLTextAreaElement>(".chat-box__input")!;
    expect(input.tagName).toBe("TEXTAREA");
    const smiley = box.element.querySelector<HTMLButtonElement>(".emoji-button")!;
    smiley.click();
    await vi.waitFor(() => expect(smiley.getAttribute("aria-expanded")).toBe("true"));
    input.value = "one\n two";
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(socket.sent.at(-1)).toEqual({ type: "say", channel: CHANNEL, message: "one two" });
    expect(input.value).toBe("");
    expect(smiley.getAttribute("aria-expanded")).toBe("false");
  });

  it("a rate limit says so kindly and puts the words back", () => {
    mount([]);
    box.setOpen(true);
    const input = box.element.querySelector<HTMLTextAreaElement>(".chat-box__input")!;
    input.value = "too fast";
    box.element.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    socket.hear({ type: "error", code: "rate_limited" });
    expect(lineTexts().at(-1)).toBe(RATE_LIMITED_TEXT);
    expect(input.value).toBe("too fast");
  });

  it("a name opens the player's strip; Mute hides their lines, and Unmute brings them back", () => {
    mount([wire(77, "noise", 1), wire(78, "fine", 2)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    expect(strip().hidden).toBe(false);
    expect(strip().querySelector(".chat-box__player-card .pcard__name")?.textContent).toBe("p77");

    stripButton("Mute").click();
    passMuteArm();
    strip().querySelector<HTMLButtonElement>('[data-action="mute-confirm"]')!.click();
    expect(socket.sent.at(-1)).toEqual({ type: "ignore", targetId: "77" });
    expect(lineTexts()).toEqual(["[12] p78fine"]);

    session.unmute(77);
    expect(lineTexts()).toHaveLength(2);
  });

  describe("Mute asks once more first (owner, 18 Dec 2026)", () => {
    const ignores = () => socket.sent.filter((message) => message["type"] === "ignore");
    const confirmButton = () => strip().querySelector<HTMLButtonElement>('[data-action="mute-confirm"]');
    const cancelButton = () => strip().querySelector<HTMLButtonElement>('[data-action="mute-cancel"]');

    it("tapping Mute only asks; the ask's own Mute button (picture and word) mutes", () => {
      mount([wire(77, "noise", 1), wire(78, "fine", 2)]);
      box.setOpen(true);
      nameButton("[12] p77").click();
      stripButton("Mute").click();

      expect(ignores()).toEqual([]);
      expect(lineTexts()).toHaveLength(2);
      expect(strip().textContent).toContain("Mute p77? You won't see their messages.");
      const yes = confirmButton()!;
      expect(yes.textContent).toBe("Mute");
      expect(yes.getAttribute("aria-label")).toBe("Mute");
      expect(yes.querySelector<HTMLImageElement>("img.game-icon")!.dataset["icon"]).toBe("mute");
      expect(yes.classList.contains("btn--primary")).toBe(true);
      expect(cancelButton()!.textContent).toBe("Cancel");
      // The strip's other buttons step aside while it asks.
      expect(strip().querySelector(".chat-box__action--icon")).toBeNull();
      // Keyboard: the ask starts on Cancel, so a second Enter does not mute.
      expect(document.activeElement).toBe(cancelButton());

      // A double tap's second tap, at once on the ask's Mute, does not count.
      yes.click();
      expect(ignores()).toEqual([]);
      expect(confirmButton()).not.toBeNull();

      passMuteArm();
      confirmButton()!.click();
      expect(ignores()).toEqual([{ type: "ignore", targetId: "77" }]);
      expect(lineTexts()).toEqual(["[12] p78fine"]);
      expect(strip().hidden).toBe(true);
    });

    it("Cancel sends nothing and brings the strip back, focus on its Mute", () => {
      mount([wire(77, "noise", 1)]);
      box.setOpen(true);
      nameButton("[12] p77").click();
      stripButton("Mute").click();
      cancelButton()!.click();

      expect(ignores()).toEqual([]);
      expect(lineTexts()).toHaveLength(1);
      expect(strip().hidden).toBe(false);
      expect(confirmButton()).toBeNull();
      expect(document.activeElement).toBe(stripButton("Mute"));
    });

    it("Escape, the close button, another name or closing the chat back out without muting", () => {
      mount([wire(77, "noise", 1), wire(78, "fine", 2)]);
      box.setOpen(true);
      const ask = () => {
        // A second tap on the picked name folds its strip away; only tap it while the strip is shut.
        if (strip().hidden) nameButton("[12] p77").click();
        stripButton("Mute").click();
        expect(confirmButton()).not.toBeNull();
      };

      ask();
      cancelButton()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(confirmButton()).toBeNull();
      expect(strip().hidden).toBe(false);

      ask();
      stripButton("Close").click();
      expect(strip().hidden).toBe(true);

      ask();
      nameButton("[12] p78").click();
      expect(confirmButton()).toBeNull();

      ask();
      box.setOpen(false);
      box.setOpen(true);
      expect(confirmButton()).toBeNull();

      expect(ignores()).toEqual([]);
      expect(lineTexts()).toHaveLength(2);
    });

    it("Unmute stays one tap from the lit button", () => {
      mount([wire(77, "noise", 1)]);
      box.setOpen(true);
      nameButton("[12] p77").click();
      session.mute(77);
      expect(stripButton("Unmute").classList.contains("chat-box__action--on")).toBe(true);
      stripButton("Unmute").click();
      expect(socket.sent.at(-1)).toEqual({ type: "unignore", targetId: "77" });
      expect(confirmButton()).toBeNull();
    });

    it("the ask and its focus outlast a new line arriving", () => {
      mount([wire(77, "noise", 1)]);
      box.setOpen(true);
      nameButton("[12] p77").click();
      stripButton("Mute").click();
      socket.hear({ type: "message", channel: CHANNEL, ...wire(78, "hi", 2) });
      expect(confirmButton()).not.toBeNull();
      expect(document.activeElement).toBe(cancelButton());
      expect(ignores()).toEqual([]);
    });
  });

  it("Report asks first, then sends who said the line, where and when", async () => {
    mount([wire(77, "rude words", 1_700_000_000_123)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    stripButton("Report").click();
    expect(strip().textContent).toContain("Report this message from [12] p77?");
    expect(api.report).not.toHaveBeenCalled();

    stripButton("Report").click();
    await flush();
    expect(api.report).toHaveBeenCalledWith({
      userId: 77,
      channel: CHANNEL,
      body: "rude words",
      ts: 1_700_000_000_123,
    });
    expect(strip().textContent).toContain("Thanks. The moderators will take a look.");
  });

  it("a refused report shows the server's words", async () => {
    api.report.mockRejectedValue(
      new ApiError("x", { status: 429, code: "You have sent a lot of reports." }),
    );
    mount([wire(77, "rude words", 1)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    stripButton("Report").click();
    stripButton("Report").click();
    await flush();
    expect(strip().textContent).toContain("You have sent a lot of reports.");
  });

  it("the name in the strip opens the player's profile", () => {
    mount([wire(77, "hello", 1)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    stripButton("[12] p77's profile").click();
    expect(vi.mocked(openProfile)).toHaveBeenCalledWith(expect.objectContaining({ userid: 77 }));
  });

  it("View yard hands the player to the scene, and says so when it fails", async () => {
    mount([wire(77, "hello", 1)]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    stripButton("View yard").click();
    expect(onViewYard).toHaveBeenCalledWith(77);

    onViewYard.mockRejectedValue(new Error("No yard"));
    stripButton("View yard").click();
    await flush();
    expect(strip().textContent).toContain("That player's yard could not be opened.");
  });

  describe("icon-first strip and Add friend (owner, 8 Nov 2026)", () => {
    const friendButton = () => strip().querySelector<HTMLButtonElement>(".add-friend__button")!;
    const openStrip = async (userId = 77) => {
      nameButton(`[12] p${userId}`).click();
      await flush();
    };

    it("shows Add friend, Mute, View yard and Report as painted icons with their word as tooltip and name", async () => {
      mount([wire(77, "hello", 1)]);
      box.setOpen(true);
      await openStrip();
      const buttons = [...strip().querySelectorAll<HTMLButtonElement>(".chat-box__action--icon")];
      expect(buttons.map((button) => button.querySelector(".chat-box__action-label")?.textContent)).toEqual([
        ADD_FRIEND_TEXT.add,
        "Mute",
        "View yard",
        "Report",
      ]);
      for (const button of buttons) {
        expect(button.querySelector("img.game-icon")).not.toBeNull();
        expect(button.getAttribute("aria-label")).toBeTruthy();
        expect(button.title).toBe(button.getAttribute("aria-label"));
      }
      expect(buttons.map((button) => button.querySelector("img")!.dataset["icon"])).toEqual([
        "addfriend",
        "mute",
        "townhall",
        "report",
      ]);
      expect(friendButton().title).toBe(ADD_FRIEND_TEXT.addTitle("[12] p77"));
    });

    it("a stranger: Add friend sends the request, says so, and shows Sent when the strip opens again", async () => {
      mount([wire(77, "hello", 1)]);
      box.setOpen(true);
      await openStrip();
      expect(friendButton().dataset["relation"]).toBe("none");
      friendButton().click();
      await flush();
      expect(friends.calls).toContainEqual(["request", { userid: 77 }]);
      expect(strip().textContent).toContain(ADD_FRIEND_TEXT.sent("[12] p77"));
      stripButton("OK").click();
      await openStrip();
      expect(friendButton().dataset["relation"]).toBe("requested");
      expect(friendButton().disabled).toBe(true);
      expect(friendButton().getAttribute("aria-label")).toBe(ADD_FRIEND_TEXT.requested);
      expect(friendButton().querySelector("img")!.dataset["icon"]).toBe("time");
    });

    it("a request already waiting shows Sent, disabled", async () => {
      friends = makeFriends({ requests: { incoming: [], outgoing: [fixtureRequest(1, 77)] } });
      mount([wire(77, "hello", 1)]);
      box.setOpen(true);
      await openStrip();
      await flush();
      expect(friendButton().dataset["relation"]).toBe("requested");
      expect(friendButton().disabled).toBe(true);
      expect(friendButton().querySelector(".chat-box__action-label")?.textContent).toBe(
        ADD_FRIEND_TEXT.shortRequested,
      );
    });

    it("a friend shows the friend marker as Friend, disabled, and sends nothing", async () => {
      friends = makeFriends({ list: fixtureList([fixtureFriend(77)]) });
      await friends.store.refresh();
      mount([wire(77, "hello", 1)]);
      box.setOpen(true);
      await openStrip();
      expect(friendButton().dataset["relation"]).toBe("friend");
      expect(friendButton().disabled).toBe(true);
      expect(friendButton().querySelector(".friend-badge")).not.toBeNull();
      expect(friendButton().getAttribute("aria-label")).toBe(ADD_FRIEND_TEXT.friend);
      friendButton().click();
      await flush();
      expect(friends.calls.some(([call]) => call === "request")).toBe(false);
    });

    it("is not offered on the player's own lines", async () => {
      mount([wire(2505, "mine", 1, "[27] agenttester")]);
      box.setOpen(true);
      box.element.querySelector<HTMLButtonElement>("button.chat-line__name")?.click();
      await flush();
      expect(strip().hidden).toBe(true);
      expect(strip().querySelector(".add-friend__button")).toBeNull();
    });
  });

  it("while reconnecting it says so quietly and the input waits", () => {
    mount([wire(77, "hello", 1)]);
    box.setOpen(true);
    socket.onclose?.({ code: 1006 });
    const status = box.element.querySelector<HTMLElement>(".chat-box__status")!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain("Reconnecting");
    expect(box.element.querySelector<HTMLTextAreaElement>(".chat-box__input")!.disabled).toBe(
      true,
    );
    // The lines heard so far stay.
    expect(lineTexts()).toEqual(["[12] p77hello"]);
  });

  it("steps aside while hidden, and destroy lets go of the session", () => {
    mount([]);
    box.setHidden(true);
    expect(box.element.hidden).toBe(true);
    box.destroy();
    expect(document.body.contains(box.element)).toBe(false);
    socket.hear({ type: "message", channel: CHANNEL, ...wire(77, "after", 3) });
    expect(box.element.querySelectorAll(".chat-line")).toHaveLength(0);
  });
});

describe("ChatBox: the chat filter and moderators (24 Nov 2026)", () => {
  it("marks the filter's [link removed] as the game's words, the rest as the player's text", () => {
    mount([wire(77, "sali na [link removed] <b>x</b>", 1)]);
    const cut = box.element.querySelector(".chat-line__cut")!;
    expect(cut.textContent).toBe("[link removed]");
    expect(box.element.querySelector(".chat-line__body b")).toBeNull();
    expect(lineTexts()).toEqual(["[12] p77sali na [link removed] <b>x</b>"]);
  });

  it("a removed line vanishes from the open box, name and all", () => {
    mount([{ ...wire(77, "spam", 1), id: "a1" }, wire(78, "fine", 2)]);
    box.setOpen(true);
    socket.hear({ type: "removed", channel: CHANNEL, id: "a1", userId: 77, ts: 1 });
    expect(lineTexts()).toEqual(["[12] p78fine"]);
  });

  it("only a moderator's strip has Ban, never on the game team or another moderator", () => {
    setModStatus({ moderator: false });
    mount([wire(77, "spam", 1), { ...wire(79, "mod line", 2), mod: true }]);
    box.setOpen(true);
    nameButton("[12] p77").click();
    expect(stripButton("Ban")).toBeUndefined();
    expect(strip().querySelectorAll(".chat-box__action--icon")).toHaveLength(4);
    setModStatus({ moderator: true, banDays: [1, 3, 7] });
    nameButton("[12] p77").click();
    nameButton("[12] p77").click();
    expect(stripButton("Ban")).toBeDefined();
    // Ban ends the strip's one row of buttons, after Report (18 Dec 2026: on the name's row it covered Add friend).
    const row = [...strip().querySelectorAll<HTMLButtonElement>(".chat-box__actions button")];
    expect(row.slice(-4).map((button) => button.getAttribute("aria-label"))).toEqual(["Mute", "View yard", "Report", "Ban"]);
    stripButton("Ban").click();
    expect(document.querySelector(".mod-ban-sheet")).not.toBeNull();
    expect([...document.querySelectorAll(".mod-ban-sheet .mod-reports__lengths button")].map((b) => b.textContent)).toEqual(["1 day", "3 days", "7 days"]);
    expect(document.querySelector(".mod-ban-sheet h3")!.textContent).toBe("Ban p77?");
    nameButton("[12] p79").click();
    expect(stripButton("Ban")).toBeUndefined();
    setModStatus({ moderator: false });
  });
});
