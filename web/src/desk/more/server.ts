import { bucketCount, changeMaintenance, fetchErrors, fetchHealth, fetchMaintenancePanel, type AdminHealthReport, type BucketTotals, type MaintenancePanelView } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { bytes, count, longDuration, ms, percent, plural } from "../../admin/format";
import { clock, maintenanceSentence } from "../../admin/maintenance";
import { topItems, type TopItem } from "../../admin/problems";
import { backupLevel, containerLevel, diskLevel, nextBackup, serviceName } from "../../admin/sections";
import { errorWords } from "../../admin/shiny";
import { draftField, touches, type Desk, type Topics } from "../frame";
import { btn, copyText, errorBox, ic, link, quiet, Region, when } from "../parts";
import { moreHash } from "../route";
import { Ask, card, field, fold, goToSetting, Page, pairs, segments, state, type Level } from "./page";
import { localInput, localTime, momentWords } from "./times";

/**
 * The server: what is wrong first, then the maintenance switch, then how each
 * part is. Health is read on opening, on a press and when the owner comes
 * back to the tab: nothing in the database says when it changes.
 */

interface Reading {
  readonly maintenance: MaintenancePanelView;
  readonly report: AdminHealthReport | null;
  readonly reportError: string | null;
  readonly errors: BucketTotals | null;
}

const upper = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const worst = (...levels: Level[]): Level => (levels.includes("bad") ? "bad" : levels.includes("warn") ? "warn" : "ok");

/** The switch: what players see now, and what they will notice when it changes. */
export class MaintenanceCard {
  readonly element: HTMLElement;
  private readonly now = new Region(h("div", { attrs: { role: "status" } }));
  private readonly foot = h("div", { class: "form" });
  private readonly minutesBox = new Region(h("div", {}));
  private readonly message: HTMLTextAreaElement;
  private readonly backAt: HTMLInputElement;
  private readonly press: Ask;
  private readonly words: Ask;
  private panel: MaintenancePanelView | null = null;
  private arrivedAt = 0;
  private minutes = 5;
  private timer = 0;

  constructor(
    private readonly desk: Desk,
    private readonly changed: (panel: MaintenancePanelView) => void,
  ) {
    const back = (): void => {
      this.press.back();
      this.words.back();
    };
    this.message = draftField(desk, "maintenance:message", h("textarea", { attrs: { id: "maint-message", rows: "2" } }), "", back);
    this.backAt = draftField(desk, "maintenance:back", h("input", { attrs: { id: "maint-back", type: "datetime-local" } }), "", back);
    this.press = new Ask("maint", { label: "Turn on", question: "", yes: "", run: () => Promise.resolve() });
    this.words = new Ask("maint-words", { label: "Change the words", question: "", yes: "", run: () => Promise.resolve() });
    this.foot.append(
      field("Message to players", this.message, "Empty: the usual words."),
      field("Back at, your time", this.backAt, "Can be left empty. Players see it in their own time. It does not turn maintenance off by itself."),
      this.minutesBox.element,
      this.press.element,
      this.words.element,
    );
    this.element = card("Maintenance", this.now.element, this.foot);
    this.element.dataset["at"] = "maintenance";
  }

  stop(): void {
    window.clearInterval(this.timer);
  }

  private left(): number {
    return this.panel?.on ? Math.max(0, this.panel.remainingMs - (Date.now() - this.arrivedAt)) : 0;
  }

  show(panel: MaintenancePanelView): void {
    const first = this.panel === null;
    const turned = this.panel?.on !== panel.on;
    this.panel = panel;
    this.arrivedAt = Date.now();
    if (first) this.minutes = panel.limits.defaultMinutes;
    this.message.maxLength = panel.limits.messageMax;
    this.message.placeholder = panel.limits.defaultMessage;
    if (turned && !this.desk.drafts.has("maintenance:message")) this.message.value = panel.on ? panel.message : "";
    if (turned && !this.desk.drafts.has("maintenance:back")) this.backAt.value = panel.on && panel.backAt ? localInput(panel.backAt) : "";
    this.draw();
    window.clearInterval(this.timer);
    if (this.left() > 0) this.timer = window.setInterval(() => this.draw(), 1_000);
  }

  private said(): { message: string; backAt: string | null } {
    const at = localTime(this.backAt.value);
    return { message: this.message.value.trim(), backAt: at === null ? null : new Date(at).toISOString() };
  }

  private async send(change: Parameters<typeof changeMaintenance>[0], done: string): Promise<void> {
    const panel = await changeMaintenance(change);
    for (const [key, field] of [["maintenance:message", this.message], ["maintenance:back", this.backAt]] as const) {
      this.desk.drafts.delete(key);
      field.value = "";
    }
    this.panel = null;
    this.show(panel);
    this.desk.say(done);
    this.changed(panel);
  }

  private draw(): void {
    const panel = this.panel!;
    const left = this.left();
    if (panel.on && left === 0) window.clearInterval(this.timer);
    this.element.classList.toggle("is-on", panel.on);
    this.now.show([panel.on, clock(left), panel.message, panel.backAt, panel.startedAt], () => [
      h("p", { class: "big" }, maintenanceSentence(panel, left)),
      panel.on
        ? pairs(["Players see", panel.message], ["Back at", panel.backAt ? momentWords(panel.backAt) : "No time given"], ["On since", panel.startedAt ? momentWords(panel.startedAt) : null])
        : quiet("While it is on only you can sign in. Players in the game see a countdown and are then signed out. It stays on until you turn it off."),
    ]);
    this.minutesBox.show([panel.on, this.minutes, panel.limits.minutes], () =>
      panel.on
        ? []
        : [
            h(
              "fieldset",
              {},
              h("legend", {}, "Players in the game get"),
              segments("Countdown", "maint-minutes", panel.limits.minutes.map((n) => [String(n), `${n} min`] as const), String(this.minutes), (value) => {
                this.minutes = Number(value);
                this.press.back();
                this.draw();
              }),
            ),
          ],
    );
    const minutes = this.minutes;
    if (panel.on) {
      this.press.with({
        label: left > 0 ? "Turn off and stop the countdown" : "Turn off",
        question: "Turn maintenance off?",
        lines: [left > 0 ? "The countdown stops and players stay in the game." : "Everyone can sign in and play again."],
        yes: "Yes, turn off",
        look: "primary",
        run: () => this.send({ action: "off" }, "Maintenance is off. Everyone can play."),
      });
    } else {
      this.press.with({
        label: "Turn on",
        question: `Turn maintenance on, with ${minutes} min to finish?`,
        lines: ["From now on nobody else can sign in.", `Players in the game see your message and a countdown of ${minutes} min.`, "At the end they are signed out. Attacks still going on then are cut off.", "It stays on until you turn it off."],
        yes: "Yes, turn on",
        look: "danger",
        run: () => this.send({ action: "on", ...this.said(), minutes }, "Maintenance is on."),
      });
    }
    this.words.element.hidden = !panel.on;
    this.words.with({ label: "Change the words", question: "Show players these words and this time?", yes: "Yes, change them", look: "", run: () => this.send({ action: "on", ...this.said() }, "Players see the new words.") });
  }
}

const STATE_WORDS: Readonly<Record<string, string>> = { running: "Running", exited: "Stopped", restarting: "Starting again", paused: "Paused", dead: "Stopped" };

/** One line for each part the owner cares about. */
export const healthRows = (report: AdminHealthReport, now = Date.now()): HTMLElement[] => {
  const { server, database, redis, responseTimes: rt, disks, disksFrom, host, backups } = report.health;
  const slow = rt.p50Ms !== null && rt.p50Ms > 500;
  const old = host?.stale ? "An old reading: the machine stopped reporting." : null;
  const small = (...words: (string | null)[]): Child => {
    const text = words.filter(Boolean).join(" ");
    return text ? h("small", {}, text) : null;
  };
  const fullest = disks.length ? disks.reduce((a, b) => ((b.usedPercent ?? -1) > (a.usedPercent ?? -1) ? b : a)) : null;
  const newest = backups?.newest ?? null;
  const backup = backups ? worst(backupLevel(newest?.ageHours ?? null, newest !== null), host?.stale ? "warn" : "ok") : "warn";
  return [
    state(
      rt.serverErrors > 0 || slow ? "warn" : "ok",
      "Game server",
      slow ? "Slow" : "Running",
      small(rt.requests ? `Usually answers in ${ms(rt.p50Ms)}.` : `Nobody asked anything in the last ${rt.windowMinutes} min.`, `${upper(plural(rt.serverErrors, "failed request"))} in the last ${rt.windowMinutes} min.`),
      small(`Up for ${longDuration(server.uptimeSeconds)}, ${server.version.release ? `version ${server.version.release}` : "a test copy, not a release"}.`),
    ),
    state(database.ok ? "ok" : "bad", "Database", database.ok ? "Working" : "Not answering", small(database.ok ? `${bytes(database.sizeBytes)} stored.` : "Players cannot load or save their yards.")),
    state(redis.ok ? "ok" : "bad", "Sign-in and chat", redis.ok ? "Working" : "Not answering", small(redis.ok ? null : "Players cannot sign in and chat is down.")),
    fullest
      ? state(worst(diskLevel(fullest), host?.stale && disksFrom === "host" ? "warn" : "ok"), "Disk", `${percent(fullest.usedPercent)} full`, small(`${bytes(fullest.availableBytes)} free of ${bytes(fullest.totalBytes)}.`, disksFrom === "host" ? old : "Only the disk with the logs can be seen from here."))
      : state("warn", "Disk", "Not known", small("The machine has not reported it.")),
    backups
      ? state(backup, "Backups", !newest ? "None found" : backup === "ok" ? "Up to date" : backup === "warn" ? "Late" : "Overdue", small(newest?.at ? `Last one ${when(newest.at, now)} (${bytes(newest.sizeBytes)}).` : null, `Next one ${nextBackup(now).toLowerCase()}, by itself.`), small(`${upper(plural(backups.count, "backup"))} kept for 14 days, ${bytes(backups.totalBytes)} in all.`, old))
      : state("warn", "Backups", "Not known", small("The machine has not reported them.")),
    host
      ? state(host.stale ? "bad" : "ok", "The machine", host.stale ? "Stopped reporting" : "Reporting", small(host.stale ? `Last heard ${when(host.generatedAt, now)}.` : `${bytes(host.memory.availableBytes)} of ${bytes(host.memory.totalBytes)} memory free.`))
      : state("bad", "The machine", "Not reporting", small("Without its report this page cannot see the backups, the whole disk or the server's parts.")),
    state(report.telegram ? "ok" : "warn", "Alerts to your phone", report.telegram ? "On" : "Off", small(report.telegram ? null : "Problems only show here.")),
  ];
};

/** What is wrong, each with what to do. Commands are for the server, one press to copy. */
export const problemList = (items: readonly TopItem[], desk: Desk): HTMLElement =>
  h(
    "ul",
    { class: "problems" },
    ...items.map((item) =>
      h(
        "li",
        { class: `is-${item.level}` },
        h("h3", {}, ic("warn"), h("span", {}, item.title)),
        h("p", {}, item.detail),
        item.steps.length
          ? h(
              "details",
              { attrs: { "data-key": `do-${item.title}` } },
              h("summary", {}, "What to do"),
              h("ol", { class: "effects" },
              ...item.steps.map((step) =>
                h(
                  "li",
                  {},
                  step.text,
                  step.command
                    ? h("div", { class: "cmd" }, h("code", {}, step.command), btn("Copy", () => void copyText(step.command!).then((ok) => desk.say(ok ? "Copied." : "This browser did not let the page copy.")), { look: "small", attrs: { "aria-label": `Copy: ${step.command}` } }))
                    : null,
                ),
              )),
            )
          : null,
        item.section === "errors" ? h("p", {}, link(moreHash("errors"), "Open the errors")) : null,
      ),
    ),
  );

export class ServerPage extends Page<Reading> {
  private readonly problems = new Region(h("div", {}));
  private readonly health = new Region(h("div", {}));
  private readonly more = new Region(h("div", {}));
  private readonly maintenance: MaintenanceCard;

  constructor(
    desk: Desk,
    private at: string | null,
  ) {
    super(desk, { id: "server", topics: ["settings"], onReturn: true, lede: null });
    this.maintenance = new MaintenanceCard(desk, (panel) => this.value && (this.value = { ...this.value, maintenance: panel }));
  }

  override leave(): void {
    super.leave();
    this.maintenance.stop();
  }

  override refresh(topics: Topics): Promise<void> {
    // A setting was changed: only the switch is read, not the whole health.
    if (topics === "all" || !this.value || !touches(topics, "settings")) return super.refresh(topics);
    return fetchMaintenancePanel().then(
      (maintenance) => !this.gone && this.take({ ...this.value!, maintenance }),
      () => undefined,
    ) as Promise<void>;
  }

  protected async fetch(): Promise<Reading> {
    let reportError: string | null = null;
    const [maintenance, report, errors] = await Promise.all([
      fetchMaintenancePanel(),
      fetchHealth().catch((err: unknown) => {
        reportError = errorWords(err);
        return null;
      }),
      fetchErrors("all", "last").then(({ buckets }) => buckets ?? null, () => null),
    ]);
    return { maintenance, report, reportError, errors };
  }

  protected parts(): Child[] {
    return [this.problems.element, this.maintenance.element, this.health.element, this.more.element];
  }

  protected draw({ maintenance, report, reportError, errors }: Reading): void {
    this.maintenance.show(maintenance);
    const wrong = report ? topItems(report) : [];
    this.problems.show([wrong, reportError], () => [
      reportError ? errorBox(`The server's health could not be read: ${reportError}`, () => void this.again()) : null,
      wrong.length ? problemList(wrong, this.desk) : report ? h("p", { class: "allgood" }, ic("ok"), "The server is fine.") : null,
    ]);
    const action = bucketCount(errors, "all", "action");
    this.health.show([report, action], () =>
      report
        ? [
            card(
              "How each part is",
              h(
                "ul",
                { class: "states" },
                ...healthRows(report),
                state(
                  action === null || action.groups ? "warn" : "ok",
                  "Errors in the game's code",
                  action === null ? "Could not be counted" : action.groups ? `${count(action.groups)} to look at` : "None",
                  h("p", {}, link(moreHash("errors"), "Open the errors")),
                ),
              ),
              h("div", { class: "row foot" }, btn("Check again", () => void this.again(), { key: "check" }), h("small", {}, `Checked ${when(report.health.generatedAt)}`)),
            ),
          ]
        : [],
    );
    this.more.show([report], () => (report ? [this.partsFold(report), technical(report)] : []));
    goToSetting(this.body, this.at);
    this.at = null;
  }

  private partsFold({ health: { host }, openAlerts }: AdminHealthReport): HTMLElement {
    const alerts = Object.values(openAlerts);
    return fold(
      "The programs on it",
      "parts",
      host?.containers?.length
        ? h(
            "ul",
            { class: "states" },
            ...host.containers.map((one) => {
              const setup = one.service === "db-init";
              const value = setup ? (one.exitCode ? "Failed" : "Done") : one.health === "unhealthy" ? "Unwell" : (STATE_WORDS[one.state] ?? upper(one.state));
              return state(containerLevel(one), serviceName(one.service), value, h("small", {}, setup ? "Runs once when the server starts." : `Since ${when(one.startedAt)}${one.restartCount ? `, started again by itself ${plural(one.restartCount, "time")}` : ""}${one.oomKilled ? ", ran out of memory" : ""}.`));
            }),
          )
        : quiet("The machine did not say which programs are running."),
      alerts.length ? h("h3", { class: "h3" }, "Alerts sent to your phone, not fixed yet") : null,
      alerts.length ? h("ul", { class: "log" }, ...alerts.map((alert) => h("li", {}, h("strong", {}, alert.title), h("small", {}, `Since ${when(new Date(alert.since).toISOString())}`)))) : null,
    );
  }
}

const technical = ({ health }: AdminHealthReport): HTMLElement => {
  const { server, database, redis, responseTimes, host, disksFrom, backups } = health;
  const { memory } = server;
  return fold(
    "For an engineer",
    "technical",
    pairs(
      ["Server started", when(server.startedAt)],
      ["Commit", server.version.commit?.slice(0, 10) ?? null],
      ["Combat rules", server.rulesVersion],
      ["Runtime", server.runtime],
      ["Server memory", `${bytes(memory.containerUsedBytes ?? memory.rssBytes)}${memory.containerLimitBytes ? ` of ${bytes(memory.containerLimitBytes)}` : ""}, heap ${bytes(memory.heapUsedBytes)}`],
      ["Database", database.ok ? `ping ${ms(database.pingMs)}` : (database.error ?? "no answer")],
      ["Redis", redis.ok ? `${bytes(redis.usedMemoryBytes)}${redis.maxMemoryBytes ? ` of ${bytes(redis.maxMemoryBytes)}` : ", no limit"}, ping ${ms(redis.pingMs)}` : (redis.error ?? "no answer")],
      ["Answer times", `usual ${ms(responseTimes.p50Ms)}, slowest 5% ${ms(responseTimes.p95Ms)}, slowest ${ms(responseTimes.maxMs)}`],
      ["Machine", host ? `${host.hostname}, up ${longDuration(host.uptimeSeconds ?? 0)}` : "no report"],
      ["Load, 1, 5 and 15 min", host ? host.load.map((n) => (n === null ? "?" : n.toFixed(2))).join(", ") : null],
      ["Swap free", host ? bytes(host.memory.swapFreeBytes) : null],
      ["Disk seen from", disksFrom === "host" ? "the machine" : disksFrom === "container" ? "inside the game server" : null],
      ["Newest backup file", backups?.newest?.name ?? null],
      ["Half-written backups", backups?.partialCount ? `${count(backups.partialCount)}, harmless once a newer one is finished` : null],
    ),
  );
};
