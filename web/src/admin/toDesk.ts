import { readRoute } from "./views";

/**
 * Links to a part of the old dashboard (Telegram alerts, bookmarks) open the
 * same thing on the new one, `/desk`. Plain `/admin` stays the old page, and
 * so does a reload of it: only a link followed from elsewhere moves on.
 */

/** Where an old address leads on the new dashboard, or null for the old page itself. */
export const deskAddress = (search: string, hash: string): string | null => {
  const { view, params, bug } = readRoute(search, hash);
  const name = hash.replace(/^#/, "").split("?")[0]!;
  const whole = (raw: string | undefined): string | null => (raw && /^[1-9]\d{0,8}$/.test(raw) ? raw : null);
  const player = whole(params["player"]);
  const at = (): string | null => {
    switch (view) {
      case "home":
        return null;
      case "moderation":
        return player ? `case/chat-${player}` : "cases?show=chat";
      case "photos":
        return "cases?show=photos";
      case "find":
      case "attacks":
        return player ? `player/${player}` : "players";
      case "flagged":
        return `more/refused${player ? `/${player}` : ""}`;
      case "suspicious":
      case "moderators":
      case "modmail":
      case "chat":
      case "announcements":
      case "events":
      case "monsters":
        return `more/${view}`;
      case "watch":
        return `more/watch${whole(params["id"]) ? `/${params["id"]}` : ""}`;
      case "chatfilter":
        return "more/words";
      case "bugs":
        return bug === null ? "cases?show=game" : `case/report-${bug}`;
      case "suggestions":
        return "cases?show=ideas";
      case "discord":
        return "more/helpers?at=discordBot";
      case "service":
        return "more/helpers?at=serviceAccount";
      case "shiny":
        return "more/done?kind=shiny";
      case "serverfund":
        return "more/fund";
      case "players":
      case "activity":
        return "more/numbers";
      case "health":
        return name === "errors" ? "more/errors" : "more/server";
    }
  };
  const place = at();
  return place === null ? null : `/desk#/${place}`;
};

/** The new address when this page was opened by a link, or null to stay. */
export const linkedDesk = (): string | null => {
  const [entry] = (performance.getEntriesByType?.("navigation") ?? []) as PerformanceNavigationTiming[];
  return entry?.type === "navigate" ? deskAddress(location.search, location.hash) : null;
};
