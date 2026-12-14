import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { request, type Page, type TestInfo } from "@playwright/test";
import { settings } from "./settings";

/**
 * Plays Bob's guided start the way a new player does: by what Bob asks, never
 * by fixed screen positions, so it keeps working when a step's look or place
 * changes. Each turn it reads where the guide stands (the server's macro step
 * and the micro step on screen, `data-guide-step` / `data-guide-view` on the
 * guide layer, set by game/yard/plugins/guidedStart.ts and
 * game/attack/plugins/practice.ts) and what Bob shows, does the one thing he
 * asks, then waits for the screen to answer.
 *
 * What Bob can ask, in the order it is looked for:
 *  1. a button in his bubble (Next, Finish, Home, ...), or the button his
 *     line sits above in the practice attack's end panel (Return Home on a
 *     win, Try again on a loss): tap it;
 *  2. place a building: tap the grass, then Build here (touch), or move the
 *     carried building over the grass and click (mouse);
 *  3. a hole in his spotlight (the dock button, Collect all, a building, the
 *     camp, Attack, Fill all, the drop box): tap the middle of the hole;
 *  4. nothing (the staged raid, the Pokeys fighting): wait;
 *  5. no Bob at all: a window he sent the player to (Goals) or a pop-up is
 *     open; claim what it offers, else close it.
 */

/** What the guide shows now. */
export interface GuideScreen {
  /** The server's macro step (`welcome` ... `protection`), or `done`, `none`, `null` before the yard. */
  readonly step: string | null;
  /** The micro step on screen, e.g. `build-sniper:place:true`, `practice:drop`. */
  readonly view: string | null;
  readonly text: string | null;
  readonly bob: Box | null;
  readonly ring: Box | null;
  readonly buttons: readonly { label: string; box: Box }[];
  readonly buildHere: Box | null;
  readonly width: number;
  readonly height: number;
  /**
   * A menu or window is still sliding (a CSS animation or transition with an
   * end is running; Bob's endless bob and pulse do not count).
   */
  readonly moving: boolean;
  /**
   * A tap at the ring's middle would reach what is under the hole, not Bob's
   * dimming pane: false while the ring has not caught up with a hole that
   * moved (the More menu opening), when such a tap would only shut the menu.
   */
  readonly ringClear: boolean;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Longer limits for the steps that play out on their own, seconds. */
const STEP_LIMITS: Readonly<Record<string, number>> = {
  // Map, camp, army, drop and the whole fight.
  attack: 300,
  // The staged raid on the yard.
  raid: 150,
};

const PASSWORD = "Tutorial-walk-1";

/** Signs a brand-new account up over the API, as the welcome screen does. `zz_` marks a test account. */
export const signUp = async (tag: string): Promise<{ email: string; username: string }> => {
  const api = await request.newContext({ baseURL: settings.serverUrl });
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const digits = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
      const username = `zz_tut${digits}`;
      const email = `${username}.${tag}@tutorial-walk.test`;
      const response = await api.post(`/api/${settings.apiVersion}/player/register`, {
        form: { username, email, password: PASSWORD, termsAccepted: "true", sandboxStart: "false" },
      });
      if (response.ok()) return { email, username };
      const text = await response.text();
      if (/usernameTaken|emailTaken/.test(text)) continue;
      // Three sign-ups a minute outside production (registerLimiter).
      if (response.status() === 429) {
        await new Promise((done) => setTimeout(done, 21_000));
        continue;
      }
      throw new Error(`Sign-up failed: HTTP ${response.status()} ${text.slice(0, 300)}`);
    }
    throw new Error("Sign-up failed: rate limited or every name taken.");
  } finally {
    await api.dispose();
  }
};

/** A game session for the account, as `bymr.session` holds it (web/src/api/auth.ts). */
export const signIn = async (email: string): Promise<Record<string, unknown>> => {
  const api = await request.newContext({ baseURL: settings.serverUrl });
  try {
    const response = await api.post(`/api/${settings.apiVersion}/player/getinfo`, {
      form: { email, password: PASSWORD, sessionType: "game" },
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok() || typeof body["token"] !== "string" || typeof body["userId"] !== "number")
      throw new Error(`Sign-in for ${email} failed: HTTP ${response.status()}`);
    return {
      token: body["token"],
      userId: body["userId"],
      username: body["username"] ?? null,
      picSquare: body["pic_square"] ?? null,
      sessionType: "game",
    };
  } finally {
    await api.dispose();
  }
};

/** Reads the guide layer and Bob's bubble. Runs in the page. */
const readScreen = (): GuideScreen => {
  const box = (el: Element | null): Box | null => {
    if (!el || el.closest("[hidden]")) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const layer = document.querySelector<HTMLElement>(".overlay__layer--guide");
  const bubble = [...document.querySelectorAll(".guide-bob")].find((one) => box(one) !== null) ?? null;
  const ring = [...document.querySelectorAll(".guide-spotlight__ring")].map(box).find(Boolean) ?? null;
  const usable = (all: Iterable<HTMLButtonElement>) =>
    [...all]
      .filter((button) => !button.disabled && !/^Skip/.test((button.textContent ?? "").trim()))
      .map((button) => ({ label: (button.textContent ?? "").trim(), box: box(button) }))
      .filter((one): one is { label: string; box: Box } => one.box !== null);
  // The practice attack's end panel (patch 11.7): Bob's line sits in the
  // panel's button row (`attack-end__bob`), above its guided button, Return
  // Home on a win or Try again on a loss (the panel's primary return button,
  // enabled once the result is saved).
  const endRow = bubble
    ? null
    : ([...document.querySelectorAll(".attack-end--guided .attack-end__bob")].find((one) => box(one) !== null) ?? null);
  const bob = bubble ?? endRow;
  const buttons = bubble
    ? usable(bubble.querySelectorAll("button"))
    : endRow
      ? usable(
          (endRow.closest(".attack-end--guided") ?? document).querySelectorAll<HTMLButtonElement>(
            ".attack-end__actions--guided button.attack-end__return",
          ),
        )
      : [];
  return {
    step: layer?.dataset["guideStep"] ?? null,
    view: layer?.dataset["guideView"] ?? null,
    text: bubble
      ? (bubble.querySelector(".guide-bob__text")?.textContent?.trim() ?? "")
      : endRow
        ? (endRow.querySelector(".attack-end__bob-text")?.textContent?.trim() ?? "")
        : null,
    bob: box(bob),
    ring,
    buttons,
    buildHere: box(document.querySelector('[data-tut="build-here"]')),
    width: innerWidth,
    height: innerHeight,
    moving: document
      .getAnimations()
      .some((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity),
    ringClear:
      ring === null ||
      !document
        .elementFromPoint(
          Math.min(innerWidth - 2, Math.max(2, ring.x + ring.w / 2)),
          Math.min(innerHeight - 2, Math.max(2, ring.y + ring.h / 2)),
        )
        ?.closest(".guide-spotlight__pane"),
  };
};

/** One line that changes whenever the screen asks for something new. */
const signature = (s: GuideScreen): string =>
  JSON.stringify([
    s.step,
    s.view,
    s.text,
    s.buttons.map((b) => b.label),
    s.ring && [Math.round(s.ring.x / 8), Math.round(s.ring.y / 8)],
    s.buildHere !== null,
  ]);

/** Grass spots to place on, as fractions of the screen, tried in turn. */
const GRASS = [
  [0.22, 0.6],
  [0.78, 0.38],
  [0.2, 0.42],
  [0.8, 0.62],
  [0.5, 0.3],
  [0.35, 0.7],
  [0.62, 0.55],
  [0.4, 0.45],
  [0.7, 0.72],
  [0.3, 0.3],
] as const;

export interface WalkResult {
  /** Each macro step in the order seen, with the seconds it took. */
  /** Taps: how many the walk made in the step (a step that needs many is hard for players too). */
  readonly steps: { step: string; seconds: number; taps: number }[];
  readonly seconds: number;
  readonly shots: string;
  readonly pageErrors: string[];
}

/**
 * Walks the guide from where it stands to `done`. Throws naming the step that
 * did not move on within its limit, with Bob's line, after saving a picture.
 */
export const walkGuide = async (
  page: Page,
  testInfo: TestInfo,
  touch: boolean,
  shotsDir: string,
): Promise<WalkResult> => {
  // This run's pictures only.
  rmSync(shotsDir, { recursive: true, force: true });
  mkdirSync(shotsDir, { recursive: true });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message.slice(0, 300)));

  const started = Date.now();
  const steps: { step: string; seconds: number; taps: number }[] = [];
  let taps = 0;
  let shot = 0;
  const snap = async (name: string): Promise<string> => {
    shot += 1;
    const file = join(shotsDir, `${String(shot).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png`);
    await page.screenshot({ path: file }).catch(() => undefined);
    return file;
  };
  const tap = async (x: number, y: number): Promise<void> => {
    taps += 1;
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const centre = (b: Box, s: GuideScreen): [number, number] => [
    Math.min(s.width - 2, Math.max(2, b.x + b.w / 2)),
    Math.min(s.height - 2, Math.max(2, b.y + b.h / 2)),
  ];
  const read = async (): Promise<GuideScreen | null> => page.evaluate(readScreen).catch(() => null);
  /** Waits until the screen asks for something else (its signature changes), up to `ms`. */
  const changed = async (before: string, ms: number): Promise<void> => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      await page.waitForTimeout(250);
      const now = await read();
      if (now && signature(now) !== before) return;
    }
  };

  /**
   * The screen once two reads in a row agree and nothing is sliding (at most
   * ~3 s: a fight's screen never holds still).
   */
  const settled = async (start: GuideScreen): Promise<GuideScreen> => {
    let current = start;
    for (let i = 0; i < 12; i += 1) {
      await page.waitForTimeout(250);
      const next = await read();
      if (!next) continue;
      if (!next.moving && signature(next) === signature(current)) return next;
      current = next;
    }
    return current;
  };

  let step = "";
  let stepSince = Date.now();
  let lastSig = "";
  let sameTurns = 0;
  let placeTry = 0;
  let noBob = 0;

  for (;;) {
    const first = await read();
    if (!first) {
      await page.waitForTimeout(500);
      continue;
    }
    // Act only on a screen that holds still, as a player would: while the
    // More menu flies out, Bob's ring already sits on Goals but the button
    // under it is still More, so a tap then closes the menu (16 to 52 taps on
    // an upright phone, lead 14 Dec 2026; on a sideways phone it opened Layout).
    const s = await settled(first);
    const now = s.step ?? "loading";
    if (now !== step) {
      if (step) steps.push({ step, seconds: Math.round((Date.now() - stepSince) / 100) / 10, taps });
      taps = 0;
      step = now;
      stepSince = Date.now();
    }
    if (now === "done") {
      await snap("done");
      break;
    }
    const sig = signature(s);
    if (sig !== lastSig) {
      lastSig = sig;
      sameTurns = 0;
      await snap(`${now}-${s.view ?? ""}`);
    } else sameTurns += 1;

    const limit = (STEP_LIMITS[now] ?? settings.stepLimit) * 1000;
    if (Date.now() - stepSince > limit) {
      const file = await snap(`STUCK-${now}`);
      await testInfo.attach(`stuck at ${now}`, { path: file, contentType: "image/png" });
      throw new Error(
        `Tutorial stuck at step "${now}" (screen "${s.view ?? "?"}") for ${Math.round(limit / 1000)} s on ` +
          `${testInfo.project.name}. Bob says: ${JSON.stringify(s.text)}; his buttons: ` +
          `${JSON.stringify(s.buttons.map((b) => b.label))}; spotlight: ${s.ring ? "yes" : "no"}. ` +
          `Picture: ${file}` +
          (pageErrors.length ? `. Page errors: ${pageErrors.slice(-3).join(" | ")}` : ""),
      );
    }

    // 5. No Bob: a window he sent the player to, a pop-up, or the scene loading.
    if (s.text === null) {
      noBob += 1;
      // Bob stands aside for Goals: shut it once it is fully open. Anything
      // else gets longer, so a scene still loading is not mistaken for a pop-up.
      if (noBob >= (s.view === "aside" ? 2 : 8)) await clearWindow(page, tap);
      await changed(sig, 1500);
      continue;
    }
    noBob = 0;

    // Repeat an action only when the screen did not answer the last one.
    const act = sameTurns % 3 === 0;

    // 1. A button in Bob's bubble.
    const button = s.buttons[0];
    if (button && act) {
      await tap(...centre(button.box, s));
      await changed(sig, 4000);
      continue;
    }

    // 2. Placing a building.
    if (/:place:/.test(s.view ?? "") && act) {
      const free = GRASS.filter(
        ([fx, fy]) =>
          !s.bob ||
          !(
            s.width * fx > s.bob.x - 10 &&
            s.width * fx < s.bob.x + s.bob.w + 10 &&
            s.height * fy > s.bob.y - 10 &&
            s.height * fy < s.bob.y + s.bob.h + 10
          ),
      );
      const [fx, fy] = free[placeTry % free.length] ?? GRASS[0];
      placeTry += 1;
      const x = s.width * fx;
      const y = s.height * fy;
      if (s.buildHere) {
        // A touch moves the carried building to the spot; Build here puts it down.
        await tap(x, y);
        const moved = await read();
        const here = moved?.buildHere ?? s.buildHere;
        await tap(...centre(here, s));
      } else {
        // The carried building follows the mouse; a click puts it down.
        await page.mouse.move(x - 20, y - 10);
        await page.mouse.move(x, y, { steps: 5 });
        await page.mouse.click(x, y);
      }
      await changed(sig, 4000);
      continue;
    }

    // 3. The hole in the spotlight, once the ring sits over it.
    if (s.ring && !s.ringClear) {
      await changed(sig, 1000);
      continue;
    }
    if (s.ring && act && !/^raid/.test(s.view ?? "")) {
      await tap(...centre(s.ring, s));
      await changed(sig, 4000);
      continue;
    }

    // 4. Nothing to do: the raid or the fight plays out.
    await changed(sig, 2000);
  }

  const seconds = Math.round((Date.now() - started) / 1000);
  return { steps, seconds, shots: shotsDir, pageErrors };
};

/**
 * Shuts the top window Bob is waiting behind (Goals, a pop-up): its close
 * button, else a button that ends it (OK, Continue, Claim).
 */
const clearWindow = async (page: Page, tap: (x: number, y: number) => Promise<void>): Promise<void> => {
  const centres = (selector: string, label?: RegExp) =>
    page
      .$$eval(
        selector,
        (all, source) => {
          const re = source ? new RegExp(source, "i") : null;
          return all
            .filter((el) => {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || (el as HTMLButtonElement).disabled) return false;
              return !re || re.test((el.textContent ?? "").trim());
            })
            .map((el) => {
              const r = el.getBoundingClientRect();
              return [r.left + r.width / 2, r.top + r.height / 2] as [number, number];
            });
        },
        label?.source,
      )
      .catch(() => [] as [number, number][]);
  // A window's close button, or the Layout planner's (a stray tap on the dock can open it).
  const close = (await centres('button[aria-label^="Close"], button[aria-label="Leave planner"]')).at(-1);
  if (close) return tap(...close);
  const end = (await centres("button", /^(OK|Okay|Continue|Got it|Claim|Collect|Close)\b/))[0];
  if (end) return tap(...end);
};
