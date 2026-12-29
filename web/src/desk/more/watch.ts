import { WatchLink, type WatchFeedEvent, type WatchLinkState } from "@/api/watchSocket";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { fetchWatch, fetchWatches, liveYardHref, startWatching, stopWatching, watchTicket, type WatchRow } from "../../admin/watch";
import { actionsByHour, deviceWord, eventKey, feedFigures, feedRows, gapWords, inputWords, timelineRows, type FeedRow } from "../../admin/watchModel";
import type { Desk } from "../frame";
import { btn, ic, link, quiet, Region, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { Asks, card, figures, Page, segments, type Question } from "./page";

/** Following a player's real actions as they happen (server `controllers/admin/playerWatch.ts`). The player is never told. */

const stopQuestion = (desk: Desk, watch: WatchRow, done: () => Promise<void>): Question => ({
  label: "Stop watching",
  look: "",
  question: `Stop watching ${watch.username}?`,
  lines: ["What was seen is kept for 14 days."],
  yes: "Yes, stop",
  run: async () => {
    await stopWatching(watch.id);
    desk.say(`${watch.username} is not watched any more.`);
    await done();
  },
});

/** Starts to watch a player, or opens the watch that runs, and goes there. */
export const watchPlayer = async (desk: Desk, userid: number): Promise<void> => {
  const { watch } = await startWatching(userid);
  desk.go(moreHash("watch", watch.id));
};

interface List {
  readonly watches: readonly WatchRow[];
  readonly keepDays: number;
}

export class WatchPage extends Page<List> {
  private readonly region = new Region(h("div", {}));
  private readonly asks = new Asks();

  constructor(desk: Desk) {
    super(desk, { id: "watch", topics: ["watches"], onReturn: true, lede: "What a player presses, as it happens. They are not told. Start it on the player's page." });
  }

  protected fetch(): Promise<List> {
    return fetchWatches().then(({ watches, keepDays }) => ({ watches, keepDays }));
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  protected draw({ watches, keepDays }: List): void {
    const running = watches.filter((one) => one.stoppedAt === null);
    const stopped = watches.filter((one) => one.stoppedAt !== null);
    const open = (one: WatchRow): HTMLElement => h("span", {}, link(moreHash("watch", one.id), one.username), h("small", {}, `${one.stoppedAt ? `${when(one.startedAt)} to ${when(one.stoppedAt)}` : `Since ${when(one.startedAt)}`}, ${plural(one.events, "line")}`), one.deleteAt ? h("small", {}, `Deleted ${when(one.deleteAt)}`) : null);
    this.region.show([watches, keepDays, new Date().toDateString()], () => [
      card("Now", running.length ? h("ul", { class: "rows" }, ...running.map((one) => h("li", {}, open(one), this.asks.of(`stop-${one.id}`, stopQuestion(this.desk, one, () => this.again()))))) : h("p", {}, "Nobody. ", link("#/players", "Find a player"), " and press Watch live.")),
      card("Before", stopped.length ? h("ul", { class: "rows" }, ...stopped.map((one) => h("li", {}, open(one)))) : quiet(`None in the last ${keepDays} days.`)),
    ]);
  }
}

const LINK_WORDS: Readonly<Record<WatchLinkState, string>> = { connecting: "Connecting", live: "Live", retrying: "Connecting again", stopped: "Stopped", off: "This server sends nothing live" };
const SHOWN = 100;
const clock = (at: number): string => new Date(at).toLocaleTimeString("en-GB");

const line = ({ event, gapS, device, network }: FeedRow): HTMLElement => {
  const press = inputWords(event.input);
  const more = event.kind === "attacked" ? [] : [gapS === null ? null : `${gapWords(gapS)} after the one before`, device ? `${deviceWord(event.device)} ${device}${network ? `, network ${network}` : ""}` : null, event.kind === "action" && press.tone !== "quiet" ? (press.tone === "bad" ? "mouse not moved before it" : "mouse moved before it") : null].filter(Boolean);
  return h("li", { class: event.kind === "attacked" || press.tone === "bad" ? "is-warn" : "", attrs: { title: event.route } }, h("time", {}, clock(event.at)), h("span", {}, h("strong", {}, event.kind === "attacked" ? `Attacked by ${event.detail}` : `${event.kind === "map" ? "Map: " : ""}${event.detail || event.route}`), more.length ? h("small", {}, more.join(", ")) : null));
};

export class WatchOnePage extends Page<WatchRow> {
  private readonly head = new Region(h("div", {}));
  private readonly sums = new Region(h("div", {}));
  private readonly feed = new Region(h("div", {}));
  private readonly asks = new Asks();
  private readonly keys = new Set<string>();
  private events: WatchFeedEvent[] = [];
  private link: WatchLink | null = null;
  private state: WatchLinkState = "connecting";
  private which: "all" | "map" = "all";
  private shown = SHOWN;
  private timer = 0;

  constructor(
    desk: Desk,
    private readonly id: number,
  ) {
    super(desk, { id: "watch", title: "One player live", topics: ["watches"], lede: null });
  }

  protected async fetch(): Promise<WatchRow> {
    const { watch, feed } = await fetchWatch(this.id);
    for (const event of feed) this.add(event);
    return watch;
  }

  override leave(): void {
    super.leave();
    this.link?.stop();
    window.clearTimeout(this.timer);
  }

  protected parts(): Child[] {
    return [this.head.element, this.sums.element, this.feed.element];
  }

  private add(event: WatchFeedEvent): boolean {
    const key = eventKey(event);
    if (this.keys.has(key)) return false;
    this.keys.add(key);
    this.events.push(event);
    return true;
  }

  private connect(watch: WatchRow): void {
    const live = new WatchLink({
      userid: watch.userid,
      ticket: () => watchTicket(watch.userid),
      onEvent: (event) => {
        // A burst is drawn once.
        if (this.add(event) && !this.timer)
          this.timer = window.setTimeout(() => {
            this.timer = 0;
            this.draw(this.value!);
          }, 250);
      },
      onState: (state) => {
        if (this.link !== live) return;
        const was = this.state;
        this.state = state;
        // Lines sent while the link was down are in the store.
        if (state === "stopped" || (state === "live" && was === "retrying")) void this.again();
        else if (this.value) this.draw(this.value);
      },
    });
    this.link = live;
    live.start();
  }

  protected draw(watch: WatchRow): void {
    if (watch.stoppedAt === null && !this.link) this.connect(watch);
    else if (watch.stoppedAt !== null) this.link?.stop();
    this.element.querySelector("h1")!.textContent = watch.username;
    const rows = feedRows(this.events);
    const end = watch.stoppedAt ? Date.parse(watch.stoppedAt) : Date.now();
    this.head.show([watch.stoppedAt, watch.deleteAt, this.state], () => [
      h("p", { class: "quiet" }, watch.stoppedAt ? `Watched ${when(watch.startedAt)} to ${when(watch.stoppedAt)}. Deleted ${when(watch.deleteAt)}.` : `Watched since ${when(watch.startedAt)}. They are not told. ${LINK_WORDS[this.state]}.`),
      h(
        "div",
        { class: "askrow" },
        h("a", { class: "btn", attrs: { href: playerHash(watch.userid), "data-key": "player" } }, "Open the player"),
        watch.stoppedAt ? null : h("a", { class: "btn", attrs: { href: liveYardHref(watch.userid), target: "_blank", rel: "noopener", "data-key": "yard" } }, ic("out", 16), "See the yard live"),
        watch.stoppedAt ? null : this.asks.of("stop", stopQuestion(this.desk, watch, () => this.again())),
      ),
    ]);
    const sums = feedFigures(rows, Date.parse(watch.startedAt), end);
    const hours = actionsByHour(rows, end);
    const most = Math.max(1, ...hours.map((hour) => hour.actions));
    this.sums.show([sums, hours], () => [
      figures(
        [count(sums.actions), "actions", `${count(sums.lastHour)} in the last hour`],
        [sums.perHour.toFixed(1), "an hour"],
        [sums.medianGapS === null ? "–" : gapWords(sums.medianGapS), "between two, mostly"],
        [sums.clicks ? `${Math.round((sums.still / sums.clicks) * 100)}%` : "–", "mouse not moved before", sums.clicks ? `of ${plural(sums.clicks, "click")}` : "no clicks on a PC yet"],
      ),
      h(
        "div",
        { class: "hours", attrs: { role: "img", "aria-label": `Actions in each of the last 24 hours, at most ${most} in one` } },
        ...hours.map((hour) => {
          const bar = h("i", { attrs: { title: `${new Date(hour.start).getHours()}:00, ${plural(hour.actions, "action")}` } });
          bar.style.height = `${Math.max(hour.actions ? 8 : 2, (hour.actions / most) * 100)}%`;
          return bar;
        }),
      ),
      quiet("Actions in each of the last 24 hours, the newest on the right."),
    ]);
    const listed = this.which === "map" ? timelineRows(rows) : rows;
    const newest = listed.slice(-this.shown).reverse();
    const pick = (change: () => void): void => {
      change();
      this.draw(this.value!);
    };
    this.feed.show([newest.map((row) => eventKey(row.event)), this.which, listed.length], () => [
      h(
        "section",
        { class: "step card" },
        h("h2", {}, "What they did, newest first"),
        segments("Which lines", "lines", [["all", "Everything"], ["map", "Map and attacks"]], this.which, (value) => pick(() => (this.which = value))),
        newest.length ? h("ol", { class: "feed" }, ...newest.map(line)) : quiet(watch.stoppedAt ? "Nothing while it ran." : "Nothing yet. It shows here as it happens."),
        listed.length > newest.length ? h("p", { class: "pad" }, btn(`Show older (${count(listed.length - newest.length)})`, () => pick(() => (this.shown += SHOWN)), { key: "older" })) : null,
      ),
    ]);
  }
}
