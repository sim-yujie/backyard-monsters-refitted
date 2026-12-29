import { fetchHealth, fetchOverview } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { topItems, type TopItem } from "../../admin/problems";
import { fetchMore, type MoreSummary } from "../calls";
import { touches, type Topics } from "../frame";
import { ic, link, Reader, Region, when } from "../parts";
import { moreHash } from "../route";

/**
 * Under the cases on Now: the server when something is wrong with it, and one
 * line each on what players have now. Read on opening and on coming back to
 * the tab; what cannot be read is left out, but the server says so.
 */
export class Around {
  private readonly wrong = new Region(h("div", {}));
  private readonly region = new Region(h("div", { class: "around" }));
  /** Goes above the cases: a server that is down comes first. */
  readonly alarm = this.wrong.element;
  readonly element = this.region.element;
  private more: MoreSummary | null = null;
  private today: { played: number; joined: number } | null = null;
  private items: readonly TopItem[] | null = [];
  private readonly reader = new Reader(async () => {
    const [more, health, stats] = await Promise.allSettled([fetchMore(), fetchHealth(), fetchOverview(7)]);
    this.more = more.status === "fulfilled" ? more.value.more : null;
    this.items = health.status === "fulfilled" ? topItems(health.value) : null;
    this.today = stats.status === "fulfilled" ? { played: stats.value.players.activeToday, joined: stats.value.today.newPlayers } : null;
    this.draw();
  });

  constructor() {
    void this.reader.ask();
  }

  refresh(topics: Topics): Promise<void> {
    return touches(topics, "settings", "events", "announcements", "scans") ? this.reader.ask() : Promise.resolve();
  }

  seen(): void {
    void this.reader.ask();
  }

  private draw(): void {
    const { items, more, today } = this;
    const bad = items?.filter((item) => item.level === "bad") ?? [];
    this.wrong.show([items === null, bad.map((item) => item.key), more?.maintenance?.on], () => [
      more?.maintenance?.on ? h("p", { class: "alertline" }, ic("warn", 16), link(moreHash("server", "", { at: "maintenance" }), "Maintenance is on: players cannot play")) : null,
      ...bad.map((item) => h("p", { class: "alertline" }, ic("warn", 16), link(moreHash("server"), item.title))),
      items === null ? h("p", { class: "alertline" }, ic("warn", 16), link(moreHash("server"), "The server's health could not be read")) : null,
    ]);
    const lines: Child[] = [];
    const line = (href: string, words: string): void => void lines.push(h("li", {}, link(href, words)));
    if (today) line(moreHash("numbers"), `${plural(today.played, "player")} here today, ${count(today.joined)} new`);
    if (more?.events) line(moreHash("events"), more.events.now.length ? `Running now: ${more.events.now.join(", ")}` : more.events.next ? `Next event: ${more.events.next.name}, ${when(new Date(more.events.next.startsAt * 1000).toISOString())}` : "No event is planned");
    if (more?.announcements?.live) line(moreHash("announcements"), `${plural(more.announcements.live, "announcement")} showing`);
    if (more?.scan?.robots) line(moreHash("suspicious"), `${plural(more.scan.robots, "player")} may play with a robot`);
    this.region.show([today, more?.events, more?.announcements, more?.scan, new Date().toDateString()], () => (lines.length ? [h("h2", {}, "In the game"), h("ul", { class: "bits" }, ...lines)] : []));
  }
}
