import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ART_FOLDERS, PAGE_ART_FOLDERS, pageArtBuiltUrl } from "./artFolders";
import { artBase, artUrl, joinArtUrl } from "./artUrl";

const CDN = "https://cdn.example.test";

describe("artBase (VITE_ART_URL)", () => {
  it("is empty when unset or blank, so nothing moves", () => {
    for (const raw of [undefined, "", "   "]) expect(artBase(raw)).toBe("");
  });

  it("drops trailing slashes and spaces", () => {
    expect(artBase(`${CDN}/`)).toBe(CDN);
    expect(artBase(` ${CDN}// `)).toBe(CDN);
    expect(artBase("http://127.0.0.1:3411")).toBe("http://127.0.0.1:3411");
  });

  it("ignores a value that is not a whole http(s) address, rather than breaking every picture", () => {
    for (const raw of ["cdn.example.test", "/cdn", "ftp://cdn.example.test", "https://"])
      expect(artBase(raw)).toBe("");
  });
});

describe("joinArtUrl", () => {
  it("leaves every path as it is with no base (today's behaviour)", () => {
    for (const path of [
      "/assets/buildings/flinger/top.1.png",
      "/gamestage/assets/english.json",
      "/templates/x.html",
    ]) {
      expect(joinArtUrl("", path)).toBe(path);
    }
  });

  it("puts the server's art folders on the base", () => {
    expect(joinArtUrl(CDN, "/assets/buildings/flinger/top.1.png")).toBe(
      `${CDN}/assets/buildings/flinger/top.1.png`,
    );
    expect(joinArtUrl(CDN, "/gamestage/assets/english.json")).toBe(
      `${CDN}/gamestage/assets/english.json`,
    );
    expect(joinArtUrl(CDN, "/templates/x.html")).toBe(`${CDN}/templates/x.html`);
    expect(joinArtUrl(CDN, "/assets/monsters/C1.png?v=3")).toBe(
      `${CDN}/assets/monsters/C1.png?v=3`,
    );
  });

  it("puts the page's own picture folders on the base too (Vercel request cut)", () => {
    for (const path of [
      "/portraits/C1.webp",
      "/tribes/kozu-256.png",
      "/ui/icons/gold-24.webp",
      "/avatars/owl-64.webp",
      "/status-icons/burn.webp",
      "/whats-new/beta11-yard.webp",
    ]) {
      expect(joinArtUrl(CDN, path)).toBe(`${CDN}${path}`);
    }
  });

  it("leaves whole addresses, data and blob pictures, fonts and the page itself alone", () => {
    for (const path of [
      "https://other.example/assets/x.png",
      `${CDN}/assets/x.png`,
      `${CDN}/ui/x.webp`,
      "//cdn.example.test/assets/x.png",
      "data:image/png;base64,AAAA",
      "blob:https://play.example/1234",
      "/fonts/nunito/nunito-latin.woff2",
      "/",
      "/static/index-abc.js",
      "/uix/y.png",
      "/ui",
      "ui/x.png",
      "/assetsx/y.png",
      "/api/v1/player/account",
      "assets/x.png",
    ]) {
      expect(joinArtUrl(CDN, path)).toBe(path);
    }
  });

  it("changes nothing the second time", () => {
    const once = joinArtUrl(CDN, "/assets/x.png");
    expect(joinArtUrl(CDN, once)).toBe(once);
  });
});

describe("the page's picture folders (PAGE_ART_FOLDERS)", () => {
  const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));

  it("are every folder of web/public but fonts, so a new folder is not forgotten", () => {
    const folders = readdirSync(PUBLIC, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => name !== "fonts")
      .sort();
    expect([...PAGE_ART_FOLDERS].sort()).toEqual(folders);
  });

  it("are the folders the game server serves for the art name (server/src/utils/pagePictures.ts)", () => {
    const server = readFileSync(fileURLToPath(new URL("../../server/src/utils/pagePictures.ts", import.meta.url)), "utf8");
    const list = server.match(/PAGE_PICTURE_FOLDERS = \[([^\]]*)\]/)?.[1] ?? "";
    expect([...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort()).toEqual([...PAGE_ART_FOLDERS].sort());
  });

  it("are passed through the art name by Caddy (server/deploy/Caddyfile)", () => {
    const caddy = readFileSync(fileURLToPath(new URL("../../server/deploy/Caddyfile", import.meta.url)), "utf8");
    const matcher = caddy.match(/@art path ([^\n]+)/)?.[1]?.trim().split(/\s+/) ?? [];
    expect(matcher.sort()).toEqual(ART_FOLDERS.map((folder) => `/${folder}/*`).sort());
  });
});

describe("pageArtBuiltUrl (CSS url() in the build)", () => {
  it("sends the page's pictures to the art name", () => {
    expect(pageArtBuiltUrl(CDN, "ui/skin/scrap/frame.webp")).toBe(`${CDN}/ui/skin/scrap/frame.webp`);
    expect(pageArtBuiltUrl(CDN, "/friends/wish-mark.webp")).toBe(`${CDN}/friends/wish-mark.webp`);
  });

  it("leaves fonts, other files and every file without a base to Vite", () => {
    expect(pageArtBuiltUrl(CDN, "fonts/nunito/nunito-latin.woff2")).toBeUndefined();
    expect(pageArtBuiltUrl(CDN, "favicon.ico")).toBeUndefined();
    expect(pageArtBuiltUrl("", "ui/skin/scrap/frame.webp")).toBeUndefined();
  });

  it("is what the build uses for its public files", () => {
    const viteConfig = readFileSync(fileURLToPath(new URL("../vite.config.ts", import.meta.url)), "utf8");
    expect(viteConfig).toMatch(/renderBuiltUrl: \(filename, \{ type \}\) => \(type === "public" \? pageArtBuiltUrl\(art, filename\)/);
  });
});

describe("artUrl in a build without VITE_ART_URL", () => {
  it("returns the same root-relative paths as before", () => {
    expect(artUrl("/assets/buildings/flinger/top.1.png")).toBe(
      "/assets/buildings/flinger/top.1.png",
    );
    expect(artUrl("/ui/icons/gold-24.webp")).toBe("/ui/icons/gold-24.webp");
  });
});

describe("artUrl in a build with VITE_ART_URL", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async (value: string) => {
    vi.stubEnv("VITE_ART_URL", value);
    vi.resetModules();
    return { art: await import("./artUrl"), retry: await import("./game/yard/retryLoad") };
  };

  it("asks the art name, and maps back to the path", async () => {
    const { art } = await load(`${CDN}/`);
    expect(art.artUrl("/assets/x.png")).toBe(`${CDN}/assets/x.png`);
    expect(art.artUrl("/portraits/C1.png")).toBe(`${CDN}/portraits/C1.png`);
    expect(art.artUrl("/fonts/a.woff2")).toBe("/fonts/a.woff2");
    expect(art.artPath(`${CDN}/ui/x.webp`)).toBe("/ui/x.webp");
    expect(art.isArtOrigin(CDN)).toBe(true);
    expect(art.isArtOrigin("https://play.example.test")).toBe(false);
    expect(art.artPath(`${CDN}/assets/x.png`)).toBe("/assets/x.png");
    expect(art.artPath("/assets/x.png")).toBe("/assets/x.png");
  });

  it("still versions building pictures (BUILDING_ART_VERSION)", async () => {
    const { art, retry } = await load(CDN);
    const url = art.artUrl("/assets/buildings/flinger/top.1.png");
    expect(retry.versionedArt(url)).toBe(`${url}?v=${retry.BUILDING_ART_VERSION}`);
    expect(retry.versionedArt(art.artUrl("/assets/monsters/C1.png"))).toBe(
      `${CDN}/assets/monsters/C1.png`,
    );
  });
});

/**
 * Every piece of art in an art folder (the server's `/assets`, `/gamestage`,
 * `/templates` and the page's own picture folders, `ART_FOLDERS`) must be
 * asked for through `artUrl()`, or it keeps going through Vercel once
 * VITE_ART_URL is set. A path counts as wrapped when `artUrl(` comes right
 * before its opening quote (line breaks allowed). The page's pictures are
 * often written `${import.meta.env.BASE_URL}ui/...`, so every use of
 * `import.meta.env.BASE_URL` must sit right inside `artUrl(\`${` too.
 * Comments are skipped, and so is a line marked `// art path, not fetched`
 * (a path compared or stored, never asked for) or `// the page itself, not
 * art` (the page's own address, e.g. the update check).
 */
describe("no art path outside artUrl()", () => {
  const SRC = fileURLToPath(new URL(".", import.meta.url));
  const ART_STRING = new RegExp(`["'\`]/(?:${ART_FOLDERS.join("|")})/|import\\.meta\\.env\\.BASE_URL`, "g");
  const WRAPPED = /artUrl\(\s*(?:`\$\{\s*)?$/;

  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) &&
        !/\.test\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith(".d.ts")
        ? [path]
        : [];
    });

  it("finds none", () => {
    const bare: string[] = [];
    for (const file of sources(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(ART_STRING)) {
        const at = match.index;
        const lineStart = text.lastIndexOf("\n", at) + 1;
        const line = text.slice(
          lineStart,
          text.indexOf("\n", at) === -1 ? undefined : text.indexOf("\n", at),
        );
        const head = line.trimStart();
        if (head.startsWith("*") || head.startsWith("//") || head.startsWith("/*")) continue;
        if (line.includes("// art path, not fetched") || line.includes("// the page itself, not art")) continue;
        if (WRAPPED.test(text.slice(Math.max(0, at - 200), at))) continue;
        bare.push(
          `${relative(SRC, file)}:${text.slice(0, at).split("\n").length}: ${head.slice(0, 100)}`,
        );
      }
    }
    expect(bare).toEqual([]);
  });
});
