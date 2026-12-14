import "./watch.css";
import { WatchLink, type WatchFeedEvent, type WatchLinkState, type WatchTicket } from "@/api/watchSocket";
import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace, type Child } from "./dom";
import { ago, count, dateTime, plural } from "./format";
import { icon } from "./icons";
import { errorWords } from "./shiny";
import {
  actionsByHour,
  deviceWord,
  eventKey,
  feedFigures,
  feedRows,
  gapWords,
  inputWords,
  timelineRows,
  type FeedRow,
} from "./watchModel";

/**
 * Player watch on the owner's dashboard (owner's bot-check grilling, 12 Dec
 * 2026, decision 12; server `controllers/admin/playerWatch.ts`). A Watch
 * button on a player's card (Find a player) starts one; this tab lists the
 * running and the stopped ones (kept 14 days) and opens one: its live action
 * feed, pushed as the player plays (`api/watchSocket.ts`), with the gaps,
 * actions per hour, devices and, on a PC, whether the mouse moved before each
 * click; and its live yard view in a game tab. Watches run until Stop. The
 * player is never told.
 *
 * Also the mouse check's switch (decisions 8 and 11): off = record only.
 */

const ADMIN = "/api/:apiVersion/admin";

export interface WatchRow {
  readonly id: number;
  readonly userid: number;
  readonly username: string;
  readonly startedBy: number;
  readonly startedAt: string;
  readonly stoppedAt: string | null;
  readonly stoppedBy: number | null;
  readonly events: number;
  readonly deleteAt: string | null;
}

export interface MouseCheckState {
  readonly on: boolean;
  readonly updatedAt: string | null;
  readonly updatedBy: number | null;
  readonly minClicks: number;
  readonly stillShare: number;
  readonly reportMinClicks: number;
}

interface WatchList {
  watches: WatchRow[];
  keepDays: number;
  mouseCheck: MouseCheckState;
  live: boolean;
}

export const fetchWatches = (): Promise<Envelope<WatchList>> => adminGet(`${ADMIN}/watch`);
export const fetchWatch = (id: number): Promise<Envelope<{ watch: WatchRow; feed: WatchFeedEvent[] }>> =>
  adminGet(`${ADMIN}/watch/${id}`);
export const startWatching = (userid: number): Promise<Envelope<{ watch: WatchRow; started: boolean }>> =>
  adminPost(`${ADMIN}/watch`, { userid });
export const stopWatching = (id: number): Promise<Envelope<{ watch: WatchRow }>> => adminPost(`${ADMIN}/watch/${id}/stop`, {});
export const watchTicket = (userid: number): Promise<Envelope<WatchTicket & { watch: number }>> =>
  adminPost(`${ADMIN}/watch/ticket`, { userid });
export const setMouseCheck = (on: boolean): Promise<Envelope<{ mouseCheck: MouseCheckState }>> =>
  adminPost(`${ADMIN}/watch/mouse-check`, { on });

/** The game page opened on the watched player's main yard, read-only and live (`game/watchYard.ts`). */
export const liveYardHref = (userid: number): string => `/?watchYard=${userid}`;

/** Feed lines shown in the table (the newest); the figures count them all. */
export const FEED_SHOWN = 300;

export interface WatchViewOptions {
  say(message: string): void;
  /** Opens one watch (sets the address, which comes back through {@link WatchView.show}). */
  navigate(id: number | null): void;
  openPlayer(userid: number): void;
}

const STATE_WORDS: Readonly<Record<WatchLinkState, string>> = {
  connecting: "Connecting…",
  live: "Live",
  retrying: "Reconnecting…",
  stopped: "Stopped",
  off: "Live feed off on this server",
};

export class WatchView {
  readonly element = h("div", { class: "pw-watch" });
  private readonly list = h("div", { class: "pw-list" }, h("div", { class: "skeleton" }));
  private readonly mouse = h("div", { class: "group pw-mouse" });
  private readonly panel = h("div", { class: "pw-panel" });
  private watches: WatchRow[] = [];
  private keepDays = 14;
  private openId: number | null = null;
  private open: { watch: WatchRow; events: WatchFeedEvent[]; keys: Set<string> } | null = null;
  /** The live feed's socket, as it last said. */
  private linkState: WatchLinkState = "connecting";
  private link: WatchLink | null = null;
  private openSeq = 0;
  private renderTimer = 0;
  /** Only the map timeline (beta 12): map looks, attack starts, takeovers, attacks on them. */
  private mapOnly = false;

  constructor(private readonly options: WatchViewOptions) {
    replace(
      this.element,
      h(
        "p",
        { class: "lede" },
        "Watch a player's real actions as they happen, without them knowing. Start one with Watch on a player's card in " +
          "Find a player. A watch runs until you press Stop; a stopped watch is kept 14 days, then deleted.",
      ),
      this.panel,
      this.list,
      this.mouse,
    );
  }

  /** Reads the watches and the switch again. */
  async refresh(): Promise<void> {
    let answer: WatchList;
    try {
      answer = await fetchWatches();
    } catch (err) {
      replace(this.list, h("p", { class: "form-error" }, `Could not load the watches: ${errorWords(err)}`));
      return;
    }
    this.watches = answer.watches;
    this.keepDays = answer.keepDays;
    this.renderList();
    this.renderMouse(answer.mouseCheck);
  }

  /** The address names a watch (`#watch?id=5`), or none. */
  async show(params: Readonly<Record<string, string>>): Promise<void> {
    const id = Number(params["id"]);
    await this.openWatch(Number.isSafeInteger(id) && id > 0 ? id : null);
  }

  /** The running watch on a player, if any (for the card's button). */
  runningOn(userid: number): WatchRow | null {
    return this.watches.find((w) => w.userid === userid && w.stoppedAt === null) ?? null;
  }

  /** The Watch button for a player's card in Find a player. */
  button(player: { userid: number; username: string }): HTMLElement {
    const running = this.runningOn(player.userid);
    return h(
      "button",
      {
        class: `button ${running ? "quiet" : ""} pw-button`.trim(),
        attrs: { type: "button", "data-action": "watch", title: running ? "Open the running watch" : "Watch this player's actions live (they are not told)" },
        onClick: () => void this.startOn(player),
      },
      icon("target", 16),
      running ? " Watching · Open" : " Watch",
    );
  }

  private async startOn(player: { userid: number; username: string }): Promise<void> {
    let started: { watch: WatchRow; started: boolean };
    try {
      started = await startWatching(player.userid);
    } catch (err) {
      this.options.say(`Could not start watching ${player.username}: ${errorWords(err)}`);
      return;
    }
    if (started.started) this.options.say(`Watching ${player.username}. They are not told.`);
    await this.refresh();
    this.options.navigate(started.watch.id);
  }

  // ---- The list -------------------------------------------------------------------

  private renderList(): void {
    const running = this.watches.filter((w) => w.stoppedAt === null);
    const stopped = this.watches.filter((w) => w.stoppedAt !== null);
    const row = (w: WatchRow) =>
      h(
        "li",
        { attrs: { "data-watch": String(w.id) } },
        h(
          "div",
          { class: `row pw-row${w.id === this.openId ? " is-open" : ""}` },
          h(
            "span",
            { class: "row-main" },
            h("span", { class: "row-title" }, `${w.username} (#${w.userid})`),
            h(
              "span",
              { class: "row-meta" },
              w.stoppedAt
                ? `${dateTime(w.startedAt)} – ${dateTime(w.stoppedAt)} · ${plural(w.events, "line")} · deleted ${dateTime(w.deleteAt)}`
                : `since ${dateTime(w.startedAt)} (${ago(w.startedAt)}) · ${plural(w.events, "line")}`,
            ),
          ),
          w.stoppedAt === null ? h("span", { class: "chip chip-good" }, "Running") : h("span", { class: "chip chip-quiet" }, "Stopped"),
          h(
            "button",
            { class: "button quiet", attrs: { type: "button", "data-action": "open-watch" }, onClick: () => this.options.navigate(w.id) },
            "Open",
          ),
          w.stoppedAt === null
            ? h("button", { class: "button quiet", attrs: { type: "button", "data-action": "stop-watch" }, onClick: () => void this.stop(w) }, "Stop")
            : null,
        ),
      );
    replace(
      this.list,
      h("h3", {}, "Running"),
      running.length
        ? h("ul", { class: "rows" }, ...running.map(row))
        : h("p", { class: "note" }, "Nobody is being watched. Open a player in Find a player and press Watch."),
      h("h3", {}, `Stopped (kept ${this.keepDays} days)`),
      stopped.length ? h("ul", { class: "rows" }, ...stopped.map(row)) : h("p", { class: "note" }, "No stopped watches."),
    );
  }

  private async stop(w: WatchRow): Promise<void> {
    try {
      await stopWatching(w.id);
    } catch (err) {
      this.options.say(`Could not stop the watch on ${w.username}: ${errorWords(err)}`);
      return;
    }
    this.options.say(`Stopped watching ${w.username}. The feed is kept ${this.keepDays} days.`);
    await this.refresh();
    if (this.openId === w.id) await this.openWatch(w.id);
  }

  // ---- The mouse switch -------------------------------------------------------------

  private renderMouse(state: MouseCheckState): void {
    const share = Math.round(state.stillShare * 100);
    replace(
      this.mouse,
      h("h3", {}, "Mouse check"),
      h(
        "p",
        { class: "hint" },
        `On a PC, the game notes whether the mouse moved before each click. Off: record only (the Suspicious play report shows ` +
          `players with ${state.reportMinClicks}+ PC clicks). On: a picture check once a day for a player with ` +
          `${count(state.minClicks)}+ PC clicks and ${share}% or more of them without the mouse moving first. ` +
          `Touch is never judged. The numbers are placeholders until a week of report data is in.`,
      ),
      h(
        "div",
        { class: "pw-switch-row" },
        h("span", { class: `chip ${state.on ? "chip-warn" : "chip-quiet"}`, attrs: { "data-mouse-check": state.on ? "on" : "off" } }, state.on ? "On: picture checks" : "Off: record only"),
        h(
          "button",
          {
            class: "button quiet",
            attrs: { type: "button", "data-action": "mouse-check", "aria-pressed": String(state.on) },
            onClick: () => void this.switchMouse(!state.on),
          },
          state.on ? "Turn off" : "Turn on",
        ),
        state.updatedAt ? h("span", { class: "hint" }, `Changed ${dateTime(state.updatedAt)}`) : null,
      ),
    );
  }

  private async switchMouse(on: boolean): Promise<void> {
    try {
      const answer = await setMouseCheck(on);
      this.renderMouse(answer.mouseCheck);
      this.options.say(on ? "Mouse check on: picture checks past the line." : "Mouse check off: record only.");
    } catch (err) {
      this.options.say(`Could not switch the mouse check: ${errorWords(err)}`);
    }
  }

  // ---- One watch --------------------------------------------------------------------

  private async openWatch(id: number | null): Promise<void> {
    const seq = ++this.openSeq;
    this.link?.stop();
    this.link = null;
    this.openId = id;
    this.open = null;
    this.renderList();
    if (id === null) {
      replace(this.panel);
      return;
    }
    replace(this.panel, h("div", { class: "picked-card" }, h("div", { class: "skeleton" })));
    const buffered: WatchFeedEvent[] = [];
    let ready = false;
    // The socket first, so nothing done while the stored feed is read is missed (the same line twice is shown once).
    let watch: WatchRow | null = this.watches.find((w) => w.id === id) ?? null;
    if (watch && watch.stoppedAt === null) this.connect(watch.userid, (event) => (ready ? this.add(event) : void buffered.push(event)));
    let answer: { watch: WatchRow; feed: WatchFeedEvent[] };
    try {
      answer = await fetchWatch(id);
    } catch (err) {
      if (seq === this.openSeq) replace(this.panel, h("p", { class: "form-error" }, `Could not open the watch: ${errorWords(err)}`));
      return;
    }
    if (seq !== this.openSeq) return;
    watch = answer.watch;
    if (watch.stoppedAt === null && !this.link) this.connect(watch.userid, (event) => (ready ? this.add(event) : void buffered.push(event)));
    this.open = { watch, events: [], keys: new Set() };
    for (const event of [...answer.feed, ...buffered]) this.take(event);
    ready = true;
    this.renderPanel();
  }

  private connect(userid: number, onEvent: (event: WatchFeedEvent) => void): void {
    const link = new WatchLink({
      userid,
      ticket: () => watchTicket(userid),
      onEvent,
      onState: (state) => {
        if (this.link !== link) return;
        this.linkState = state;
        if (this.open) this.renderPanel();
        if (state === "stopped") void this.refresh();
      },
    });
    this.link = link;
    this.linkState = "connecting";
    link.start();
  }

  private take(event: WatchFeedEvent): boolean {
    if (!this.open) return false;
    const key = eventKey(event);
    if (this.open.keys.has(key)) return false;
    this.open.keys.add(key);
    this.open.events.push(event);
    return true;
  }

  /** A pushed line: shown at once (a burst is drawn once a frame). */
  private add(event: WatchFeedEvent): void {
    if (!this.take(event)) return;
    if (this.renderTimer) return;
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = 0;
      this.renderPanel();
    }, 16);
  }

  private renderPanel(): void {
    const open = this.open;
    if (!open) return;
    const { watch } = open;
    const now = Date.now();
    const endMs = watch.stoppedAt ? Date.parse(watch.stoppedAt) : now;
    const rows = feedRows(open.events);
    const figures = feedFigures(rows, Date.parse(watch.startedAt), endMs);
    const hours = actionsByHour(rows, endMs);
    const peak = Math.max(1, ...hours.map((hour) => hour.actions));
    const listed = this.mapOnly ? timelineRows(rows) : rows;
    const shown = listed.slice(-FEED_SHOWN).reverse();
    const state = this.linkState;
    const stateWord = watch.stoppedAt ? "Stopped" : STATE_WORDS[state];
    const stateTone = watch.stoppedAt ? "chip-quiet" : state === "live" ? "chip-good" : "chip-warn";

    replace(
      this.panel,
      h(
        "div",
        { class: "picked-card pw-card" },
        h(
          "div",
          { class: "picked-head" },
          h(
            "div",
            { class: "row-main" },
            h("strong", { class: "mod-name" }, `${watch.username} (#${watch.userid})`),
            h(
              "span",
              { class: "row-meta" },
              watch.stoppedAt
                ? `Watched ${dateTime(watch.startedAt)} – ${dateTime(watch.stoppedAt)} · deleted ${dateTime(watch.deleteAt)}`
                : `Watching since ${dateTime(watch.startedAt)} (${ago(watch.startedAt, now)}). They are not told.`,
            ),
          ),
          h("span", { class: `chip ${stateTone}`, attrs: { "data-watch-state": watch.stoppedAt ? "stopped" : state } }, stateWord),
          watch.stoppedAt === null
            ? h(
                "a",
                {
                  class: "button quiet",
                  attrs: { href: liveYardHref(watch.userid), target: "_blank", rel: "noopener", "data-action": "live-yard" },
                },
                icon("home", 16),
                " Live yard",
              )
            : null,
          h("button", { class: "button quiet", attrs: { type: "button" }, onClick: () => this.options.openPlayer(watch.userid) }, "Account"),
          watch.stoppedAt === null
            ? h("button", { class: "button mod-ban", attrs: { type: "button", "data-action": "stop-watch" }, onClick: () => void this.stop(watch) }, "Stop")
            : null,
          h("button", { class: "button quiet", attrs: { type: "button" }, onClick: () => this.options.navigate(null) }, "Close"),
        ),
        h(
          "div",
          { class: "figures pw-figures" },
          figure("Actions", count(figures.actions), `${count(figures.lastHour)} in the last hour`),
          figure("Per hour", figures.perHour.toFixed(1), "while watched"),
          figure("Middle gap", figures.medianGapS === null ? "–" : gapWords(figures.medianGapS), "between actions"),
          figure(
            "Mouse not moved",
            figures.clicks ? `${Math.round((figures.still / figures.clicks) * 100)}%` : "–",
            figures.clicks ? `${count(figures.still)} of ${plural(figures.clicks, "PC click")}` : "no PC clicks yet",
          ),
        ),
        h(
          "div",
          { class: "pw-hours", attrs: { role: "img", "aria-label": "Actions in each of the last 24 hours" } },
          ...hours.map((hour) =>
            h(
              "span",
              {
                class: `pw-hour${hour.actions ? "" : " is-empty"}`,
                attrs: {
                  title: `${String(new Date(hour.start).getHours()).padStart(2, "0")}:00 · ${plural(hour.actions, "action")}`,
                  style: `--fill:${Math.round((hour.actions / peak) * 100)}%`,
                },
              },
            ),
          ),
        ),
        h("p", { class: "hint pw-hours-caption" }, "Actions in each of the last 24 hours (your time), oldest on the left."),
        h(
          "div",
          { class: "pw-feed-tools" },
          h(
            "div",
            { class: "segmented pw-filter", attrs: { role: "group", "aria-label": "Lines shown" } },
            h("button", { class: "seg", attrs: { type: "button", "aria-pressed": String(!this.mapOnly), "data-action": "feed-all" }, onClick: () => this.showMapOnly(false) }, "All lines"),
            h(
              "button",
              { class: "seg", attrs: { type: "button", "aria-pressed": String(this.mapOnly), "data-action": "feed-map" }, onClick: () => this.showMapOnly(true) },
              `Map timeline (${count(figures.mapMoves)} looks)`,
            ),
          ),
          h("span", { class: "hint" }, this.mapOnly
              ? "The map timeline: map areas read, yards and camps looked at, takeover prices asked, attack starts and takeovers with their target. Each gap counts from the line before."
              : "Map lines: map areas read, yards and camps looked at, takeover prices asked. Gaps on a map line count from the map line or action before it."),
        ),
        listed.length
          ? h(
              "div",
              { class: "table-wrap pw-feed" },
              h(
                "table",
                {},
                h(
                  "thead",
                  {},
                  h("tr", {}, h("th", {}, "Time"), h("th", {}, "Gap"), h("th", {}, "What"), h("th", {}, "Device"), h("th", {}, "Mouse before click")),
                ),
                h("tbody", {}, ...shown.map((row) => feedLine(row))),
              ),
            )
          : h(
              "p",
              { class: "note" },
              this.mapOnly
                ? "No map moves yet. They show here as the player opens the map."
                : watch.stoppedAt
                  ? "No actions while it ran."
                  : "No actions yet. New ones show here as they happen.",
            ),
        listed.length > FEED_SHOWN ? h("p", { class: "hint" }, `The newest ${FEED_SHOWN} of ${count(listed.length)} lines.`) : null,
      ),
    );
  }

  private showMapOnly(on: boolean): void {
    this.mapOnly = on;
    this.renderPanel();
  }

  /** The page left this tab: the live feed closes. */
  leave(): void {
    this.link?.stop();
    this.link = null;
  }
}

const figure = (label: string, value: string, sub: string): HTMLElement =>
  h("div", { class: "figure" }, h("span", { class: "figure-label" }, label), h("span", { class: "figure-value" }, value), h("span", { class: "figure-sub hint" }, sub));

const clock = (at: number): string => {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
};

const feedLine = (row: FeedRow): HTMLElement => {
  const { event } = row;
  if (event.kind === "attacked") {
    return h(
      "tr",
      { class: "pw-attacked" },
      h("th", {}, clock(event.at)),
      h("td", {}, ""),
      h("td", { class: "pw-what" }, `Attacked by ${event.detail}`),
      h("td", {}, ""),
      h("td", {}, ""),
    );
  }
  if (event.kind === "map") {
    return h(
      "tr",
      { class: "pw-map" },
      h("th", {}, clock(event.at)),
      h("td", {}, row.gapS === null ? "–" : `+${gapWords(row.gapS)}`),
      h("td", { class: "pw-what", attrs: { title: event.route } }, h("span", { class: "chip chip-info pw-map-chip" }, "Map"), ` ${event.detail || event.route}`),
      h("td", {}, row.device ? `Device ${row.device} · ${deviceWord(event.device)}${row.network ? ` · ${row.network}` : ""}` : ""),
      h("td", {}, h("span", { class: "pw-press is-quiet" }, "–")),
    );
  }
  const press = inputWords(event.input);
  const cells: Child[] = [
    h("th", {}, clock(event.at)),
    h("td", {}, row.gapS === null ? "–" : `+${gapWords(row.gapS)}`),
    h("td", { class: "pw-what", attrs: { title: event.route } }, event.detail || event.route),
    h("td", {}, `Device ${row.device} · ${deviceWord(event.device)}${row.network ? ` · ${row.network}` : ""}`),
    h("td", {}, h("span", { class: `pw-press is-${press.tone}`, attrs: { "data-input": event.input || "none" } }, press.text)),
  ];
  return h("tr", {}, ...cells);
};
