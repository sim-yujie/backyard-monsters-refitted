import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { SocketData } from "./chatState.js";
import { closeDesk, deskSocketCount, fanOutLooked, initDeskGateway, routeDesk } from "./deskGateway.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/** The new dashboard's live line: who gets in, what is pushed, and when it ends. What the database says is `deskNotices.db.test.ts`. */

const OWNER = 1;
let signedIn = true;
let on: { notice: (topic: string) => void; listening: () => void; lost: () => void } | null = null;
let hearing = true;
let stops = 0;
const looks: number[] = [];
const open: ServerWebSocket<SocketData>[] = [];

const fakeSocket = (data: Partial<SocketData> = {}) => {
  const sent: unknown[] = [];
  const state = { closed: null as number | null };
  const ws = {
    data: { userId: null, displayName: "", lastMsgAt: 0, ...data } as SocketData,
    readyState: 1,
    send: (text: string) => void sent.push(JSON.parse(text)),
    close: (code: number) => void (state.closed = code),
  } as unknown as ServerWebSocket<SocketData>;
  open.push(ws);
  return { ws, sent, state };
};

const enter = async (ticket = "good") => {
  const socket = fakeSocket();
  expect(await routeDesk(socket.ws, JSON.stringify({ type: "desk.auth", ticket }))).toBe(true);
  return socket;
};
const settled = () => Bun.sleep(180);

beforeEach(() => {
  signedIn = true;
  hearing = true;
  on = null;
  stops = 0;
  looks.length = 0;
  initDeskGateway({
    redeem: async (ticket) => (ticket === "good" ? { admin: OWNER, session: "s", hash: "h" } : null),
    allowed: async () => signedIn,
    listen: (next) => {
      on = next;
      return { listening: () => hearing, stop: async () => void (stops += 1) };
    },
    looking: (userid) => void looks.push(userid),
    warn: () => undefined,
  });
});
afterEach(() => {
  for (const ws of open.splice(0)) closeDesk(ws);
  initDeskGateway(null);
});

describe("the new dashboard's live line", () => {
  test("only an owner's ticket gets in; a wrong one is refused and closed", async () => {
    const good = await enter();
    expect(good.sent).toEqual([{ type: "desk.ok" }]);
    const bad = await enter("bad");
    expect(bad.sent).toEqual([{ type: "desk.fail" }]);
    expect(bad.state.closed).toBe(1008);
    signedIn = false;
    const ended = await enter();
    expect(ended.state.closed).toBe(1008);
    expect(deskSocketCount()).toBe(1);
  });

  test("a socket that never signed in hears nothing, and other sockets' frames are left alone", async () => {
    const quiet = fakeSocket();
    await enter();
    on!.notice("reports");
    await settled();
    expect(quiet.sent).toEqual([]);
    expect(await routeDesk(quiet.ws, '{"type":"auth","token":"x"}')).toBe(false);
    expect(await routeDesk(fakeSocket({ userId: 5 }).ws, '{"type":"desk.auth","ticket":"good"}')).toBe(false);
  });

  test("changes close together are one push of words, and only known words", async () => {
    const { sent } = await enter();
    for (const topic of ["reports", "chat", "reports", "reports:12:Bob"]) on!.notice(topic);
    await settled();
    expect(sent.slice(1)).toEqual([{ type: "desk.changed", t: ["reports", "chat"] }]);
  });

  test("it says it is live only once the database is heard", async () => {
    hearing = false;
    const { sent } = await enter();
    expect(sent).toEqual([]);
    on!.listening();
    expect(sent).toEqual([{ type: "desk.ok" }]);
  });

  test("losing the database closes the line, so the page comes back and reads again", async () => {
    const { state } = await enter();
    on!.lost();
    expect(state.closed).toBe(1012);
  });

  test("after a sign-out the next change or ping pushes nothing and closes the line", async () => {
    const a = await enter();
    const b = await enter();
    signedIn = false;
    on!.notice("reports");
    await settled();
    expect(a.sent.at(-1)).toEqual({ type: "desk.out" });
    expect(a.state.closed).toBe(1008);
    await routeDesk(b.ws, '{"type":"desk.ping"}');
    expect(b.sent).not.toContainEqual({ type: "desk.pong" });
    expect(b.sent).not.toContainEqual(expect.objectContaining({ type: "desk.changed" }));
  });

  test("a player's own actions reach only the page that shows them, without their number", async () => {
    const a = await enter();
    const b = await enter();
    await routeDesk(a.ws, '{"type":"desk.look","player":77}');
    fanOutLooked("77");
    fanOutLooked("78");
    await settled();
    expect(a.sent.slice(1)).toEqual([{ type: "desk.changed", t: ["player"] }]);
    expect(b.sent).toHaveLength(1);
    await routeDesk(a.ws, '{"type":"desk.ping"}');
    expect(looks).toEqual([77, 77]);
  });

  test("the last page to close stops hearing the database", async () => {
    const a = await enter();
    const b = await enter();
    closeDesk(a.ws);
    expect(stops).toBe(0);
    closeDesk(b.ws);
    expect(stops).toBe(1);
  });
});
