import { ApiError } from "@/api/http";
import {
  fetchSuspicious,
  scanSuspiciousNow,
  sendBotCheck,
  type SuspiciousAnswer,
  type SuspiciousFlag,
  type SuspiciousGroup,
  type SuspiciousLoop,
  type SuspiciousPair,
  type SuspiciousPlayer,
  type SuspiciousResult,
} from "./api";
import { h, replace, type Child } from "./dom";
import { ago, count, dateTime } from "./format";
import { icon, type IconName } from "./icons";
import { errorWords } from "./shiny";

/**
 * The Suspicious play tab (owner, 1 Dec 2026): who may be using bots,
 * autoclickers or extra accounts, or loading the server, from the daily scan
 * (`server/src/services/suspicious/scan.ts`, just after 00:00 UTC = 08:00 in
 * Singapore) or Scan now (today so far). Five parts: scripts, long hours,
 * shared accounts, empire growth, server load. Each row says why, with the
 * numbers. Report only: the one action is Send bot check, pressed by the
 * owner, twice (once to arm, once to send). Networks and devices show as short
 * labels (Network N3, Device D2), never addresses.
 */

export interface SuspiciousOptions {
  say(message: string): void;
  /** Opens the player in Find a player. */
  openPlayer(userid: number): void;
}

const DEVICE_WORDS: Readonly<Record<string, string>> = {
  pc: "PC",
  phone: "phone",
  tablet: "tablet",
  script: "script client",
  other: "other client",
};
const deviceWord = (device: string | null): string => (device ? (DEVICE_WORDS[device] ?? device) : "");

/** How many rows a part shows before "Show all". */
const SHOWN = 8;
/** How long an armed Send bot check waits for the second press. */
const ARM_MS = 5_000;

export class SuspiciousSection {
  readonly element = h("div", { class: "suspicious" });
  private readonly head = h("div", { class: "sus-head" });
  private readonly body = h("div", { class: "sus-body" });
  private answer: SuspiciousAnswer | null = null;
  private scanId: number | null = null;
  private loadSeq = 0;
  private scanning = false;
  /** Players with a check waiting or sent from this page. */
  private pending = new Set<number>();

  constructor(private readonly options: SuspiciousOptions) {
    replace(
      this.element,
      h(
        "p",
        { class: "lede" },
        "Players who may be using bots, scripts or extra accounts, or loading the server. Report only: nothing happens to a player unless you press Send bot check.",
      ),
      this.head,
      this.body,
    );
  }

  async refresh(): Promise<void> {
    const seq = ++this.loadSeq;
    if (this.answer === null) replace(this.body, h("div", { class: "skeleton" }));
    let answer: SuspiciousAnswer;
    try {
      answer = await fetchSuspicious(this.scanId ?? undefined);
    } catch (err) {
      if (seq !== this.loadSeq) return;
      replace(this.body, h("p", { class: "form-error" }, `Could not load the scan: ${errorWords(err)}`));
      return;
    }
    if (seq !== this.loadSeq) return;
    this.show(answer);
  }

  private show(answer: SuspiciousAnswer): void {
    this.answer = answer;
    this.pending = new Set(answer.pending);
    this.renderHead();
    this.renderBody();
  }

  private async scanNow(button: HTMLButtonElement): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    button.disabled = true;
    button.classList.add("is-busy");
    button.textContent = "Scanning…";
    try {
      const answer = await scanSuspiciousNow();
      this.scanId = null;
      this.show(answer);
      this.options.say("Scanned today so far.");
    } catch (err) {
      this.options.say(
        err instanceof ApiError && err.status === 409 ? "A scan is already running. Try again in a moment." : `Scan failed: ${errorWords(err)}`,
      );
      this.renderHead();
    } finally {
      this.scanning = false;
    }
  }

  private renderHead(): void {
    const answer = this.answer;
    const scan = answer?.scan ?? null;
    const scanButton = h(
      "button",
      { class: "button primary", attrs: { type: "button", "data-action": "scan-now" } },
      icon("refresh", 16),
      " Scan now",
    );
    scanButton.addEventListener("click", () => void this.scanNow(scanButton));
    const picker = h(
      "select",
      { class: "input sus-picker", attrs: { "aria-label": "Scan to show" } },
      ...(answer?.scans ?? []).map((row) =>
        h(
          "option",
          { attrs: { value: String(row.id), ...(scan && row.id === scan.id ? { selected: "" } : {}) } },
          `${row.day} · ${row.partial ? "part day" : "full day"} · ${row.kind === "daily" ? "daily scan" : "Scan now"} ${dateTime(row.ranAt)}`,
        ),
      ),
    );
    picker.addEventListener("change", () => {
      this.scanId = Number(picker.value) || null;
      void this.refresh();
    });
    replace(
      this.head,
      h(
        "div",
        { class: "panel sus-status" },
        h(
          "div",
          { class: "sus-status-text" },
          scan
            ? h(
                "p",
                { class: "sus-when" },
                h("strong", {}, scan.partial ? `Today so far (${scan.result.coveredHours} of 24 hours UTC)` : `Full day ${scan.day} (UTC)`),
                ` · scanned ${ago(scan.ranAt)} (${dateTime(scan.ranAt)})`,
                scan.kind === "daily" ? " by the daily scan" : " with Scan now",
              )
            : h("p", { class: "sus-when" }, h("strong", {}, "No scan yet.")),
          h(
            "p",
            { class: "hint" },
            answer ? `The daily scan runs by itself at ${dateTime(answer.nextDailyAt)} and covers the whole day before (UTC).` : null,
          ),
        ),
        h("div", { class: "sus-status-actions" }, (answer?.scans.length ?? 0) > 1 ? picker : null, scanButton),
      ),
    );
  }

  private renderBody(): void {
    const scan = this.answer?.scan;
    if (!scan) {
      replace(this.body, h("p", { class: "note" }, "No scan has run yet. Press Scan now to scan today so far."));
      return;
    }
    const r = scan.result;
    const flags =
      r.scripts.even.length +
      r.scripts.noHousekeeping.length +
      r.scripts.agents.length +
      r.hours.long.length +
      r.shared.groups.length +
      r.shared.lockstep.length +
      r.shared.help.length +
      r.load.loops.length;
    replace(
      this.body,
      h(
        "div",
        { class: "figures sus-figures" },
        this.figure("chart", "Accounts seen", count(r.totals.accounts)),
        this.figure("server", "Requests", count(r.totals.requests)),
        this.figure("out", "Signed out", count(r.totals.signedOutRequests), `${count(r.totals.signedOutUnauth)} refused (401)`),
        this.figure("flag", "Flags", count(flags)),
      ),
      r.notes.length ? h("ul", { class: "sus-notes" }, ...r.notes.map((note) => h("li", { class: "hint" }, note))) : null,
      this.part(
        "1",
        "Scripts and autoclickers",
        "Even timing, clients that never do the browser's housekeeping, and non-browser clients.",
        [
          this.flagList(r, "Even timing", "20+ actions in a row, every gap at least 2 s and within 10% of the others.", r.scripts.even, false, "scripts.even"),
          this.flagList(r, "No housekeeping", "Over 2,000 yard, hatch and transfer calls with under 1% browser polls.", r.scripts.noHousekeeping, false, "scripts.noHousekeeping"),
          this.flagList(r, "Non-browser client", "20+ requests from a script, a headless browser or no agent.", r.scripts.agents, false, "scripts.agents"),
          this.flagList(r, "In-game checks raised", "The game's own bot check (even timing, 200 of one action an hour, Stay protected only).", r.scripts.botChecks, true, "scripts.botChecks"),
        ],
      ),
      this.part("2", "Long hours", "Hours with real actions, and tabs left open without play.", [
        this.flagList(r, "Long play", r.partial ? "Real actions in 3 of every 4 hours so far." : "Real actions in 18+ of 24 hours.", r.hours.long, false, "hours.long"),
        this.flagList(r, "Tab left open", "The game open 20+ hours with 6+ of them idle. Usually harmless.", r.hours.tabOpen, true, "hours.tabOpen"),
      ]),
      this.part("3", "Shared and extra accounts", "Accounts on one device or network, signing in together, or feeding each other helps.", [
        this.groupList(r, "One device or network", "2+ accounts on one device (network and browser), or 3+ on one network.", r.shared.groups, "shared.groups"),
        this.pairList(r, r.shared.lockstep),
        this.groupList(r, "Help-feeding groups", "3-15 accounts giving 70%+ of 10+ helps to each other over 7 days, with half of them new or two on one network.", r.shared.help, "shared.help"),
      ]),
      this.part(
        "4",
        "Empire growth",
        r.empire.now === "live" ? "The board now against the end of yesterday and a week before." : "The end of the day against the day before and a week before.",
        [
          this.flagList(r, r.partial ? "Biggest gains today" : "Biggest gains in the day", baseHint(r.empire.dayBase), r.empire.dayGains, true),
          this.flagList(r, "Biggest gains in a week", baseHint(r.empire.weekBase), r.empire.weekGains, true),
          this.flagList(r, "Big climbs", "Up 20+ places into the top 50.", r.empire.climbs, false, "empire.climbs"),
          this.flagList(r, "New accounts in the top 100", "Made in the last 14 days.", r.empire.newInTop, false, "empire.newInTop"),
        ],
      ),
      this.part("5", "Server load", "Looping tabs, 401 storms and the heaviest clients.", [
        this.loopList(r, r.load.loops),
        this.flagList(r, "Heaviest accounts", "The 10 accounts with the most requests; red past 40,000 (half the daily cap).", r.load.heaviest, true),
      ]),
    );
  }

  private figure(name: IconName, label: string, value: string, sub?: string): HTMLElement {
    return h(
      "div",
      { class: "figure" },
      h("span", { class: "figure-label" }, icon(name, 14), ` ${label}`),
      h("span", { class: "figure-value" }, value),
      sub ? h("span", { class: "figure-sub hint" }, sub) : null,
    );
  }

  private part(number: string, title: string, lede: string, lists: HTMLElement[]): HTMLElement {
    return h(
      "section",
      { class: "panel sus-part", attrs: { "data-part": number, "aria-labelledby": `sus-part-${number}` } },
      h("h2", { class: "section-title", attrs: { id: `sus-part-${number}` } }, `${number}. ${title}`),
      h("p", { class: "hint sus-part-lede" }, lede),
      ...lists,
    );
  }

  /** A list's heading, hint and rows, with "Show all" past {@link SHOWN}. */
  private list(title: string, hint: string, rows: HTMLElement[], informational = false, total = rows.length): HTMLElement {
    const shown = rows.slice(0, SHOWN);
    const more = rows.length - shown.length;
    const ul = h("ul", { class: "rows sus-rows" }, ...shown);
    const showAll = more
      ? h("button", { class: "button link", attrs: { type: "button" } }, `Show all ${count(rows.length)}`)
      : null;
    showAll?.addEventListener("click", () => {
      replace(ul, ...rows);
      showAll.remove();
    });
    return h(
      "div",
      { class: "sus-list" },
      h(
        "h3",
        { class: "sus-list-title" },
        title,
        h("span", { class: `chip ${rows.length && !informational ? "chip-warn" : "chip-quiet"}` }, count(total)),
      ),
      h("p", { class: "hint" }, hint),
      total > rows.length ? h("p", { class: "hint sus-cut" }, `The scan keeps the first ${count(rows.length)} of ${count(total)}.`) : null,
      rows.length ? ul : h("p", { class: "note sus-none" }, "Nobody."),
      showAll,
    );
  }

  private flagList(
    r: SuspiciousResult,
    title: string,
    hint: string,
    flags: SuspiciousFlag[],
    informational = false,
    key?: string,
  ): HTMLElement {
    return this.list(
      title,
      hint,
      flags.map((f) => this.playerRow(r, f.userid, f.why, `${title}: ${f.why}`, f.flagged)),
      informational,
      (key && r.listTotals?.[key]) || flags.length,
    );
  }

  private groupList(r: SuspiciousResult, title: string, hint: string, groups: SuspiciousGroup[], key: string): HTMLElement {
    return this.list(
      title,
      hint,
      groups.map((group) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": group.kind } },
          h(
            "div",
            { class: "row-top" },
            h("span", { class: "chip chip-quiet sus-label" }, icon(group.kind === "help" ? "gift" : "server", 14), ` ${group.label}`),
            group.device ? h("span", { class: "chip chip-quiet" }, deviceWord(group.device)) : null,
            h("span", { class: "row-title" }, `${count(group.size ?? group.userids.length)} accounts`),
          ),
          h("p", { class: "row-meta" }, group.why),
          h(
            "ul",
            { class: "sus-members" },
            ...group.userids.map((userid) => this.memberRow(r, userid, `${title} (${group.label}): ${group.why}`)),
          ),
          (group.size ?? 0) > group.userids.length
            ? h("p", { class: "hint" }, `The first ${count(group.userids.length)} of ${count(group.size!)} are listed.`)
            : null,
        ),
      ),
      false,
      r.listTotals?.[key] || groups.length,
    );
  }

  private pairList(r: SuspiciousResult, pairs: SuspiciousPair[]): HTMLElement {
    return this.list(
      "Signing in together",
      "Two accounts on one network whose sign-ins came within 30 s of each other 3+ times.",
      pairs.map((pair) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": "lockstep" } },
          h(
            "div",
            { class: "row-top" },
            h("span", { class: "chip chip-quiet sus-label" }, icon("clock", 14), ` ${pair.label}`),
            h("span", { class: "row-title" }, `${this.name(r, pair.a)} + ${this.name(r, pair.b)}`),
          ),
          h("p", { class: "row-meta" }, pair.why),
          h(
            "ul",
            { class: "sus-members" },
            this.memberRow(r, pair.a, `Signing in together (${pair.label}): ${pair.why}`),
            this.memberRow(r, pair.b, `Signing in together (${pair.label}): ${pair.why}`),
          ),
        ),
      ),
      false,
      r.listTotals?.["shared.lockstep"] || pairs.length,
    );
  }

  private loopList(r: SuspiciousResult, loops: SuspiciousLoop[]): HTMLElement {
    return this.list(
      "Looping tabs and 401 storms",
      "Signed-out clients with 5,000+ requests in a day, 1,000+ refused (401), or 300+ in one hour.",
      loops.map((loop) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": loop.kind } },
          h(
            "div",
            { class: "row-top" },
            h("span", { class: `chip ${loop.kind === "loop" ? "chip-bad" : "chip-warn"}` }, loop.kind === "loop" ? "Looping tab" : "401 storm"),
            h("span", { class: "chip chip-quiet sus-label" }, icon("server", 14), ` ${loop.label}`),
            h("span", { class: "chip chip-quiet" }, deviceWord(loop.device)),
          ),
          h("p", { class: "row-meta" }, loop.why),
          loop.signedInAs.length
            ? h(
                "div",
                {},
                h("p", { class: "hint" }, "The same device signed in as:"),
                h("ul", { class: "sus-members" }, ...loop.signedInAs.map((userid) => this.memberRow(r, userid, `Looping tab (${loop.label}): ${loop.why}`))),
              )
            : h("p", { class: "hint" }, "No account signed in on this device that day."),
        ),
      ),
      false,
      r.listTotals?.["load.loops"] || loops.length,
    );
  }

  private player(r: SuspiciousResult, userid: number): SuspiciousPlayer | null {
    return r.players[String(userid)] ?? null;
  }

  private name(r: SuspiciousResult, userid: number): string {
    return this.player(r, userid)?.username ?? `account ${userid}`;
  }

  /** The player's name, number and marks (banned, new, check waiting). */
  private who(r: SuspiciousResult, userid: number): Child[] {
    const player = this.player(r, userid);
    const made = player?.madeAt ? Date.parse(player.madeAt) : null;
    const fresh = made !== null && Date.parse(`${r.day}T00:00:00Z`) + 86_400_000 - made <= 14 * 86_400_000;
    return [
      h("span", { class: "row-title sus-name" }, player?.username ?? "Account gone"),
      h("span", { class: "chip chip-quiet" }, `#${userid}`),
      player?.level ? h("span", { class: "chip chip-quiet", attrs: { title: "Main yard level" } }, `Lv ${player.level}`) : null,
      fresh ? h("span", { class: "chip chip-warn", attrs: { title: `Account made ${player!.madeAt!.slice(0, 10)}` } }, "New") : null,
      player?.banned ? h("span", { class: "chip chip-bad" }, "Banned") : null,
    ];
  }

  private playerRow(r: SuspiciousResult, userid: number, why: string, reason: string, flagged?: boolean): HTMLElement {
    return h(
      "li",
      { class: `sus-row${flagged ? " is-flagged" : ""}`, attrs: { "data-player": String(userid) } },
      h("div", { class: "sus-row-main" }, h("div", { class: "row-top" }, ...this.who(r, userid)), h("p", { class: "row-meta" }, why)),
      this.actions(r, userid, reason),
    );
  }

  private memberRow(r: SuspiciousResult, userid: number, reason: string): HTMLElement {
    return h(
      "li",
      { class: "sus-member", attrs: { "data-player": String(userid) } },
      h("div", { class: "row-top" }, ...this.who(r, userid)),
      this.actions(r, userid, reason),
    );
  }

  private actions(r: SuspiciousResult, userid: number, reason: string): HTMLElement {
    const box = h("div", { class: "sus-actions" });
    const gone = !this.player(r, userid);
    const find = gone
      ? null
      : h("button", { class: "button quiet", attrs: { type: "button" }, onClick: () => this.options.openPlayer(userid) }, "Find a player");
    replace(box, find, gone ? null : this.checkControl(userid, reason));
    return box;
  }

  /** "Send bot check": the first press arms it for {@link ARM_MS}, the second sends. */
  private checkControl(userid: number, reason: string): HTMLElement {
    if (this.pending.has(userid)) {
      return h("span", { class: "chip chip-warn sus-pending", attrs: { title: "A bot check is waiting for this player's answer" } }, icon("clock", 14), " Check waiting");
    }
    const button = h("button", { class: "button quiet sus-check", attrs: { type: "button", "data-action": "bot-check" } }, "Send bot check");
    let armed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    button.addEventListener("click", async () => {
      if (!armed) {
        armed = true;
        button.classList.replace("quiet", "danger");
        button.textContent = "Press again to send";
        timer = setTimeout(() => {
          armed = false;
          button.classList.replace("danger", "quiet");
          button.textContent = "Send bot check";
        }, ARM_MS);
        return;
      }
      if (timer) clearTimeout(timer);
      button.disabled = true;
      button.textContent = "Sending…";
      try {
        const sent = await sendBotCheck(userid, reason.slice(0, 300));
        this.pending.add(userid);
        this.options.say(`Bot check sent to ${sent.username}.`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          this.pending.add(userid);
          this.options.say("That player already has a bot check waiting.");
        } else {
          this.options.say(`Bot check not sent: ${errorWords(err)}`);
          button.disabled = false;
          armed = false;
          button.classList.replace("danger", "quiet");
          button.textContent = "Send bot check";
          return;
        }
      }
      // Every row of this player shows it.
      this.renderBody();
    });
    return button;
  }
}

const baseHint = (base: string | null): string =>
  base ? `Compared with the end of ${base} (UTC).` : "No earlier snapshot yet: this list starts once there is one.";
