/**
 * The new dashboard's addresses: `#/now`, `#/cases?show=chat&q=...`,
 * `#/case/report-12`, `#/players`, `#/player/2503`, `#/more`. Every case and
 * player has one, so Back and links work.
 */

export type CaseKind = "report" | "ticket" | "chat" | "photo" | "idea";

export type Route =
  | { place: "now" | "players" | "more" }
  | { place: "cases"; show: string; q: string }
  | { place: "case"; kind: CaseKind; id: string }
  | { place: "player"; id: number };

const ID: Readonly<Record<CaseKind, RegExp>> = {
  report: /^[1-9]\d{0,14}$/,
  ticket: /^\d{1,21}$/,
  chat: /^[1-9]\d{0,8}$/,
  photo: /^[1-9]\d{0,8}$/,
  idea: /^[gt]\d{1,21}$/,
};

const caseOf = (raw: string): Route | null => {
  const [kind, id = ""] = raw.split("-") as [CaseKind, string?];
  return Object.hasOwn(ID, kind) && ID[kind].test(id) ? { place: "case", kind, id } : null;
};

export const readRoute = (hash: string, search = ""): Route => {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [place, id = ""] = path.split("/");
  const params = new URLSearchParams(query);
  if (place === "cases") return { place, show: params.get("show") ?? "open", q: params.get("q") ?? "" };
  if (place === "case") return caseOf(id) ?? { place: "now" };
  if (place === "player" && ID.chat.test(id)) return { place, id: Number(id) };
  if (place === "players" || place === "more") return { place };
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
