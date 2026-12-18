/**
 * Test browsers on the graphics cards, not the processor (17 Dec 2026).
 *
 * A headless Chromium on this WSL PC draws WebGL with SwiftShader, on the
 * processor: one browser showing the yard used most of the PC. Through
 * ANGLE's OpenGL back end and Mesa's d3d12 driver (WSL's /dev/dxg) it draws
 * on a real card instead, the same pictures at 60 frames a second for a
 * fraction of the processor (numbers in the PR that added this file,
 * tools/gpu-browser). ANGLE reaches Mesa only through WSLg's display
 * (WAYLAND_DISPLAY or DISPLAY); no window opens.
 *
 * WebKit's WebGL cannot be asked which card it uses (it says "Apple GPU"):
 * with the environment below its web process loads libd3d12.so (seen in
 * /proc/<pid>/maps), without it Mesa's llvmpipe.
 *
 * The PC has two NVIDIA cards (and the processor's own Radeon, which Mesa
 * picks when no card is named):
 *   - "5070": GPU 0, RTX 5070 Ti, 16 GB (Blender lock blender-lock-0)
 *   - "3070": GPU 1, RTX 3070, 8 GB (Blender lock blender-lock-1)
 * Mesa picks the card whose name contains MESA_D3D12_DEFAULT_ADAPTER_NAME.
 *
 * Use (a Node script; Node 26 runs this .ts file as it is):
 *   import { chromium } from "playwright";
 *   import { launchOnGpu } from "<repo>/web/e2e/support/gpuLaunch.ts";
 *   const { browser, card } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
 *
 * The card is picked by how many browsers already run on each (counted from
 * the browsers' own environment, so playwright-cli sessions and other
 * helpers' scripts count too), the 3070 first (owner, 18 Dec: the monitors
 * are on the 5070 Ti, and test browsers there made them lag): the 3070 takes
 * four browsers for each one on the 5070 Ti, it wins a tie, and a card a
 * Blender render holds comes last. BYMR_GPU=5070 / 3070 picks one; BYMR_GPU=0 keeps the old
 * processor drawing. With no /dev/dxg, or when the card is not reached (the
 * page's WebGL still reports SwiftShader or llvmpipe), it falls back to the
 * processor and says so once.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { Browser, BrowserType, LaunchOptions } from "@playwright/test";

export type GpuCard = "5070" | "3070";

interface CardInfo {
  readonly card: GpuCard;
  readonly index: 0 | 1;
  readonly label: string;
  /** Browsers it takes for each one on the other card (its share). */
  readonly weight: number;
}

/** The 3070 first: it wins a tie (owner, 18 Dec: the monitors are on the 5070 Ti). */
export const CARDS: readonly CardInfo[] = [
  { card: "3070", index: 1, label: "RTX 3070", weight: 4 },
  { card: "5070", index: 0, label: "RTX 5070 Ti", weight: 1 },
];

/** Chromium switches that move WebGL to Mesa's OpenGL (ANGLE's GL back end) and allow the card. */
export const GPU_CHROMIUM_ARGS: readonly string[] = ["--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu"];

/**
 * A switch Chromium ignores, naming the card on the browser's command line:
 * Chromium writes its process title over its environment, so /proc/<pid>/environ
 * cannot tell which card a Chromium uses, but its command line can.
 */
export const cardMark = (card: GpuCard): string => `--bymr-gpu=${card}`;

/** All the Chromium switches for a browser on `card`. */
export const gpuChromiumArgs = (card: GpuCard): string[] => [...GPU_CHROMIUM_ARGS, cardMark(card)];

/** WSLg's display socket: ANGLE opens Mesa's OpenGL through it (no window is shown). */
const WSLG_RUNTIME = "/mnt/wslg/runtime-dir";

/**
 * The environment that sends Mesa's OpenGL to one card. ANGLE reaches Mesa
 * only through a display (WAYLAND_DISPLAY or DISPLAY, WSLg's): with neither,
 * Chromium stays on SwiftShader. A shell without them (a cron job, a
 * launch option `env` without them) gets WSLg's Wayland socket.
 */
export const gpuEnv = (card: GpuCard, from: Record<string, string | undefined> = process.env): Record<string, string> => ({
  GALLIUM_DRIVER: "d3d12",
  MESA_D3D12_DEFAULT_ADAPTER_NAME: card,
  ...(from["WAYLAND_DISPLAY"] || from["DISPLAY"] || !existsSync(`${WSLG_RUNTIME}/wayland-0`)
    ? {}
    : { WAYLAND_DISPLAY: "wayland-0", XDG_RUNTIME_DIR: from["XDG_RUNTIME_DIR"] || WSLG_RUNTIME }),
});

const REPO = "/home/yujiesim/Coding/backyard-monsters-refitted";

/** False when this machine cannot reach a card from Linux (no WSL GPU device), or BYMR_GPU=0. */
export const gpuPossible = (): boolean => process.env["BYMR_GPU"] !== "0" && existsSync("/dev/dxg");

const lockHeld = (index: number): boolean => existsSync(`${REPO}/blender-lock-${index}`);

/**
 * How many browsers run on each card now: every Chromium main process (no
 * --type=) with a card's mark, and every WebKit browser whose environment
 * names a card (playwright-cli sessions and other helpers' scripts too).
 */
export const browsersPerCard = (): Record<GpuCard, number> => {
  const count: Record<GpuCard, number> = { "5070": 0, "3070": 0 };
  let pids: string[] = [];
  try {
    pids = readdirSync("/proc").filter((name) => /^\d+$/.test(name));
  } catch {
    return count;
  }
  for (const pid of pids) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (cmd.includes("--type=")) continue;
      const marked = /--bymr-gpu=(\d+)/.exec(cmd)?.[1];
      let name: string | undefined;
      if (marked && /chrom/.test(cmd)) name = marked;
      else if (/MiniBrowser/.test(cmd) && !/WebKit(Web|Network|GPU)Process/.test(cmd)) {
        // A WebKit browser: its UI process only (its web and network processes share its
        // environment, and so does the pw_run.sh shell that starts it, which stays alive:
        // counting that too made each WebKit browser count twice).
        const env = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
        if (env.includes("GALLIUM_DRIVER=d3d12"))
          name = env.find((line) => line.startsWith("MESA_D3D12_DEFAULT_ADAPTER_NAME="))?.split("=")[1];
      }
      const card = CARDS.find((one) => one.card === name);
      if (card) count[card.card] += 1;
    } catch {
      // Gone, or another user's: not ours to count.
    }
  }
  return count;
};

/**
 * The card for the next browser: BYMR_GPU if it names one, else the least
 * loaded by share ((browsers + 1) / weight), the 3070 on a tie, a card with a
 * Blender lock last. So up to four browsers go on the 3070 before one goes on
 * the 5070 Ti (same rule as tools/gpu-browser/playwright-cli).
 */
export const pickCard = (
  counts: Record<GpuCard, number> = browsersPerCard(),
  locked: (index: number) => boolean = lockHeld,
): GpuCard => {
  const asked = process.env["BYMR_GPU"];
  const named = CARDS.find((one) => one.card === asked);
  if (named) return named.card;
  const score = (one: CardInfo): number => (counts[one.card] + 1) / one.weight + (locked(one.index) ? 1000 : 0);
  return [...CARDS].sort((a, b) => score(a) - score(b))[0]!.card;
};

/** Launch options for a browser on `card`: the switches (Chromium only) and the environment added to `base`'s. */
export const gpuLaunchOptions = (
  base: LaunchOptions = {},
  card: GpuCard = pickCard(),
  engine: "chromium" | "webkit" | "firefox" = "chromium",
): LaunchOptions => {
  const env = { ...(base.env ?? process.env) };
  return {
    ...base,
    args: [...(base.args ?? []), ...(engine === "chromium" ? gpuChromiumArgs(card) : [])],
    env: { ...env, ...gpuEnv(card, env) },
  };
};

/** What the browser's WebGL draws on, as the page sees it. */
export const rendererOf = async (browser: Browser): Promise<string> => {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      if (!gl) return "no webgl";
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    });
  } finally {
    await page.close();
  }
};

/** True when a renderer string is the processor's (SwiftShader, llvmpipe, softpipe). */
export const onProcessor = (renderer: string): boolean => /swiftshader|llvmpipe|softpipe|software/i.test(renderer);

let warned = false;
const warnOnce = (why: string): void => {
  if (warned) return;
  warned = true;
  console.warn(`[gpuLaunch] ${why}: this browser draws on the processor (slower, heavier on the PC).`);
};

export interface GpuBrowser {
  readonly browser: Browser;
  /** The card it draws on, or null when it fell back to the processor. */
  readonly card: GpuCard | null;
  readonly renderer: string;
}

/**
 * Launches `type` on a card (see the file's header), checking the page's
 * WebGL really is the card's; else the processor's browser, as before.
 */
export const launchOnGpu = async (
  type: BrowserType,
  base: LaunchOptions = {},
  card?: GpuCard,
): Promise<GpuBrowser> => {
  const engine = type.name() as "chromium" | "webkit" | "firefox";
  if (gpuPossible()) {
    const chosen = card ?? pickCard();
    try {
      const browser = await type.launch(gpuLaunchOptions(base, chosen, engine));
      const renderer = await rendererOf(browser);
      if (!onProcessor(renderer) && renderer !== "no webgl") return { browser, card: chosen, renderer };
      await browser.close();
      warnOnce(`the ${chosen} card was not reached (WebGL: ${renderer})`);
    } catch (error) {
      warnOnce(`the GPU browser did not start (${String(error).split("\n")[0]})`);
    }
  } else if (process.env["BYMR_GPU"] !== "0") {
    warnOnce("no /dev/dxg (no WSL graphics card here)");
  }
  const browser = await type.launch(base);
  return { browser, card: null, renderer: await rendererOf(browser).catch(() => "unknown") };
};
