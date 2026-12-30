/**
 * The new dashboard's addresses: `#/now`, `#/cases?show=chat&q=...`,
 * `#/case/report-12`, `#/players`, `#/player/2503`, `#/more`,
 * `#/more/events`, `#/more/events/christmas.1`. Every case, player and page has
 * one, so Back and links work.
 */

export type CaseKind = "report" | "ticket" | "chat" | "photo" | "alliance" | "idea";

export type Route =
  | { place: "now" | "players" }
  /** `page` null: the menu. `id`: one thing of the page (an event's run, a watch). */
  | { place: "more"; page: PageId | null; id: string; params: URLSearchParams }
  | { place: "cases"; show: string; q: string }
  | { place: "case"; kind: CaseKind; id: string }
  | { place: "player"; id: number };

/** The menu's entries. */
export type Section = "now" | "cases" | "ideas" | "players" | "more";

/** The menu entry a page belongs to: the lit one. Suggestions are a part of their own, though their addresses are under cases. */
export const sectionOf = (route: Route): Section => {
  if (route.place === "case") return route.kind === "idea" ? "ideas" : "cases";
  if (route.place === "cases") return route.show.split(".")[0] === "ideas" ? "ideas" : "cases";
  return route.place === "player" ? "players" : route.place;
};

const ID: Readonly<Record<CaseKind, RegExp>> = {
  report: /^[1-9]\d{0,14}$/,
  ticket: /^\d{1,21}$/,
  chat: /^[1-9]\d{0,8}$/,
  photo: /^[1-9]\d{0,8}$/,
  alliance: /^[1-9]\d{0,8}$/,
  idea: /^[gt]\d{1,21}$/,
};

/** The pages under More, by their address (`more/pages.ts` has their names). */
export const PAGE_IDS = [
  "announcements",
  "events",
  "wasteland",
  "dominion",
  "fund",
  "chat",
  "lines",
  "suspicious",
  "refused",
  "bans",
  "watch",
  "numbers",
  "monsters",
  "ideas",
  "done",
  "server",
  "errors",
  "helpers",
  "moderators",
  "modmail",
  "words",
] as const;
export type PageId = (typeof PAGE_IDS)[number];

const caseOf = (raw: string): Route | null => {
  const [kind, id = ""] = raw.split("-") as [CaseKind, string?];
  return Object.hasOwn(ID, kind) && ID[kind].test(id) ? { place: "case", kind, id } : null;
};

const decoded = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
};

export const readRoute = (hash: string, search = ""): Route => {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [place, id = "", ...rest] = path.split("/");
  const params = new URLSearchParams(query);
  if (place === "cases") return { place, show: params.get("show") ?? "open", q: params.get("q") ?? "" };
  if (place === "case") return caseOf(id) ?? { place: "now" };
  if (place === "player" && ID.chat.test(id)) return { place, id: Number(id) };
  if (place === "players") return { place };
  if (place === "more") {
    const page = PAGE_IDS.find((one) => one === id) ?? null;
    return { place, page, id: page ? decoded(rest.join("/")) : "", params };
  }
  // An alert's link works here too.
  const bug = place ? null : new URLSearchParams(search).get("bug");
  return (bug && caseOf(`report-${bug}`)) || { place: "now" };
};

export const caseHash = (key: string): string => `#/case/${key}`;
export const playerHash = (id: number): string => `#/player/${id}`;
export const casesHash = (show: string, q = ""): string => {
  const params = new URLSearchParams();
  if (show !== "open") params.set("show", show);
  if (q) params.set("q", q);
  const text = params.toString();
  return `#/cases${text ? `?${text}` : ""}`;
};
export const moreHash = (page: PageId, id: string | number = "", query: Record<string, string | number | undefined> = {}): string => {
  const params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === "" ? [] : [[key, String(value)]])));
  const text = params.toString();
  return `#/more/${page}${id === "" ? "" : `/${encodeURIComponent(id)}`}${text ? `?${text}` : ""}`;
};
