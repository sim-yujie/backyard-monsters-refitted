import { afterEach, describe, expect, mock, test } from "bun:test";
import { connect } from "node:net";
import Koa from "koa";

/**
 * A clean stop on SIGTERM (beta 10, owner's pick B+): a request being
 * handled when the server is told to stop is answered, a new connection is
 * refused (so Caddy holds it for the next server), and the server then
 * closes its services and exits.
 */

mock.module("./logger.js", () => ({
  logger: { info: mock(() => {}), warn: mock(() => {}), error: mock(() => {}), debug: mock(() => {}) },
}));
const { KEEP_ALIVE_MS, closeConnectionsWhileStopping, keepCaddyConnections, resetStopping, shutdownGracefully } =
  await import("./gracefulShutdown.js");

afterEach(() => resetStopping());

const serve = (slowMs: number) => {
  const app = new Koa();
  app.use(closeConnectionsWhileStopping);
  app.use(async (ctx) => {
    if (ctx.path === "/slow") await Bun.sleep(slowMs);
    ctx.body = `done ${ctx.path}`;
  });
  const http = app.listen(0);
  const { port } = http.address() as { port: number };
  return { http, url: (path: string) => `http://127.0.0.1:${port}${path}` };
};

describe("a clean shutdown", () => {
  test("finishes the open request, refuses new ones, then closes services and exits", async () => {
    const { http, url } = serve(800);
    // A keep-alive connection left idle must not hold the shutdown up.
    expect(await (await fetch(url("/warm"))).text()).toBe("done /warm");

    const started = Date.now();
    const open = fetch(url("/slow")).then(async (r) => ({ status: r.status, body: await r.text(), at: Date.now() - started }));
    await Bun.sleep(100);

    const order: string[] = [];
    const exit = mock((code: number) => void order.push(`exit ${code}`));
    const done = shutdownGracefully("test", {
      http,
      graceMs: 5_000,
      quietMs: 0,
      exit,
      closers: [
        ["one", () => void order.push("one")],
        ["broken", () => { throw new Error("no"); }],
        ["hangs", () => new Promise(() => {})],
        ["two", async () => void order.push("two")],
      ],
      closerMs: 100,
    });

    await Bun.sleep(50);
    const fresh = await fetch(url("/new")).then(() => "answered", (err: { code?: string }) => err.code ?? "refused");
    expect(fresh).not.toBe("answered");

    expect(await open).toMatchObject({ status: 200, body: "done /slow" });
    await done;
    expect(order).toEqual(["one", "two", "exit 0"]);
    // Done soon after the open request, not at the grace limit.
    expect(Date.now() - started).toBeLessThan(2_500);
  });

  test("cuts off what is still open at the grace limit", async () => {
    const { http, url } = serve(5_000);
    const started = Date.now();
    const open = fetch(url("/slow")).then(() => "answered", () => "cut off");
    await Bun.sleep(100);
    const exit = mock(() => {});
    await shutdownGracefully("test", { http, graceMs: 300, quietMs: 0, exit });
    expect(await open).toBe("cut off");
    expect(exit).toHaveBeenCalledWith(0);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  test("from SIGTERM on, an answer on a kept-alive connection says Connection: close and the connection closes", async () => {
    const { http, url } = serve(600);
    const { port } = http.address() as { port: number };
    const socket = connect(port, "127.0.0.1");
    await new Promise((resolve) => socket.once("connect", resolve));
    let received = "";
    socket.on("data", (chunk) => (received += chunk.toString()));
    const closed = new Promise<number>((resolve) => socket.once("close", () => resolve(Date.now())));
    // A slow request on the kept-alive connection, so it is busy when the stop comes.
    socket.write("POST /slow HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\nContent-Length: 2\r\n\r\nhi");
    await Bun.sleep(100);
    const started = Date.now();
    const done = shutdownGracefully("test", { http, graceMs: 5_000, quietMs: 0, exit: () => {} });
    const at = await closed;
    expect(received).toContain("200 OK");
    expect(received.toLowerCase()).toContain("connection: close");
    expect(received).toContain("done /slow");
    // Closed by the answer itself, well before the grace limit.
    expect(at - started).toBeLessThan(2_000);
    await done;
    void url;
  });

  test("stoppers run at once, while requests are still finishing; closers only after", async () => {
    const order: string[] = [];
    const app = new Koa();
    app.use(async (ctx) => {
      await Bun.sleep(500);
      order.push("request done");
      ctx.body = "done";
    });
    const http = app.listen(0);
    const { port } = http.address() as { port: number };
    const open = fetch(`http://127.0.0.1:${port}/slow`).then((r) => r.text());
    await Bun.sleep(50);
    await shutdownGracefully("test", {
      http,
      graceMs: 5_000,
      quietMs: 0,
      exit: () => void order.push("exit"),
      stoppers: [["sweep", () => void order.push("sweep stopped")]],
      closers: [["database", () => void order.push("database closed")]],
    });
    expect(await open).toBe("done");
    expect(order).toEqual(["sweep stopped", "request done", "database closed", "exit"]);
  });

  test("exits by its deadline whatever still hangs, once", async () => {
    const { http } = serve(0);
    const exit = mock(() => {});
    const started = Date.now();
    void shutdownGracefully("test", {
      http,
      graceMs: 100,
      closerMs: 5_000,
      deadlineMs: 400,
      exit,
      closers: [["hangs", () => new Promise(() => {})], ["after", () => {}]],
    });
    await Bun.sleep(700);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  test("Caddy closes idle connections first: the server keeps them past Caddy's 60 s and its 2-minute default", () => {
    const http = { keepAliveTimeout: 5_000, headersTimeout: 60_000 };
    keepCaddyConnections(http);
    expect(http.keepAliveTimeout).toBe(KEEP_ALIVE_MS);
    expect(KEEP_ALIVE_MS).toBeGreaterThan(120_000);
    expect(http.headersTimeout).toBeGreaterThan(http.keepAliveTimeout);
  });

  test("the quiet time: still answering, every answer closing its connection, the health check 503; then no new connections", async () => {
    const { http, url } = serve(0);
    // A kept connection from before the stop.
    expect(await (await fetch(url("/warm"))).text()).toBe("done /warm");
    const started = Date.now();
    const done = shutdownGracefully("test", { http, graceMs: 5_000, quietMs: 600, exit: () => {} });
    await Bun.sleep(100);
    const during = await fetch(url("/during"));
    expect(await during.text()).toBe("done /during");
    expect(during.headers.get("connection")).toBe("close");
    const health = await fetch(url("/connection"));
    expect(health.status).toBe(503);
    await done;
    expect(Date.now() - started).toBeGreaterThanOrEqual(590);
    const after = await fetch(url("/after")).then(() => "answered", () => "refused");
    expect(after).toBe("refused");
  });
});

