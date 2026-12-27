import { createConnection, type Socket } from "node:net";

// Ruffle wraps Flash socket bytes in WebSocket messages. Only relay to the
// private Refitted chat listener, never to a host supplied by the browser.
const base = "http://game:5303";
const bad = () => new Response("Local trial only", { status: 403 });
Bun.serve<{ chat?: Socket }>({
  port: 5303,
  async fetch(req, server) {
    const u = new URL(req.url),
      p = u.pathname;
    if (
      !["localhost:5303", "127.0.0.1:5303"].includes(
        req.headers.get("host") || "",
      )
    )
      return bad();
    if (req.headers.get("origin") && req.headers.get("origin") !== u.origin)
      return bad();
    if (req.headers.get("sec-fetch-site") === "cross-site" && p !== "/")
      return bad();
    if (u.hostname !== "localhost")
      return Response.redirect("http://localhost:5303/", 302);
    if (p === "/trial-chat") {
      if (req.headers.get("origin") !== "http://localhost:5303") return bad();
      if (server.upgrade(req, { data: {} })) return;
      return bad();
    }
    if (p === "/trial-session") {
      if (req.method !== "POST" || req.headers.get("x-mr3") !== "local")
        return bad();
      const email =
        (u.searchParams.has("qa") ? "lookout" : "scout") + "@mr3.invalid";
      const r = await fetch(base + "/api/v1.9.9-beta/player/getinfo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          password: process.env.TRIAL_PASS,
          sessionType: "launcher",
        }),
      });
      if (!r.ok) return new Response("Trial unavailable", { status: 503 });
      return Response.json(
        { token: (await r.json()).token },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (p === "/" || /^\/[\w.-]+\.(?:js|wasm|swf)$/.test(p)) {
      const f = Bun.file("site" + (p === "/" ? "/index.html" : p));
      if (await f.exists())
        return new Response(f, {
          headers: {
            "Cache-Control": "no-cache",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy":
              "default-src 'self'; connect-src 'self' ws://localhost:5303; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-ancestors http://localhost:5304",
          },
        });
    }
    // The release advertises an unversioned header URL, then falls back to
    // building the same empty tiles on a 404. The real data comes from getcells.
    if (p === "/api/bm/getnewmap")
      return Response.json({
        width: 500,
        height: 500,
        data: Array(250000).fill({ h: 0, t: 100 }),
      });
    const h = new Headers();
    for (const k of ["authorization", "content-type", "accept"])
      if (req.headers.has(k)) h.set(k, req.headers.get(k)!);
    const r = await fetch(base + p + u.search, {
      method: req.method,
      headers: h,
      body: req.method === "POST" ? await req.arrayBuffer() : undefined,
      redirect: "manual",
    });
    return new Response(r.body, {
      status: r.status,
      headers: {
        "content-type":
          r.headers.get("content-type") || "application/octet-stream",
        "cache-control": p.startsWith("/assets/")
          ? "private,max-age=7200"
          : "no-store",
      },
    });
  },
  websocket: {
    maxPayloadLength: 65536,
    open(ws) {
      const chat = createConnection({ host: "game", port: 5313 });
      ws.data.chat = chat;
      chat.on("data", (chunk) => {
        if (ws.sendBinary(chunk) < 0) chat.pause();
      });
      chat.once("close", () => ws.close());
      chat.once("error", () => ws.close());
    },
    drain(ws) {
      ws.data.chat?.resume();
    },
    message(ws, bytes) {
      const chat = ws.data.chat;
      if (!chat || chat.writableLength > 262144) return ws.close();
      chat.write(bytes);
    },
    close(ws) {
      ws.data.chat?.destroy();
    },
  },
  error() {
    return new Response("Starting local trial. Reload in a few seconds.", {
      status: 503,
    });
  },
});
