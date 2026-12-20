import { expect, test, type Page } from "@playwright/test";
import type { Profile } from "./profiles";

/**
 * The attack strip keeps still while the attack runs (live bug #114, 20 Dec
 * 2026): on a 360 px Android phone Retreat jumped between the end of the top
 * row and a row of its own as the clock and the damage ticked ("51%" fitted,
 * "52%" did not: Titan One's digits are not all one width), and on an iPad
 * on its side the loot growing to six figures pushed Bob's "?" onto a second
 * row, moving Retreat with it.
 *
 * On the real attack screen (`openAttack`), the readouts are written by hand
 * at their narrowest (a dash clock, 0%, no loot) and at their widest (100%,
 * four of "+999.9K" or "+999,999", the retreat grace "Retreating 1:45"),
 * with the game's own writes held off meanwhile, and Retreat and the speed
 * switch must sit in the same place every time, whole on the screen. On a
 * phone no loot figure may run into the next icon or out of the tray. A phone upright is
 * checked at 360 x 667 too, the screen in the report.
 */

const TOLERANCE = 1;

interface Readouts {
  readonly clock: string;
  readonly damage: string;
  readonly loot: readonly string[];
}

interface StripFacts {
  readonly retreat: string | null;
  readonly speed: string | null;
  readonly offScreen: string[];
  readonly lootOver: string[];
}

/** In the page: writes the readouts and holds them, then measures. */
const pinAndMeasure = (args: { readouts: Readouts; tolerance: number }): StripFacts => {
  const proto = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
  const pin = (el: Element | null, text: string): void => {
    if (!el || !proto?.set || !proto.get) return;
    delete (el as unknown as Record<string, unknown>)["textContent"];
    proto.set.call(el, text);
    const get = proto.get;
    Object.defineProperty(el, "textContent", {
      configurable: true,
      get(this: Node) {
        return get.call(this);
      },
      set() {},
    });
  };
  const clock = document.querySelector(".attack-strip__clock");
  pin(clock, args.readouts.clock);
  clock?.classList.toggle("attack-strip__clock--grace", args.readouts.clock.startsWith("Retreating"));
  pin(document.querySelector(".attack-strip__damage-value"), args.readouts.damage);
  document
    .querySelectorAll(".attack-strip__loot .res-amount__value")
    .forEach((value, index) => pin(value, args.readouts.loot[index] ?? "0"));

  const box = (el: Element | null): DOMRect | null => {
    const rect = el?.getBoundingClientRect();
    return rect && rect.width > 0 ? rect : null;
  };
  const where = (rect: DOMRect | null): string | null =>
    rect ? `${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}` : null;
  const retreat = box(document.querySelector(".attack-strip__retreat:not([hidden])"));
  const speed = box(document.querySelector(".attack-strip__speed"));
  const offScreen: string[] = [];
  for (const [name, rect] of [
    ["Retreat", retreat],
    ["the speed switch", speed],
  ] as const) {
    if (
      rect &&
      (rect.left < -args.tolerance ||
        rect.top < -args.tolerance ||
        rect.right > window.innerWidth + args.tolerance ||
        rect.bottom > window.innerHeight + args.tolerance)
    )
      offScreen.push(`${name} is off the screen at ${where(rect)}`);
  }
  const lootOver: string[] = [];
  const phone = window.matchMedia("(max-width: 620px), (max-height: 500px)").matches;
  const tray = document.querySelector(".attack-strip__loot:not([hidden])");
  if (phone && tray) {
    // A figure may use its slot's own padding, but never reach the next
    // amount's icon (the live report's "+306.2K" over the Pebbles) or run
    // out of the tray.
    const amounts = [...tray.querySelectorAll(".res-amount")];
    const trayRight = tray.getBoundingClientRect().right;
    amounts.forEach((amount, index) => {
      const value = amount.querySelector(".res-amount__value");
      const valueBox = value?.getBoundingClientRect();
      if (!valueBox) return;
      const next = amounts[index + 1]?.querySelector(".res-icon")?.getBoundingClientRect();
      const limit = next && Math.abs(next.top - valueBox.top) < valueBox.height ? next.left : trayRight;
      if (valueBox.right > limit + args.tolerance)
        lootOver.push(`"${value?.textContent}" runs ${Math.round(valueBox.right - limit)} px into ${next ? "the next icon" : "the tray's edge"}`);
    });
  }
  return { retreat: where(retreat), speed: where(speed), offScreen, lootOver };
};

/** In the page: lets the game write the readouts again. */
const unpin = (): void => {
  const els = [
    document.querySelector(".attack-strip__clock"),
    document.querySelector(".attack-strip__damage-value"),
    ...document.querySelectorAll(".attack-strip__loot .res-amount__value"),
  ];
  for (const el of els) if (el) delete (el as unknown as Record<string, unknown>)["textContent"];
  document.querySelector(".attack-strip__clock")?.classList.remove("attack-strip__clock--grace");
};

const statesFor = (short: boolean): readonly (readonly [string, Readouts])[] => {
  const big = short ? "+999.9K" : "+999,999";
  return [
    ["narrowest", { clock: "–:––", damage: "0%", loot: ["0", "0", "0", "0"] }],
    ["one figure each", { clock: "4:11", damage: "51%", loot: ["+360", "0", "+1.5K", "0"] }],
    ["widest", { clock: "0:00", damage: "100%", loot: [big, big, big, big] }],
    ["retreat grace", { clock: "Retreating 1:45", damage: "88%", loot: [big, big, big, big] }],
  ];
};

const checkAtSize = async (page: Page, label: string): Promise<void> => {
  // Where the strip writes short figures (stripLoot.ts STRIP_SHORT_LOOT_QUERY).
  const short = await page.evaluate(() => window.matchMedia("(max-width: 1179.98px), (max-height: 500px)").matches);
  const seen: { state: string; facts: StripFacts }[] = [];
  try {
    for (const [state, readouts] of statesFor(short)) {
      await page.evaluate(pinAndMeasure, { readouts, tolerance: TOLERANCE });
      await page.waitForTimeout(150);
      seen.push({ state, facts: await page.evaluate(pinAndMeasure, { readouts, tolerance: TOLERANCE }) });
    }
  } finally {
    await page.evaluate(unpin);
  }
  const first = seen[0];
  const problems: string[] = [];
  if (!first?.facts.retreat) problems.push("no Retreat on the strip");
  for (const { state, facts } of seen) {
    problems.push(...facts.offScreen.map((line) => `${state}: ${line}`));
    problems.push(...facts.lootOver.map((line) => `${state}: ${line}`));
    if (first && facts.retreat !== first.facts.retreat)
      problems.push(`Retreat moved from ${first.facts.retreat} (${first.state}) to ${facts.retreat} (${state})`);
    if (first && facts.speed !== first.facts.speed)
      problems.push(`the speed switch moved from ${first.facts.speed} (${first.state}) to ${facts.speed} (${state})`);
  }
  test.info().annotations.push({ type: "layout", description: `Attack strip steady ${label}: Retreat at ${first?.facts.retreat}` });
  if (problems.length > 0) {
    const body = await page.screenshot({ timeout: 15_000 }).catch(() => null);
    if (body)
      await test.info().attach(`attack-strip-steady-${label.replace(/[^a-z0-9]+/gi, "-")}.png`, { body, contentType: "image/png" });
  }
  expect.soft(problems, `Attack strip keeps still ${label}`).toEqual([]);
};

/** Retreat and the speed switch keep their places whatever the readouts say (#114). */
export const checkStripSteady = async (page: Page, profile: Profile): Promise<void> => {
  await checkAtSize(page, `on ${profile.label} (${profile.width}x${profile.height})`);
  if (profile.id !== "phone-upright") return;
  // The phone in the report: an Android 360 x 667, upright.
  await page.setViewportSize({ width: 360, height: 667 });
  await page.waitForTimeout(800);
  try {
    await checkAtSize(page, "on a 360 x 667 phone upright");
  } finally {
    await page.setViewportSize({ width: profile.width, height: profile.height });
    await page.waitForTimeout(800);
  }
};
