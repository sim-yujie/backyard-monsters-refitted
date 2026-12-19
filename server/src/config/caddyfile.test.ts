import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { CLOUDFLARE_RANGES } from "./ProxyConfig.js";
import { PAGE_PICTURE_FOLDERS } from "../utils/pagePictures.js";
import {
  HEALTH_PATH,
  KEEP_ALIVE_MS,
  SHUTDOWN_DEADLINE_MS,
  SHUTDOWN_GRACE_MS,
  SHUTDOWN_QUIET_MS,
} from "../utils/gracefulShutdown.js";

/**
 * The front door (deploy/Caddyfile) and the game server must agree on who
 * Cloudflare is, and Caddy must hand on the player's address the safe way.
 * Caddy's own behaviour (the header believed only from Cloudflare's ranges)
 * was checked on the caddy:2.10.2-alpine image when this was written; these
 * tests keep the file from drifting.
 */

const caddyfile = readFileSync(new URL("../../deploy/Caddyfile", import.meta.url), "utf8");
const compose = readFileSync(new URL("../../docker-compose.prod.yml", import.meta.url), "utf8");

/** The Caddyfile without its comments. */
const directives = caddyfile
  .split("\n")
  .map((line) => line.replace(/#.*$/, "").trim())
  .filter(Boolean);

/** The site block that starts with `address {`, up to its closing brace at the left margin. */
const siteBlock = (address: string): string => {
  const start = caddyfile.indexOf(`\n${address} {`);
  expect(start).toBeGreaterThan(-1);
  return caddyfile.slice(start, caddyfile.indexOf("\n}", start));
};

describe("deploy/Caddyfile", () => {
  test("trusts exactly Cloudflare's ranges from ProxyConfig.ts", () => {
    const line = directives.find((text) => text.startsWith("trusted_proxies static "));
    expect(line).toBeDefined();
    expect(line!.split(/\s+/).slice(2)).toEqual(CLOUDFLARE_RANGES);
  });

  test("reads the player's address only from CF-Connecting-IP", () => {
    expect(directives).toContain("client_ip_headers CF-Connecting-IP");
  });

  test("hands on {client_ip}, never the visitor's own header or {remote_host}", () => {
    const handedOn = directives.filter((text) => text.startsWith("header_up CF-Connecting-IP"));
    expect(handedOn.length).toBe(3); // chat, API, art
    for (const text of handedOn) expect(text).toBe("header_up CF-Connecting-IP {client_ip}");
    expect(caddyfile).not.toContain("{remote_host}");
  });

  test("the art name serves only the art folders: the game's three and the page's pictures", () => {
    const cdn = siteBlock("{$CDN_DOMAIN}");
    const folders = ["assets", "gamestage", "templates", ...PAGE_PICTURE_FOLDERS];
    expect(cdn).toContain(`@art path ${folders.map((folder) => `/${folder}/*`).join(" ")}\n`);
    expect(cdn).not.toContain("/fonts/");
    expect(cdn).toContain("handle @art {");
    expect(cdn).toContain("respond 404");
    expect(cdn).not.toContain("web:3010");
    expect(cdn.match(/reverse_proxy/g)?.length).toBe(1);
  });

  test("Caddy is given CDN_DOMAIN, and refuses to start without it", () => {
    expect(compose).toContain("CDN_DOMAIN: ${CDN_DOMAIN:?CDN_DOMAIN is not set in production.env}");
  });

  test("Caddy closes an idle connection to the game server before the server would (B10-24)", () => {
    // Every reverse_proxy to the game API (API and art names) sets its keep-alive.
    const toApi = caddyfile.split("reverse_proxy web:3001").length - 1;
    const keepalives = directives.filter((text) => text.startsWith("keepalive "));
    expect(toApi).toBe(2);
    expect(keepalives.length).toBe(toApi);
    for (const text of keepalives) {
      const seconds = Number(/^keepalive (\d+)s$/.exec(text)?.[1]);
      expect(seconds * 1000).toBeLessThan(KEEP_ALIVE_MS);
    }
    // Still true if a release forgets to reload Caddy: its default is 2 minutes.
    expect(120_000).toBeLessThan(KEEP_ALIVE_MS);
  });

  test("Caddy asks the game server's health every second, so a stopping server gets nothing new within its quiet time", () => {
    const toApi = caddyfile.split("reverse_proxy web:3001").length - 1;
    expect(directives.filter((text) => text === `health_uri ${HEALTH_PATH}`).length).toBe(toApi);
    const intervals = directives.filter((text) => text.startsWith("health_interval "));
    expect(intervals.length).toBe(toApi);
    for (const text of intervals) {
      const seconds = Number(/^health_interval (\d+)s$/.exec(text)?.[1]);
      // A check, its answer and Caddy's switch, with time to spare.
      expect(seconds * 1000 * 2).toBeLessThanOrEqual(SHUTDOWN_QUIET_MS);
    }
  });
});

describe("docker-compose.prod.yml's stop for the game server (B10-24)", () => {
  test("Docker waits past the server's own exit deadline, with seconds to spare, and the deadline past the grace", () => {
    const grace = /stop_grace_period: (\d+)s/.exec(compose)?.[1];
    expect(grace).toBeDefined();
    expect(SHUTDOWN_DEADLINE_MS + 5_000).toBeLessThanOrEqual(Number(grace) * 1000);
    expect(SHUTDOWN_GRACE_MS).toBeLessThan(SHUTDOWN_DEADLINE_MS);
  });

  test("a request held by Caddy through a stop at its deadline still has time for the new server to start", () => {
    // The hold of each proxy to the game API (API and art names): the first lb_try_duration after it.
    const holds = caddyfile
      .split("reverse_proxy web:3001")
      .slice(1)
      .map((after) => Number(/lb_try_duration (\d+)s/.exec(after)?.[1]));
    expect(holds.length).toBe(2);
    for (const held of holds) {
      // The worst stop (24 s) and the live gap before beta 10 (up to 24 s: migrations and the start) fit inside it.
      expect(SHUTDOWN_DEADLINE_MS + 24_000).toBeLessThanOrEqual(held * 1000);
    }
  });
});
