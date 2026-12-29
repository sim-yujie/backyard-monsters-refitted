import { h, type Child } from "../admin/dom";
import { count } from "../admin/format";
import { when } from "./parts";

/**
 * Errors as an itemized list: one item per kind, in plain words, with what it
 * was about as short names, when and where. The exact text is folded away
 * under each item, for whoever fixes it.
 */

export interface RawError {
  readonly message: string;
  /** A script and line, or a route. */
  readonly place?: string;
  /** ISO time. */
  readonly lastSeen?: string;
  /** "19:37:50", from a report's own lines: the player's clock, without a day. */
  readonly clock?: string;
  readonly gameVersion?: string;
  readonly screen?: string;
}

export interface ErrorGroup {
  readonly title: string;
  /** What it means, one sentence. */
  readonly note: string;
  /** What it was about, each once, with how often. */
  readonly parts: readonly { readonly name: string; readonly times: number }[];
  readonly errors: readonly RawError[];
}

interface Kind {
  readonly test: RegExp;
  readonly title: string;
  readonly note: string;
  readonly part?: (error: RawError) => string | null;
}

/** "gameScenes" from ".../static/gameScenes-DCiCo8ok.css:1:2" or ".../gameScenes.ts?t=1". */
export const fileName = (text: string): string | null => {
  const [, name] = /([^/\s()]+)\.(?:m?[jt]s|css)\b/.exec(text) ?? [];
  return name?.replace(/-[A-Za-z0-9_-]{8}$/, "") ?? null;
};
const after = (words: RegExp) => ({ message }: RawError): string | null => words.exec(message)?.[1]?.trim() || null;

/** The first that fits counts. */
const KINDS: readonly Kind[] = [
  { test: /__firefox__|DarkReader|(?:chrome|moz|safari-web)-extension:/, title: "From the player's browser, not the game", note: "An add-on or the browser itself. It can be ignored." },
  { test: /ResizeObserver loop/, title: "Harmless note from the browser", note: "It has no effect on the game. It can be ignored." },
  {
    test: /dynamically imported module|Importing a module script|preload CSS|ChunkLoadError/i,
    title: "A part of the game did not load",
    note: "Often a lost connection, or an update that came out while the game was open. A reload usually helps.",
    part: ({ message }) => fileName(message),
  },
  { test: /picture did not load/, title: "A picture did not load", note: "That picture was missing on the screen.", part: after(/did not load: ([^\s(|]+)/) },
  { test: /context lost/i, title: "The device dropped the game's graphics", note: "The screen can go black until the game is reloaded." },
  { test: /map loading stood still|map held at Low/, title: "The map was slow or stopped loading", note: "The player may have waited on the loading screen.", part: after(/stood still: (\d+%)/) },
  { test: /graphics lowered/, title: "Graphics were lowered to keep the game smooth", note: "The game did this by itself on a slow device.", part: after(/smooth: ([^|]+)/) },
  { test: /Maximum call stack/i, title: "The game got caught in a loop", note: "A fault in the game's code. That step stopped." },
  { test: /Failed to fetch|NetworkError|Load failed|network connection|timed? ?out/i, title: "The connection failed", note: "The game could not reach the server at that moment." },
];

const plainMessage = (message: string): string => message.replace(/^(?:Uncaught |Unhandled rejection: |\(in promise\) )+/i, "");

/** The errors by kind, in the order they came. One the list does not know is a kind of its own. */
export const groupErrors = (errors: readonly RawError[]): ErrorGroup[] => {
  const groups = new Map<string, { title: string; note: string; parts: Map<string, number>; errors: RawError[] }>();
  for (const error of errors) {
    const kind = KINDS.find(({ test }) => test.test(`${error.message} ${error.place ?? ""}`));
    const title = kind?.title ?? "A fault in the game's code";
    const key = kind ? title : plainMessage(error.message);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { title, note: kind?.note ?? plainMessage(error.message), parts: new Map(), errors: [] }));
    group.errors.push(error);
    const part = kind ? kind.part?.(error) : fileName(error.place ?? "");
    if (part) group.parts.set(part, (group.parts.get(part) ?? 0) + 1);
  }
  return [...groups.values()].map(({ parts, ...group }) => ({ ...group, parts: [...parts].map(([name, times]) => ({ name, times })) }));
};

/** A report's own lines: "19:37:50 error: words (https://…/file.js:1:2)". */
export const reportErrors = (lines: readonly string[]): RawError[] =>
  lines.map((line) => {
    const [, clock, rest] = /^(\d{1,2}:\d{2}(?::\d{2})?) (?:[a-z ]+: )?(.*)$/s.exec(line) ?? [];
    const words = rest ?? line;
    const [, message, place] = /^(.*\S)\s+\((\S+:\d+:\d+)\)$/s.exec(words) ?? [];
    return { message: message ?? words, ...(place ? { place } : {}), ...(clock ? { clock } : {}) };
  });

const each = (values: readonly (string | undefined)[]): string[] => [...new Set(values.filter((value): value is string => !!value))];

/** "Last Today 14:05", or "Between 19:37 and 19:54, player's clock". */
const timeWords = (errors: readonly RawError[]): string | null => {
  const seen = each(errors.map(({ lastSeen }) => lastSeen)).sort();
  if (seen.length) return `Last ${when(seen.at(-1)!)}`;
  const clocks = each(errors.map(({ clock }) => clock?.replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1")));
  if (!clocks.length) return null;
  return clocks.length === 1 ? `At ${clocks[0]}, player's clock` : `Between ${clocks[0]} and ${clocks.at(-1)}, player's clock`;
};

const SCREENS: Readonly<Record<string, string>> = { boot: "while starting", yard: "in the yard", attack: "in an attack", raid: "in a raid", maproom2: "on the map", login: "at sign-in" };

export const errorList = (errors: readonly RawError[]): HTMLElement =>
  h(
    "ul",
    { class: "errs" },
    ...groupErrors(errors).map((group): Child => {
      const versions = each(group.errors.map(({ gameVersion }) => gameVersion?.replace(/^2\.0\.0-/, "")));
      const about = [
        timeWords(group.errors),
        each(group.errors.map(({ screen }) => screen)).map((screen) => SCREENS[screen] ?? `on “${screen}”`).join(", ") || null,
        versions.length ? `version ${versions.join(", ")}` : null,
      ].filter(Boolean);
      return h(
        "li",
        {},
        h("p", { class: "what" }, h("strong", {}, group.title), group.errors.length > 1 ? h("span", { class: "times" }, `${count(group.errors.length)} times`) : null),
        h("p", {}, group.note),
        group.parts.length
          ? h("ul", { class: "names", attrs: { "aria-label": "What it was about" } }, ...group.parts.map(({ name, times }) => h("li", {}, name, times > 1 ? ` × ${count(times)}` : null)))
          : null,
        about.length ? h("small", {}, about.join(" · ")) : null,
        h(
          "details",
          { attrs: { "data-key": `error-${group.errors[0]!.message.slice(0, 80)}` } },
          h("summary", {}, "Exact text"),
          h("ol", { class: "raw" }, ...group.errors.map(({ clock, message, place }) => h("li", {}, clock ? `${clock} ` : null, message, place ? h("small", {}, place) : null))),
        ),
      );
    }),
  );
