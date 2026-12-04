import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { send, setAuthToken } from "./http";

let urls: string[] = [];

beforeEach(() => {
  urls = [];
  vi.stubGlobal("fetch", (url: string) => {
    urls.push(url);
    return Promise.resolve(
      new Response(JSON.stringify({ error: 0 }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthToken(null);
});

// The page build id is cached once found, so the no-build cases run first.
describe("send builds one query string", () => {
  it("leaves a path with a query alone when the page has no build id", async () => {
    await send("GET", "/api/:apiVersion/territory?type=conquest");
    expect(urls[0]).toMatch(/territory\?type=conquest$/);
  });

  it("with a build id: one ? for a plain path, & for a path that has a query, & after options.query", async () => {
    vi.stubGlobal("document", {
      querySelectorAll: () => [{ getAttribute: () => "/static/index-Dw-Ftcm7.js" }],
    });
    await send("GET", "/api/:apiVersion/maintenance");
    await send("GET", "/api/:apiVersion/territory?type=conquest");
    await send("GET", "/api/:apiVersion/territory?type=conquest", { query: { page: "2" } });
    await send("GET", "/api/:apiVersion/list", { query: { page: "2" } });
    expect(urls[0]).toMatch(/maintenance\?pb=Dw-Ftcm7$/);
    expect(urls[1]).toMatch(/territory\?type=conquest&pb=Dw-Ftcm7$/);
    expect(urls[2]).toMatch(/territory\?type=conquest&page=2&pb=Dw-Ftcm7$/);
    expect(urls[3]).toMatch(/list\?page=2&pb=Dw-Ftcm7$/);
    for (const u of urls) expect(u.split("?")).toHaveLength(2);
  });
});
