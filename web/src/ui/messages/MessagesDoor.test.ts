// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LatestMail, MailApi, MailStatus } from "@/api/mail";
import { pepeOn } from "@/game/emoji/pepeSwitch";
import { newAlertMemory } from "@/game/mail/mailWatch";
import type { WorldChatBox } from "@/ui/chat/WorldChatBox";
import { MessagesDoor } from "./MessagesDoor";

vi.mock("@/ui/profile/ProfileDialog", () => ({ openProfile: vi.fn() }));

const latest = (extra: Partial<LatestMail> = {}): LatestMail => ({
  id: "1", threadid: 5, from: 7, name: "Bram", subject: "No subject", preview: "hi", time: 100, mod: false, gm: false, notice: false, attack: false, ...extra,
});
const status = (extra: Partial<MailStatus> = {}): MailStatus => ({ unread: 9, messages: 0, pepe: false, latest: null, mod: false, ...extra });

let door: MessagesDoor;
const setup = (answers: MailStatus[]) => {
  const box = { setUnreadMessages: vi.fn(), showMessages: vi.fn(), showsMessages: false, current: null };
  const api = { list: vi.fn(async () => []), open: vi.fn(async () => Promise.reject(new Error("off"))), attacks: vi.fn(), report: vi.fn() };
  const onOpenAttacks = vi.fn();
  door = new MessagesDoor({
    container: document.body,
    api,
    mail: { status: async () => answers.shift() ?? status() } as unknown as MailApi,
    live: { chat: { online: true, onMail: () => () => {} }, memory: newAlertMemory() },
    onOpenAttacks,
  });
  door.attach(box as unknown as WorldChatBox);
  return { box, api, onOpenAttacks };
};
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

afterEach(() => {
  door.destroy();
  document.body.replaceChildren();
});

describe("MessagesDoor", () => {
  it("shows the server's count without attack notices, and follows the Pepe switch", async () => {
    const { box } = setup([status({ messages: 3, pepe: true })]);
    await settle();
    expect(box.setUnreadMessages).toHaveBeenLastCalledWith(3);
    expect(pepeOn()).toBe(true);
  });

  it("pops a new message up; pressed, it opens that conversation in the chat", async () => {
    const { box, api } = setup([status(), status({ messages: 1, latest: latest() })]);
    await settle();
    await door.watch.check();
    expect(door.toast.isShown).toBe(true);
    door.toast.element.querySelector("button")!.click();
    expect(box.showMessages).toHaveBeenCalled();
    expect(api.open).toHaveBeenCalledWith(7, 0);
  });

  it("opens the team's own thread, and an attack on the list of attacks", async () => {
    const { api, onOpenAttacks } = setup([
      status(),
      status({ latest: latest({ id: "2", from: -1, threadid: 12 }) }),
      status({ latest: latest({ id: "3", from: 0, attack: true, notice: true, time: 200 }) }),
    ]);
    await settle();
    await door.watch.check();
    door.toast.element.querySelector("button")!.click();
    expect(api.open).toHaveBeenCalledWith(-1, 12);
    await door.watch.check();
    door.toast.element.querySelector("button")!.click();
    expect(onOpenAttacks).toHaveBeenCalled();
  });

  it("does not pop up while the tab is up", async () => {
    const { box } = setup([status(), status({ latest: latest() })]);
    await settle();
    box.showsMessages = true;
    await door.watch.check();
    expect(door.toast.isShown).toBe(false);
  });
});
