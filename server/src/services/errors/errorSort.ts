import type { ErrorSource } from "../stats/activity.js";
import { errorShape, isThirdPartyError } from "./errorText.js";

/**
 * How the dashboard's Errors list is sorted (owner, 17 Dec 2026, desk card
 * server-tidy1 "errors"): every kind of error goes in one of three lists, and
 * near-copies of one message fold into one group with a total.
 *
 * - **Needs action**: errors in the game's own code or on the game server,
 *   shown first. Only these are counted on the dashboard.
 * - **Watch**: not crashes, but worth a look if one keeps growing: the game's
 *   graphics fallbacks (kept as *info*, not errors), graphics trouble on some
 *   devices, dropped connections and old pages after an update, slow requests
 *   and refusals the server meant to give.
 * - **Noise**: browser add-ons and apps that put their own scripts or page
 *   rules into the game's page. Kept (nothing is deleted), hidden until opened.
 *
 * The lists are worked out when the list is read, from each kind's words, so
 * kinds stored before this existed are sorted the same way as new ones.
 * Pure functions: no database, so the rules are tested against real messages.
 */

export type ErrorBucket = "action" | "watch" | "noise";
export const ERROR_BUCKETS: readonly ErrorBucket[] = ["action", "watch", "noise"];

/** `info`: something the game handled and only records (a graphics fallback); `error`: everything else. */
export type ErrorLevel = "error" | "info";

/**
 * The game's graphics fallbacks: the game noticed and switched to something
 * simpler, so the player can still play. Recorded as info, not errors.
 * - The player's browser has graphics (WebGL) off: the game shows its own
 *   "graphics are off" message (`web/src/app/graphicsOff.ts`). Still counted
 *   (owner, 7 Nov 2026: it shows how many players see that message).
 * - Map Room 2 held at Low, or on plain tiles (`web/src/game/graphicsLog.ts`).
 * - The smoothness guard lowered the graphics (`web/src/game/smooth/smoothGuard.ts`).
 */
const GRAPHICS_FALLBACK: readonly RegExp[] = [
  /^GraphicsOffError: /,
  /^Graphics: map held at Low here\b/,
  /^Graphics: map on plain tiles here\b/,
  /^Graphics: graphics lowered to keep the game smooth\b/,
];

/** Whether a message is one of the game's {@link GRAPHICS_FALLBACK graphics fallbacks}. */
export const isGraphicsFallback = (message: string): boolean => GRAPHICS_FALLBACK.some((pattern) => pattern.test(message));

/** A kind's level: info when the client says so (later clients) or when it is a known graphics fallback (every client). */
export const errorLevelOf = (kind: string, message: string): ErrorLevel =>
  kind === "info" || isGraphicsFallback(message) ? "info" : "error";

/**
 * Browser add-ons and in-app browsers whose own scripts fail inside the
 * game's page: Firefox for iPhone (`window.__firefox__`), Dark Reader, the
 * Facebook/Messenger and other in-app browsers' bridges, crypto wallets.
 */
const ADD_ON: readonly RegExp[] = [
  /__firefox__/,
  /\bDarkReader\b/,
  /\bWebViewJavascriptBridge\b/,
  /\b(?:xbrowser|swbrowser)\b/,
  /provider is disconnected from all chains/i,
  /window\.ethereum/i,
  /iabjs:\/\//i,
  /\b(?:chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i,
];

/** The player's connection dropped, or a page from before an update asked for files the update replaced. */
const CONNECTION: readonly RegExp[] = [
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS/i,
  /NetworkError: Could not reach/i,
  /NetworkError when attempting to fetch resource/i,
  /^(?:Unhandled rejection: )?TypeError: (?:Failed to fetch|Load failed|NetworkError)\.?$/i,
];

/** Graphics trouble on some players' devices (`web/src/game/graphicsLog.ts`): worth watching by phone, not a crash. */
const GRAPHICS_TROUBLE = /^Graphics: /;

/** Server lines that are the server doing its job: a wrong or old reset link refused, a request that took too long. */
const SERVER_WATCH: readonly RegExp[] = [/\bClientSafeError\b/, /\bTokenExpiredError\b/, /\bjwt expired\b/i, /\bRequest timeout\b/];

/** Server lines that are a note, not a failure (the tutorial's stuck count, `services/onboarding/tutorialStuck.ts`). */
const SERVER_NOTE: readonly RegExp[] = [/^Tutorial: stuck\b/];

/** The game's own web addresses: the page's safety rules allow each of them, so a block of one came from other rules. */
const OWN_HOSTS = /^(?:play|api|cdn|www)\.bymrevamped\.com$|^bymrevamped\.com$|^localhost(?::\d+)?$/;

/** A page safety-rule report (`cspReports.ts`): `CSP: <directive> blocked <what>`. */
const CSP = /^CSP: (\S+) blocked (\S+)/;

/** A script of the game's own named in a report's detail (`from <host>/static/x.js:1:2`). */
const OWN_SCRIPT = /\bfrom \S*\/(?:static|src)\/\S+\.(?:m?js|tsx?)\b/;

export interface SortInput {
  readonly source: ErrorSource;
  readonly level: ErrorLevel;
  readonly message: string;
  readonly place: string;
  readonly stack: string;
}

export interface SortResult {
  readonly bucket: ErrorBucket;
  /** Why it is in that list, in plain words for the dashboard. */
  readonly why: string;
}

export const WHY = {
  fallback: "Info, not an error: the game switched to simpler graphics, or the player's browser has graphics off",
  addOn: "A browser add-on or app, not the game's code",
  notOurs: "Not the game's code: its stack names none of the game's files (an add-on or a script put into the page)",
  cspOthers: "Page safety report caused by an add-on or app: the game's own rules allow this",
  cspInjected: "Page safety report: something put into the page by an add-on or app was blocked",
  cspOurs: "Page safety rules blocked something the game itself asked for",
  cspUnknown: "Page safety report from outside the game: look if it keeps growing",
  graphics: "Graphics trouble on some players' devices",
  connection: "The player's connection dropped, or an old page after an update",
  serverExpected: "The server refused or gave up as meant to (a wrong or old link, a slow request)",
  serverNote: "A note from the server, not a failure",
  crash: "An error in the game's own code or on the game server",
} as const;

/** Which list a page safety-rule report goes in. */
const sortCsp = (message: string, stack: string): SortResult | null => {
  const match = CSP.exec(message);
  if (!match) return null;
  const blocked = match[2]!.toLowerCase();
  if (OWN_HOSTS.test(blocked)) return { bucket: "noise", why: WHY.cspOthers };
  if (OWN_SCRIPT.test(stack)) return { bucket: "action", why: WHY.cspOurs };
  // Inline or eval code (the game's page has none: Vite builds every script as a file), or a script
  // the page itself is said to run (`from play.bymrevamped.com/:1:247`): put in by an app or add-on.
  if (/^(?:inline|eval)$/.test(blocked) || /\bfrom \S+\/(?::\d+)/.test(stack)) return { bucket: "noise", why: WHY.cspInjected };
  return { bucket: "watch", why: WHY.cspUnknown };
};

/** Which list one kind of error goes in, and why. */
export const sortError = ({ source, level, message, place, stack }: SortInput): SortResult => {
  if (level === "info") return { bucket: "watch", why: WHY.fallback };
  const text = `${message}\n${place}\n${stack}`;
  if (source === "server") {
    if (SERVER_WATCH.some((pattern) => pattern.test(message))) return { bucket: "watch", why: WHY.serverExpected };
    if (SERVER_NOTE.some((pattern) => pattern.test(message))) return { bucket: "watch", why: WHY.serverNote };
    return { bucket: "action", why: WHY.crash };
  }
  if (ADD_ON.some((pattern) => pattern.test(text))) return { bucket: "noise", why: WHY.addOn };
  const csp = sortCsp(message, stack);
  if (csp) return csp;
  if (isThirdPartyError(place, stack, message)) return { bucket: "noise", why: WHY.notOurs };
  if (GRAPHICS_TROUBLE.test(message)) return { bucket: "watch", why: WHY.graphics };
  if (CONNECTION.some((pattern) => pattern.test(message))) return { bucket: "watch", why: WHY.connection };
  return { bucket: "action", why: WHY.crash };
};

/**
 * Messages that are one thing in different words (different browsers, or a
 * part that changes every time): each folds under one title.
 */
const FAMILIES: readonly { readonly pattern: RegExp; readonly title: string }[] = [
  { pattern: /^GraphicsOffError: /, title: "GraphicsOffError: Graphics off (the player's browser gives the page no WebGL)" },
  {
    pattern: /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i,
    title: "Part of the game could not load (Failed to fetch dynamically imported module)",
  },
  { pattern: /Unable to preload CSS/i, title: "Error: Unable to preload CSS for the game's styles" },
  { pattern: /window\.__firefox__|Can't find variable: __firefox__/, title: "Firefox for iPhone's own page script failed (window.__firefox__)" },
  { pattern: /WebViewJavascriptBridge is not defined/, title: "ReferenceError: WebViewJavascriptBridge is not defined (an app's in-app browser)" },
  { pattern: /provider is disconnected from all chains/i, title: "A crypto wallet add-on: The provider is disconnected from all chains" },
];

/** A graphics entry's kind: `Graphics: <what happened>`, before its subject, details and device. */
const GRAPHICS_KIND = /^Graphics: [^:|(]+/;

/**
 * The title a kind folds under: its message without what changes from one
 * copy to the next. A graphics entry keeps only what happened (`Graphics:
 * picture did not load`): the picture, the room, the step and the device are
 * its versions. A web address loses its query. Numbers and ids are made alike
 * by {@link foldKey}, not here.
 */
export const foldTitle = (message: string): string => {
  const family = FAMILIES.find((f) => f.pattern.test(message));
  if (family) return family.title;
  const graphics = GRAPHICS_KIND.exec(message);
  if (graphics) return graphics[0].trim();
  return message.replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, "$1");
};

/**
 * The key near-copies share: source, list and {@link foldTitle}, with
 * numbers, build hashes and long ids made alike ({@link errorShape}, and any
 * run of 12+ letters and digits holding a digit, such as an add-on's
 * `playlistLongPressed_68EC03D522E44479AC4937F6A31431E6`). The place is left
 * out: one message from several places is one group, its places listed.
 */
export const foldKey = (source: ErrorSource, bucket: ErrorBucket, message: string): string =>
  `${source}\n${bucket}\n${errorShape(foldTitle(message).replace(/(?<![A-Za-z0-9])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{12,}(?![A-Za-z0-9])/g, "#"))}`;
