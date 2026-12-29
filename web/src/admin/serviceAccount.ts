import "./serviceAccount.css";
import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { ago, dateTime } from "./format";
import { figure, statusList, statusRow } from "./sections";
import { errorWords } from "./shiny";

/**
 * The Service account page (owner, 22 Dec 2026), a tab of Player support:
 * the switch (off, suggest only, on), how it is doing, the reports it left
 * for the owner, what it suggests, and everything it did.
 *
 *   GET  /api/:apiVersion/admin/serviceaccount?before=<log id>
 *   POST /api/:apiVersion/admin/serviceaccount   { mode }
 *
 * (server: `controllers/admin/serviceAccount.ts`,
 * docs/design/service-account.md).
 */

const ADDRESS = "/api/:apiVersion/admin/serviceaccount";

export type ServiceMode = "off" | "suggest" | "on";

export interface ServiceState {
  mode: ServiceMode;
  modeChangedAt: string | null;
  setup: { claudeKey: boolean; serviceKey: boolean };
  spend: {
    month: string;
    usedUsd: number;
    limitUsd: number;
    /** Reports and suggestions together, and the most they may use. */
    othersUsd: number;
    othersLimitUsd: number;
    /** `share`: what reports and suggestions may use is gone; `limit`: all of it is. */
    reached: "share" | "limit" | null;
  };
  lastCheckAt: string | null;
  lastCheckResult: string;
  /** Reports that wait for Claude. */
  waiting: number;
  keyLastUsedAt: string | null;
  replies: { id: string; name: string; text: string; approved: boolean }[];
}

export interface ServiceItem {
  reportId: number;
  preview: string;
  category: string | null;
  reason: string;
  note: string;
  at: string;
}

export interface ServiceLogEntry {
  id: number;
  at: string;
  actor: "check" | "key" | "owner";
  action: string;
  reportId: number | null;
  summary: string;
}

export interface ServiceLog {
  entries: ServiceLogEntry[];
  nextBefore: number | null;
}

export interface ServicePage {
  state: ServiceState;
  waiting: ServiceItem[];
  suggested: ServiceItem[];
  log: ServiceLog;
}

export interface ServiceCalls {
  fetch(): Promise<Envelope<ServicePage>>;
  older(before: number): Promise<Envelope<{ log: ServiceLog }>>;
  change(mode: ServiceMode): Promise<Envelope<ServicePage>>;
}

const realCalls: ServiceCalls = {
  fetch: () => adminGet(ADDRESS),
  older: (before) => adminGet(ADDRESS, { before }),
  change: (mode) => adminPost(ADDRESS, { mode }),
};

const MODES: readonly { mode: ServiceMode; label: string; title: string; means: string; done: string }[] = [
  {
    mode: "off",
    label: "Off",
    title: "The service account is off",
    means: "It does nothing. Every report waits for you, and a release cannot start the maintenance countdown.",
    done: "Service account is off",
  },
  {
    mode: "suggest",
    label: "Suggest only",
    title: "The service account only suggests",
    means: "It reads new bug reports and suggests a cause, a repair and a reply on the new dashboard. Claude Code can read cases and run the maintenance countdown for a release, and changes nothing else.",
    done: "Service account only suggests now",
  },
  {
    mode: "on",
    label: "On",
    title: "The service account is on",
    means: "It reads new bug reports and suggests a cause, a repair and a reply on the new dashboard. Nothing is sent or changed by itself. Claude Code can also write what it found on a case, and use a standard reply you approved.",
    done: "Service account is on",
  },
];

const ACTORS: Readonly<Record<ServiceLogEntry["actor"], string>> = {
  check: "Claude's check",
  key: "Release script",
  owner: "You",
};

const dollars = (value: number): string => `$${value.toFixed(2)}`;

/** The most reports a list shows before "Show all". */
const SHORT_LIST = 5;

/** Log lines that stand out: the switch, the limit and maintenance. */
const LOUD: ReadonlySet<string> = new Set(["mode", "limit", "error", "maintenance-on", "maintenance-off"]);

/** What stops it from working, in the owner's words; empty when nothing does. */
export const troubles = (state: ServiceState): string[] => [
  ...(state.setup.claudeKey ? [] : ["The Claude API key is not on the game server yet, so bug reports are not checked."]),
];

/** Why it waits for next month. */
export const pausedWords = ({ spend }: ServiceState): string =>
  spend.reached === "share"
    ? `This month's $${spend.othersLimitUsd} for reports and suggestions is used up. New reports get no suggestion until next month. Discord tickets are still read.`
    : `This month's $${spend.limitUsd} for Claude is used up. New reports get no suggestion until next month.`;

export interface ServiceAccountOptions {
  readonly say: (message: string) => void;
  /** How many reports wait for the owner, for the tab's badge. */
  readonly onWaiting?: (count: number) => void;
  readonly confirm?: (question: string) => boolean;
  readonly now?: () => number;
  readonly calls?: ServiceCalls;
}

export class ServiceAccountView {
  readonly element = h("div", { class: "service" });
  private page: ServicePage | null = null;
  private loadError: string | null = null;
  private busy = false;
  /** The lists the owner opened in full, by title. */
  private readonly opened = new Set<string>();
  private readonly calls: ServiceCalls;
  private readonly now: () => number;

  constructor(private readonly options: ServiceAccountOptions) {
    this.calls = options.calls ?? realCalls;
    this.now = options.now ?? (() => Date.now());
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.take(await this.calls.fetch());
    } catch (err) {
      this.loadError = `Could not load the service account: ${errorWords(err)}`;
    }
    this.render();
  }

  private take(page: ServicePage): void {
    this.page = page;
    this.loadError = null;
    this.options.onWaiting?.(page.waiting.length);
  }

  private async set(mode: ServiceMode): Promise<void> {
    if (this.busy || !this.page || this.page.state.mode === mode) return;
    // Off is never asked about: it has to be quick.
    if (mode === "on") {
      const ask = this.options.confirm ?? ((words: string) => window.confirm(words));
      if (!ask("Switch the service account on? Claude Code can then write what it found on a case, change a report's status and send a standard reply you approved.")) return;
    }
    this.busy = true;
    this.render();
    try {
      this.take(await this.calls.change(mode));
      this.options.say(MODES.find((one) => one.mode === mode)!.done);
    } catch (err) {
      this.options.say(`Not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private async more(): Promise<void> {
    const before = this.page?.log.nextBefore;
    if (this.busy || !this.page || !before) return;
    this.busy = true;
    try {
      const { log } = await this.calls.older(before);
      this.page = { ...this.page, log: { entries: [...this.page.log.entries, ...log.entries], nextBefore: log.nextBefore } };
    } catch (err) {
      this.options.say(`Could not load more: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const page = this.page;
    const error = this.loadError ? h("p", { class: "form-error", attrs: { role: "alert" } }, this.loadError) : null;
    if (!page) {
      replace(this.element, error ?? h("div", { class: "skeleton" }));
      return;
    }
    replace(
      this.element,
      error,
      this.switchPanel(page.state),
      this.status(page.state),
      this.items(
        "Waiting for you",
        page.waiting,
        page.state.mode === "off" ? "Nothing is waiting." : "Nothing is waiting. Reports it is unsure about, or that are always yours, come here.",
      ),
      page.state.mode === "suggest"
        ? this.items("What it would do", page.suggested, "No suggestions yet. They come with the next new bug report.")
        : null,
      this.log(page.log),
      page.state.mode !== "suggest" && page.suggested.length
        ? this.items(
            "Earlier suggestions, not carried out",
            page.suggested,
            "",
            "From when it only suggested. These reports were not changed, so they are yours to handle.",
          )
        : null,
      this.replies(page.state),
    );
  }

  private switchPanel(state: ServiceState): HTMLElement {
    const current = MODES.find((one) => one.mode === state.mode)!;
    const problems = troubles(state);
    const paused = state.mode !== "off" && state.spend.reached !== null;
    return h(
      "section",
      { class: `panel service-switch is-${state.mode}${paused ? " is-paused" : ""}`, attrs: { "aria-labelledby": "service-switch-title" } },
      h("h2", { class: "section-title", attrs: { id: "service-switch-title" } }, paused ? "Bug report checks are paused" : current.title),
      h(
        "div",
        { class: "segmented", attrs: { role: "group", "aria-labelledby": "service-switch-title" } },
        ...MODES.map(({ mode, label }) =>
          h(
            "button",
            {
              class: "seg",
              attrs: {
                type: "button",
                "aria-pressed": String(mode === state.mode),
                "data-mode": mode,
                ...(this.busy ? { disabled: "" } : {}),
              },
              onClick: () => void this.set(mode),
            },
            label,
          ),
        ),
      ),
      h(
        "p",
        { class: "service-means", attrs: { role: "status" } },
        paused
          ? `${pausedWords(state)} To keep it from starting again, choose Off.`
          : current.means,
      ),
      problems.length ? h("ul", { class: "service-troubles" }, ...problems.map((words) => h("li", {}, words))) : null,
    );
  }

  private status(state: ServiceState): HTMLElement {
    const { usedUsd, limitUsd, othersUsd, othersLimitUsd, reached } = state.spend;
    const share = Math.min(100, (usedUsd / limitUsd) * 100);
    const level = reached ? "bad" : share >= 80 ? "warn" : "ok";
    const fill = h("span", { class: `meter-fill meter-${level}` });
    fill.style.width = `${share}%`;
    const approved = state.replies.filter((reply) => reply.approved).length;
    return h(
      "section",
      { class: "panel", attrs: { "aria-labelledby": "service-status-title" } },
      h("h2", { class: "section-title", attrs: { id: "service-status-title" } }, "How it is doing"),
      h(
        "div",
        { class: "figures" },
        figure(
          "Claude this month",
          `${dollars(usedUsd)} of $${limitUsd}`,
          h("span", {}, h("span", { class: "meter", attrs: { "aria-hidden": "true" } }, fill), `Reports and suggestions ${dollars(othersUsd)} of $${othersLimitUsd}`),
        ),
        figure(
          "Last check",
          state.lastCheckAt ? ago(state.lastCheckAt, this.now()) : "None yet",
          state.lastCheckResult || undefined,
        ),
        figure(
          "Waiting for Claude",
          String(state.waiting),
          state.mode === "off" ? "Switched off" : !state.setup.claudeKey ? "No Claude API key" : reached ? "Goes on next month, the limit is reached" : "Asked about a minute after they come in",
        ),
        figure("Replies approved", `${approved} of ${state.replies.length}`),
      ),
    );
  }

  private items(title: string, items: ServiceItem[], empty: string, hint?: string): HTMLElement {
    const shown = this.opened.has(title) ? items : items.slice(0, SHORT_LIST);
    return h(
      "section",
      { class: "panel", attrs: { "aria-label": title } },
      h("h2", { class: "section-title" }, title, items.length ? h("span", { class: "count" }, String(items.length)) : null),
      hint ? h("p", { class: "hint" }, hint) : null,
      items.length
        ? h(
            "ul",
            { class: "service-items" },
            ...shown.map((item) =>
              h(
                "li",
                {},
                h(
                  "a",
                  { class: "service-item", attrs: { href: `#bugs?bug=${item.reportId}` } },
                  h("span", { class: "service-item-head" }, h("strong", {}, `Report ${item.reportId}`), h("span", { class: "note" }, ago(item.at, this.now()))),
                  h("span", { class: "service-item-words" }, `“${item.preview}”`),
                  h("span", {}, item.reason),
                  item.note ? h("span", { class: "note" }, `Claude's note: ${item.note}`) : null,
                ),
              ),
            ),
          )
        : h("p", { class: "note" }, empty),
      shown.length < items.length
        ? h(
            "button",
            {
              class: "button quiet",
              attrs: { type: "button", "data-all": "" },
              onClick: () => {
                this.opened.add(title);
                this.render();
              },
            },
            `Show all ${items.length}`,
          )
        : null,
    );
  }

  private log(log: ServiceLog): HTMLElement {
    return h(
      "section",
      { class: "panel", attrs: { "aria-labelledby": "service-log-title" } },
      h("h2", { class: "section-title", attrs: { id: "service-log-title" } }, "Everything it did"),
      log.entries.length
        ? h(
            "ol",
            { class: "service-log" },
            ...log.entries.map((entry, i) => {
              // A check's reports stand under its own line; the time and name are not repeated.
              const above = log.entries[i - 1];
              const under = entry.actor === "check" && entry.reportId !== null && above?.actor === "check";
              const time = dateTime(entry.at);
              return h(
                "li",
                { class: under ? "is-under" : LOUD.has(entry.action) ? "is-loud" : "", attrs: { "data-action": entry.action } },
                h("time", { class: "note", attrs: { datetime: entry.at } }, under && above && dateTime(above.at) === time ? "" : time),
                h("span", { class: "service-log-who" }, under ? "" : ACTORS[entry.actor]),
                h(
                  "span",
                  { class: "service-log-what" },
                  entry.reportId === null ? null : h("a", { attrs: { href: `#bugs?bug=${entry.reportId}` } }, `Report ${entry.reportId}`),
                  entry.reportId === null ? null : ": ",
                  entry.summary,
                ),
              );
            }),
          )
        : h("p", { class: "note" }, "Nothing yet."),
      log.nextBefore
        ? h("button", { class: "button quiet", attrs: { type: "button", "data-more": "" }, onClick: () => void this.more() }, "Show older")
        : null,
    );
  }

  private replies(state: ServiceState): HTMLElement {
    return h(
      "section",
      { class: "panel", attrs: { "aria-labelledby": "service-replies-title" } },
      h("h2", { class: "section-title", attrs: { id: "service-replies-title" } }, "Standard replies"),
      h("p", { class: "hint" }, "Players see these from “The game team”. It can send no other words. To approve or change one, tell Claude in Claude Code; it counts from the next release."),
      statusList(
        ...state.replies.map((reply) =>
          statusRow(reply.approved ? "ok" : "warn", reply.name, reply.approved ? "Approved" : "Not approved", reply.text),
        ),
      ),
    );
  }
}
