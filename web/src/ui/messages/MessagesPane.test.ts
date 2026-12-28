// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MailApi } from "@/api/mail";
import type { Conversation, ConversationMessage, ConversationRow, Person } from "@/api/messages";
import { noteShinyLock, resetShinyLockForTests } from "@/game/shinyLock";
import { MessagesPane, type MessagesPaneOptions } from "./MessagesPane";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));

const ME = 1;
const NOW = 1_800_000_000;
const person = (extra: Partial<Person> = {}): Person => ({
  userid: 7, thread: 0, name: "Bram", pic: null, photo: null, level: 30, deleted: false, mod: false, gm: false, seen: "online", ...extra,
});
const row = (extra: Partial<ConversationRow> = {}): ConversationRow => ({
  ...person(), last: "hello", lastType: "message", mine: false, time: NOW - 240, unread: 2, ...extra,
});
const message = (id: string, extra: Partial<ConversationMessage> = {}): ConversationMessage => ({
  id, threadid: 40, updatetime: NOW - 60, userid: 7, targetid: ME, messagetype: "message", subject: "No subject", message: `text ${id}`, ...extra,
});
const conversation = (messages: ConversationMessage[], extra: Partial<Conversation> = {}): Conversation => ({
  with: person(), me: { pic: null, photo: null }, messages, more: false, replyThread: 40, truceThread: 40, blocked: false, answerable: true, ...extra,
});

let pane: MessagesPane;
const setup = (rows: ConversationRow[], one: Conversation, options: MessagesPaneOptions = {}) => {
  const api = { list: vi.fn(async () => rows), open: vi.fn(async () => one), attacks: vi.fn(), report: vi.fn(async (_id: string) => undefined) };
  const mail = {
    send: vi.fn(async () => ({ ok: true, threadid: 40 })),
    requestTruce: vi.fn(async () => ({ ok: true, threadid: 41 })),
    acceptInvite: vi.fn(async () => ({ ok: true, coords: [3, 4] })),
    declineInvite: vi.fn(async () => ({ ok: true, coords: null })),
  };
  pane = new MessagesPane({ api, mail: mail as unknown as MailApi, myId: () => ME, now: () => NOW, friends: async () => [], ...options });
  document.body.append(pane.element);
  return { api, mail };
};
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => pane.element.querySelector<T>(selector)!;
const press = (text: string): void =>
  [...pane.element.querySelectorAll("button")].find((button) => button.textContent === text)!.click();
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

afterEach(() => {
  pane.destroy();
  resetShinyLockForTests();
  document.body.replaceChildren();
});

describe("the list", () => {
  it("shows who, the last line, when and how many are unread", async () => {
    const onUnread = vi.fn();
    setup([row(), row({ userid: 8, name: "Ann", lastType: "trucerequest", unread: 0, mine: true, time: NOW - 7200 })], conversation([]), { onUnread });
    pane.setShown(true);
    await settle();
    const rows = [...pane.element.querySelectorAll(".messages__person")].map((one) => one.textContent);
    expect(rows).toEqual(["Bramhello4 min2", "AnnYou: Truce request2 h"]);
    expect($(".messages__dot--on")).not.toBeNull();
    expect(onUnread).toHaveBeenLastCalledWith(2);
  });

  it("fetches nothing until the tab is shown", () => {
    const { api } = setup([row()], conversation([]));
    pane.refresh();
    expect(api.list).not.toHaveBeenCalled();
  });

  it("says so when it is empty, and offers Try again when it failed", async () => {
    const { api } = setup([], conversation([]));
    api.list.mockRejectedValueOnce(new Error("off"));
    pane.setShown(true);
    await settle();
    expect(pane.element.textContent).toContain("Could not load your messages.");
    press("Try again");
    await settle();
    expect(pane.element.textContent).toContain("No messages yet");
  });
});

describe("a conversation", () => {
  it("reads like the chat, with a way back", async () => {
    const { api } = setup([row()], conversation([message("a"), message("b", { userid: ME, targetid: 7, message: "gg <b>" })]));
    pane.setShown(true);
    await settle();
    $(".messages__person").click();
    await settle();
    expect(api.open).toHaveBeenCalledWith(7, 0);
    expect([...pane.element.querySelectorAll(".messages__by")].map((one) => one.textContent)).toEqual(["Bram", "You"]);
    expect([...pane.element.querySelectorAll(".messages__text")].map((one) => one.textContent)).toEqual(["text a", "gg <b>"]);
    expect($(".messages__sub").textContent).toBe("Online · Level 30");
    $(".messages__back").click();
    await settle();
    expect($(".messages__people")).not.toBeNull();
  });

  it("sends into the newest thread, and keeps the text when refused", async () => {
    const { mail } = setup([], conversation([message("a", { subject: "Hi" })]));
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    const box = $<HTMLTextAreaElement>("textarea");
    box.value = "hello";
    box.dispatchEvent(new Event("input"));
    mail.send.mockResolvedValueOnce({ ok: false, reason: "Too many messages." } as never);
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    await settle();
    expect(mail.send).toHaveBeenCalledWith({ threadid: 40, targetid: 7, subject: "Hi", message: "hello" });
    expect($(".messages__refusal").textContent).toBe("Too many messages.");
    expect(box.value).toBe("hello");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    await settle();
    expect(box.value).toBe("");
  });

  it("answers a truce in its own thread, and only one that waits for the player", async () => {
    const onTruceAccepted = vi.fn();
    const asked = message("t", { threadid: 33, messagetype: "trucerequest", trucestate: "requested", truceexpire: NOW + 9000, current: 1 });
    const { mail } = setup([], conversation([asked]), { onTruceAccepted });
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    expect($(".mail-request__title").textContent).toBe("Truce request");
    press("Accept");
    await settle();
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ threadid: 33, type: "truceaccept" }));
    expect(onTruceAccepted).toHaveBeenCalled();
  });

  it("gives no answers on a request the player sent", async () => {
    setup([], conversation([message("t", { userid: ME, targetid: 7, messagetype: "trucerequest", trucestate: "requested", truceexpire: NOW + 9000, current: 1 })]));
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    expect($(".mail-request__actions")).toBeNull();
  });

  const moveInvite = () => message("i", {
    threadid: 50, messagetype: "migraterequest", migratestate: "requested", migrateexpire: NOW + 90_000, coords: [3, 4], hostpayment: "resources", current: 1,
  });

  it("names both prices before a move is accepted, and asks again when one went up", async () => {
    const onInviteAccepted = vi.fn();
    const { mail } = setup([], conversation([moveInvite()]), { onInviteAccepted });
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    press("Accept");
    await settle();
    expect(mail.acceptInvite).not.toHaveBeenCalled();
    expect(pane.element.textContent).toContain("for 15,000,000 of each resource or 750 Shiny");
    // Back stands where Accept was: a double tap must not pay.
    expect([...pane.element.querySelectorAll(".mail-request__action")].map((one) => one.textContent)).toEqual(["Back", "Pay 15M of each", "Pay 750 Shiny"]);
    vi.mocked(mail.acceptInvite).mockResolvedValueOnce({ ok: false, reason: "Your share went up.", price: 16_000_000 } as never);
    press("Pay 15M of each");
    await settle();
    expect(mail.acceptInvite).toHaveBeenCalledWith(50, "resources", 15_000_000);
    expect(onInviteAccepted).not.toHaveBeenCalled();
    expect($(".mail-request").textContent).toContain("New price");
    expect($(".mail-request").textContent).toContain("Your share went up. Your main yard moves to (3, 4) at once, for 16,000,000");
    press("Pay 16M of each");
    await settle();
    expect(mail.acceptInvite).toHaveBeenLastCalledWith(50, "resources", 16_000_000);
    expect(onInviteAccepted).toHaveBeenCalledWith([3, 4]);
  });

  it("pays a move with Shiny, and does not offer it while Shiny is locked", async () => {
    const { mail } = setup([], conversation([moveInvite()]));
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    press("Accept");
    await settle();
    press("Pay 750 Shiny");
    await settle();
    expect(mail.acceptInvite).toHaveBeenCalledWith(50, "shiny", 750);

    noteShinyLock(true);
    await pane.open({ userid: 7, name: "Bram" });
    press("Accept");
    await settle();
    expect([...pane.element.querySelectorAll(".mail-request__action")].map((one) => one.textContent)).toEqual(["Back", "Pay 15M of each"]);
    expect($(".mail-request").textContent).toContain("(your Shiny is locked)");
  });

  it("answers an alliance invite", async () => {
    const answerInvite = vi.fn(async () => ({ ok: true }));
    const invite = message("v", {
      messagetype: "allianceinvite", allianceinviteid: 9, allianceinvite: { state: "pending", alliance_id: 2, alliance_name: "Iron Fang", alliance_image: 3 },
    });
    setup([], conversation([invite]), { allianceApi: { answerInvite } as never });
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    expect(pane.element.textContent).toContain("Bram invites you to Iron Fang.");
    press("Decline");
    await settle();
    expect(answerInvite).toHaveBeenCalledWith(9, false);
  });

  it("asks before it blocks, then goes back to the list", async () => {
    const block = vi.fn(async () => {});
    setup([row()], conversation([message("a")]), { block });
    pane.setShown(true);
    await pane.open({ userid: 7, name: "Bram" });
    press("Block Bram");
    expect(block).not.toHaveBeenCalled();
    press("Block");
    await settle();
    expect(block).toHaveBeenCalledWith(7);
    expect($(".messages__people")).not.toBeNull();
  });

  it("has nothing to type in where nobody would answer", async () => {
    setup([], conversation([message("a", { userid: 0 })], { with: person({ userid: 0, name: "Backyard Monsters", seen: null, level: null }), answerable: false }));
    pane.setShown(true);
    await pane.open({ userid: 0, name: "Backyard Monsters" });
    expect($("textarea")).toBeNull();
    expect($(".messages__more")).toBeNull();
  });

  it("drops an answer that comes after the player went elsewhere", async () => {
    let late: (one: Conversation) => void = () => {};
    const { api } = setup([row()], conversation([]));
    pane.setShown(true);
    api.open.mockImplementationOnce(() => new Promise<Conversation>((done) => (late = done)));
    void pane.open({ userid: 7, name: "Bram" });
    await pane.showList();
    late(conversation([message("a")]));
    await settle();
    expect($(".messages__line")).toBeNull();
  });
});

describe("from the maps", () => {
  it("proposes a truce for a yard, then opens the conversation", async () => {
    const { api, mail } = setup([], conversation([message("a")]));
    pane.setShown(true);
    pane.openTruce({ userid: 7, name: "Bram", baseid: "123" });
    expect($<HTMLTextAreaElement>("textarea").value).not.toBe("");
    $("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(mail.requestTruce).toHaveBeenCalledWith("123", expect.any(String));
    expect(api.open).toHaveBeenCalledWith(7, 0);
  });

  const INVITE = { to: { userid: 7, name: "Bram" }, outposts: [{ baseid: "88", cell: { col: 1, row: 2 } }], held: { r1: 1 } };
  const paySelect = () => pane.element.querySelectorAll<HTMLSelectElement>(".messages__select")[1]!;
  const submit = async () => {
    $("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
  };

  it("sends an invitation to move only once its box is ticked, paid the way the player picked", async () => {
    const { mail } = setup([], conversation([]));
    pane.setShown(true);
    pane.openInvite({ ...INVITE, storage: 23_050_000 });
    expect([...paySelect().options].map((one) => one.textContent)).toEqual(["15,000,000 of each resource", "750 Shiny"]);
    expect($(".messages__storage").hidden).toBe(true);
    await submit();
    expect(mail.send).not.toHaveBeenCalled();
    $<HTMLInputElement>(".messages__tick").checked = true;
    vi.mocked(mail.send).mockResolvedValueOnce({ ok: false, reason: "Try again." } as never);
    await submit();
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "migraterequest", baseid: "88", targetid: 7, hostpayment: "resources", hostprice: 15_000_000 }),
    );
    paySelect().value = "shiny";
    await submit();
    expect(mail.send).toHaveBeenLastCalledWith(expect.objectContaining({ hostpayment: "shiny", hostprice: 750 }));
  });

  it("offers resources alone while the player's Shiny is locked", () => {
    setup([], conversation([]));
    noteShinyLock(true);
    pane.setShown(true);
    pane.openInvite({ ...INVITE, storage: 23_050_000 });
    expect([...paySelect().options].map((one) => one.value)).toEqual(["resources"]);
  });

  it("says before sending when the player's storage cannot hold their share, and shows a share that went up", async () => {
    const { mail } = setup([], conversation([]));
    pane.setShown(true);
    pane.openInvite({ ...INVITE, storage: 10_570_000 });
    expect($(".messages__storage").textContent).toBe("Your share costs 15,000,000 of each resource, but you can store only 10,570,000 of each.");
    vi.mocked(mail.send).mockResolvedValueOnce({ ok: false, reason: "Your share went up.", price: 16_000_000 } as never);
    $<HTMLInputElement>(".messages__tick").checked = true;
    await submit();
    expect(paySelect().selectedOptions[0]!.textContent).toBe("16,000,000 of each resource");
    // Shiny needs no storage.
    paySelect().value = "shiny";
    paySelect().dispatchEvent(new Event("change"));
    expect($(".messages__storage").hidden).toBe(true);
  });
});

describe("reporting a message", () => {
  const open = async (messages: ConversationMessage[], extra: Partial<Conversation> = {}) => {
    const made = setup([row()], conversation(messages, extra));
    await pane.open({ userid: 7, name: "Bram" });
    await settle();
    return made;
  };

  it("goes from the other player's name through the question to the thanks, by the message's id", async () => {
    const { api } = await open([message("a"), message("b")]);
    [...pane.element.querySelectorAll<HTMLButtonElement>("button.messages__by")][1]!.click();
    expect($(".messages__line--picked").dataset["message"]).toBe("b");
    expect($(".messages__writer").hidden).toBe(true);
    press("Report");
    expect(api.report).not.toHaveBeenCalled();
    expect($(".chat-box__note").textContent).toContain("Report this message from Bram?");
    press("Report");
    await settle();
    expect(api.report.mock.calls).toEqual([["b"]]);
    expect($(".chat-box__note").textContent).toBe("Thanks. The moderators will take a look.");
    press("OK");
    expect(pane.element.querySelector(".messages__strip")).toBeNull();
    expect($(".messages__writer").hidden).toBe(false);
  });

  it("is not offered on the player's own messages, an alliance invite or the game's", async () => {
    await open([message("mine", { userid: ME, targetid: 7 }), message("invite", { messagetype: "allianceinvite", allianceinvite: { id: 3, name: "Iron", state: "pending" } } as never)]);
    expect(pane.element.querySelector("button.messages__by")).toBeNull();
    pane.destroy();
    await open([message("game")], { with: person({ userid: -1, thread: 40, name: "The game team" }) });
    expect(pane.element.querySelector("button.messages__by")).toBeNull();
  });

  it("says why when the report did not go", async () => {
    const { api } = await open([message("a")]);
    api.report.mockRejectedValueOnce(new Error("offline"));
    $<HTMLButtonElement>("button.messages__by").click();
    press("Report");
    press("Report");
    await settle();
    expect($(".chat-box__note").textContent).toBe("That report could not be sent. Try again in a moment.");
  });
});
