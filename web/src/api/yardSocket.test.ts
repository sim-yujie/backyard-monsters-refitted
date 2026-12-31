// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WatchLinkSocket } from "./watchSocket";
import { YardLink } from "./yardSocket";

/** A visit's live yard: signs in, hands on changes, and after a drop loads the yard again for a new ticket. */

class FakeSocket implements WatchLinkSocket {
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  push(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe("a visit's live yard", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const linkWith = (reload: () => Promise<{ server: string; ticket: string } | null>) => {
    const sockets: FakeSocket[] = [];
    const onChange = vi.fn();
    const link = new YardLink({
      onChange,
      reload,
      secure: true,
      random: () => 0.5,
      socket: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    link.start({ server: "chat.example:1", ticket: "first" });
    sockets[0]!.onopen?.();
    return { link, sockets, onChange };
  };

  it("signs in with the load's ticket and hands on what changed", () => {
    const { sockets, onChange } = linkWith(async () => null);
    expect(sockets[0]!.url).toBe("wss://chat.example:1");
    expect(sockets[0]!.sent).toEqual(['{"type":"yard.auth","ticket":"first"}']);
    sockets[0]!.push({ type: "yard.ok" });
    const change = ["5", { id: 5, t: 20, X: 0, Y: 0, l: 1 }, null];
    sockets[0]!.push({ type: "yard.change", c: [change] });
    sockets[0]!.push({ type: "yard.change", c: [change], all: true });
    expect(onChange.mock.calls).toEqual([
      [[change], false],
      [[change], true],
    ]);
    vi.advanceTimersByTime(45_000);
    expect(sockets[0]!.sent.at(-1)).toBe('{"type":"yard.ping"}');
  });

  it("after a drop, waits, loads the yard once and signs in with its new ticket", async () => {
    const reload = vi.fn(async () => ({ server: "chat.example:1", ticket: "second" }));
    const { sockets } = linkWith(reload);
    sockets[0]!.push({ type: "yard.ok" });
    sockets[0]!.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(2_900);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(reload).toHaveBeenCalledTimes(1);
    sockets[1]!.onopen?.();
    expect(sockets[1]!.sent).toEqual(['{"type":"yard.auth","ticket":"second"}']);
  });

  it("gives up after a few tries, and at once when refused or left", async () => {
    const reload = vi.fn(async () => {
      throw new Error("no server");
    });
    const { sockets } = linkWith(reload);
    sockets[0]!.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(reload).toHaveBeenCalledTimes(6);

    const refused = linkWith(reload);
    refused.sockets[0]!.push({ type: "yard.fail" });
    refused.sockets[0]!.onclose?.({ code: 1008 });
    const left = linkWith(reload);
    left.link.stop();
    left.sockets[0]!.onclose?.({ code: 1000 });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(reload).toHaveBeenCalledTimes(6);
    expect(left.sockets[0]!.closed).toBe(true);
  });
});
