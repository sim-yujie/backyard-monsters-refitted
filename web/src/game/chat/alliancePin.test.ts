import { beforeEach, describe, expect, it } from "vitest";
import type { ChatLineWire } from "@/api/chat";
import { ALLIANCE_ROOM, ChatSession, PIN_REFUSED_TEXT, shownPin, type ChatLine, type ChatSocket } from "./chatSession";

/** The Alliance room's pinned message in the chat session (beta 14). */

const GLOBAL = "chat:mr2-global";
const KEY = "chat:alliance:7";
const CONFIG = { url: "ws://x", userId: 2503, token: "t", channel: GLOBAL, alliance: { id: 7, name: "Goo Gang", image: 12 } };

let sent: Record<string, unknown>[];
let socket: ChatSocket;
let session: ChatSession;

const hear = (message: object) => socket.onmessage?.({ data: JSON.stringify(message) });
const line = (id: string, userId: number, body: string): ChatLineWire => ({ id, userId, displayName: `p${userId}`, body, ts: Number(id), messageType: "message" });
const pinned = (rev: number, id: string | null, userId = 8) => ({
  rev,
  pin: id === null ? null : { id, userId, displayName: `p${userId}`, body: `text ${id}`, ts: Number(id), by: "Gil" },
});
const signIn = (extra: object = {}) => {
  socket.onopen?.();
  hear({ type: "auth_ok", userId: 2503, displayName: "[30] me" });
  hear({ type: "joined", channel: GLOBAL, history: [] });
  hear({ type: "joined", channel: KEY, history: [line("11", 8, "hi"), line("12", 9, "yo")], ...extra });
};
const words = () => session.current.pin?.body ?? null;

beforeEach(() => {
  sent = [];
  session = new ChatSession(() => {
    socket = { send: (data) => sent.push(JSON.parse(data)), close: () => {}, onopen: null, onmessage: null, onclose: null };
    return socket;
  });
  session.configure(CONFIG);
});

describe("the Alliance room's pin", () => {
  it("comes with the room, changes live, and goes", () => {
    signIn({ pinned: pinned(3, "11"), mayPin: false });
    session.showRoom(ALLIANCE_ROOM);
    expect(shownPin(session.current)).toMatchObject({ lineId: "11", name: "p8", body: "text 11", by: "Gil" });
    hear({ type: "pinned", channel: KEY, ...pinned(4, "12") });
    expect(words()).toBe("text 12");
    hear({ type: "pinned", channel: KEY, ...pinned(5, null) });
    expect(words()).toBeNull();
  });

  it("keeps the newer of two when a change crosses the join or arrives late", () => {
    socket.onopen?.();
    hear({ type: "auth_ok", userId: 2503, displayName: "[30] me" });
    hear({ type: "pinned", channel: KEY, ...pinned(6, "12") });
    hear({ type: "joined", channel: KEY, history: [], pinned: pinned(5, "11"), mayPin: true });
    expect(words()).toBe("text 12");
    hear({ type: "pinned", channel: KEY, ...pinned(4, "11") });
    expect(words()).toBe("text 12");
  });

  it("shows over the Alliance room alone, and never a muted player's words", () => {
    signIn({ pinned: pinned(1, "11", 8) });
    expect(shownPin(session.current)).toBeNull();
    session.showRoom(ALLIANCE_ROOM);
    expect(shownPin(session.current)).not.toBeNull();
    session.mute(8);
    expect(shownPin(session.current)).toBeNull();
    session.unmute(8);
    expect(shownPin(session.current)).not.toBeNull();
  });

  it("asks the server to pin and unpin by the line's id, only for who may", () => {
    signIn({ pinned: pinned(0, null), mayPin: false });
    session.showRoom(ALLIANCE_ROOM);
    const [first] = session.current.entries as ChatLine[];
    session.pin(first!);
    expect(sent.some((message) => message.type === "pin")).toBe(false);

    hear({ type: "pin_rights", channel: KEY, may: true });
    session.pin(first!);
    expect(sent.at(-1)).toEqual({ type: "pin", channel: KEY, id: "11" });
    hear({ type: "pinned", channel: KEY, ...pinned(1, "11") });
    session.unpin();
    expect(sent.at(-1)).toEqual({ type: "unpin", channel: KEY, id: "11" });
    // Nothing is pinned or taken off here before the server says so.
    expect(words()).toBe("text 11");
  });

  it("says why a pin was turned down, and leaves the typed line alone", () => {
    signIn({ mayPin: true });
    session.showRoom(ALLIANCE_ROOM);
    hear({ type: "error", code: "pin_refused", reason: "gone" });
    expect(session.current.entries.at(-1)).toMatchObject({ kind: "notice", text: PIN_REFUSED_TEXT["gone"] });
    expect(session.current.bounced).toBeNull();
  });

  it("goes with a moderator's removal of its line, and with the room", () => {
    signIn({ pinned: pinned(2, "11"), mayPin: true });
    hear({ type: "removed", channel: KEY, id: "11", userId: 8, ts: 11 });
    expect(words()).toBeNull();
    hear({ type: "pinned", channel: KEY, ...pinned(3, "12") });
    hear({ type: "left", channel: KEY });
    expect(session.current).toMatchObject({ pin: null, canPin: false });
  });

  it("starts afresh in another alliance, whose changes count from their own number", () => {
    signIn({ pinned: pinned(9, "11"), mayPin: true });
    session.setAllianceRoom({ id: 8, name: "Others", image: 1 });
    expect(session.current).toMatchObject({ pin: null, canPin: false });
    hear({ type: "joined", channel: "chat:alliance:8", history: [], pinned: pinned(1, "12"), mayPin: false });
    expect(words()).toBe("text 12");
  });

  it("works with a server from before pins", () => {
    signIn();
    expect(session.current).toMatchObject({ pin: null, canPin: false });
  });
});
