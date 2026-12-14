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
import { ago, count, dateTime, shortDay } from "./format";
import { icon, type IconName } from "./icons";
import { errorWords } from "./shiny";
import type { ResultWithChecks } from "./botCheckApi";
import { BotCheckSwitchesView } from "./botCheckSwitches";
import { BanWaveView } from "./banWave";
import { checkTimesFlags, devicesChip, turnstileChip, turnstileTotalsLine } from "./suspiciousChecks";
import { replayButtons } from "./checkReplay";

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
  /** Opens the player's account (in Find a player). */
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
const ARM_MS = 8_000;
/** How many players "In more than one check" lists. */
const REPEAT_SHOWN = 10;

const PART_NAMES: readonly (readonly [string, string])[] = [
  ["1", "Scripts"],
  ["2", "Long hours"],
  ["3", "Shared accounts"],
  ["4", "Empire"],
  ["5", "Server load"],
];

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
  /** Lists opened with "Show all", kept when the page draws again. */
  private readonly opened = new Set<string>();
  /** While drawing: the warning lists each player is in, the amber total, and each part's. */
  private seen = new Map<number, string[]>();
  private flagTotal = 0;
  private partCounts = new Map<string, number>();
  private currentPart = "";
  /** While drawing a list's rows: its name, and whether it is a warning (amber) list. */
  private currentList = { title: "", warn: false };
  /** Disarms the armed Send bot check, if one is. */
  private disarm: (() => void) | null = null;
  /** The bot checks' on/off switches (`botCheckSwitches.ts`). */
  private readonly switches: BotCheckSwitchesView;
  /** The bot ban wave's candidates and log (`banWave.ts`, patch 11.7). */
  private readonly banWave: BanWaveView;

  constructor(private readonly options: SuspiciousOptions) {
    this.switches = new BotCheckSwitchesView({ say: (message) => options.say(message) });
    this.banWave = new BanWaveView({ say: (message) => options.say(message), openPlayer: (userid) => options.openPlayer(userid) });
    replace(
      this.element,
      h(
        "p",
        { class: "lede" },
        "Players who may be using bots, scripts or extra accounts. Report only: nothing happens to a player unless you send a bot check or ban them in a ban wave.",
      ),
      this.switches.element,
      this.banWave.element,
      this.head,
      this.body,
    );
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.disarm?.();
    });
  }

  async refresh(): Promise<void> {
    void this.switches.refresh();
    void this.banWave.refresh();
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
    if (answer.scan?.id !== this.answer?.scan?.id) this.opened.clear();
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
          row.kind === "daily" ? `${shortDay(row.day)} · full day` : `${dateTime(row.ranAt)} · Scan now`,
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
                h("strong", {}, scan.partial ? `Today so far (${scan.result.coveredHours} of 24 h)` : `Full day ${shortDay(scan.day)}`),
                ` · scanned ${ago(scan.ranAt)} (${dateTime(scan.ranAt)})`,
                scan.kind === "daily" ? " by the daily scan" : " with Scan now",
              )
            : h("p", { class: "sus-when" }, h("strong", {}, "No scan yet.")),
          answer
            ? h(
                "p",
                { class: "hint" },
                `Next daily scan ${dateTime(answer.nextDailyAt)}, for the whole day before. Days and hours below are UTC (Singapore is UTC+8).`,
                scan?.partial ? " The hour checks are scaled to the hours so far." : null,
              )
            : null,
          // The part-day note says what the line above already does.
          ...(scan?.result.notes ?? []).filter((note) => !note.startsWith("Today so far")).map((note) => h("p", { class: "hint" }, note)),
        ),
        h("div", { class: "sus-status-actions" }, (answer?.scans.length ?? 0) > 1 ? picker : null, scanButton),
      ),
    );
  }

  private renderBody(): void {
    this.disarm?.();
    const scan = this.answer?.scan;
    if (!scan) {
      replace(this.body, h("p", { class: "note" }, "No scan has run yet. Press Scan now to scan today so far."));
      return;
    }
    const r = scan.result;
    this.seen = new Map();
    this.flagTotal = 0;
    this.partCounts = new Map();
    const parts = [
      this.part("1", "Scripts and autoclickers", "Steady timing, no background checks, and scripts instead of a browser.", () => [
        this.flagList(r, "Even timing", "20+ actions in a row, every gap at least 2 s and within about 10% of the average.", r.scripts.even, false, "scripts.even"),
        this.flagList(
          r,
          "No background checks",
          "A game tab checks mail and news in the background. Over 2,000 yard, hatch and transfer calls with under 1% of those checks.",
          r.scripts.noHousekeeping,
          false,
          "scripts.noHousekeeping",
        ),
        this.flagList(r, "Script or tool", "20+ requests sent by a script or tool, not a web browser.", r.scripts.agents, false, "scripts.agents"),
        this.flagList(
          r,
          "In-game checks raised",
          "The game's own bot check fired by itself (steady timing, 200 of one action in an hour, only pressing Stay protected, or 12+ hours of play in a day).",
          r.scripts.botChecks,
          true,
          "scripts.botChecks",
        ),
        this.flagList(
          r,
          "Picture checks: solve times",
          "Each check raised this day: seconds from the check to the right answer, and wrong answers. Report only: nobody is flagged on these.",
          checkTimesFlags(r as ResultWithChecks),
          true,
          "checks.times",
        ),
        this.flagList(
          r,
          "Blocked: browser run by a script",
          "Sign-ins refused because the browser said a script controls it (live game only). The player saw only a generic error.",
          (r as ResultWithChecks).checks?.blocks ?? [],
          false,
          "checks.blocks",
        ),
        this.flagList(
          r,
          "Failed picture checks",
          "Marked \"failed check\": 3 wrong answers in a row, then a 10-minute wait with real actions paused. Times in UTC.",
          (r as ResultWithChecks).checks?.failed ?? [],
          true,
          "checks.failed",
        ),
        this.robotCursorList(r),
        this.flagList(
          r,
          "Turnstile check (invisible)",
          turnstileTotalsLine(r as ResultWithChecks),
          (r as ResultWithChecks).turnstile?.trouble ?? [],
          true,
          "turnstile.trouble",
        ),
        this.flagList(
          r,
          "Mouse not moved before clicks",
          "Record only. Players with 20+ PC clicks, the share made without the mouse moving first at the top. Touch is never judged.",
          r.mouse ?? [],
          true,
          "mouse",
        ),
        this.flagList(
          r,
          "Drops on buildings refused",
          "Monsters sent onto a building, which the game itself never allows: an edited game page or a crafted request. The server did not fight those monsters. The player is told nothing.",
          r.drops ?? [],
          false,
          "drops",
        ),
        this.flagList(
          r,
          "Actions without the game's note",
          "Record only. 20+ real actions that reached the server without the note every game page adds: a script talking to the server, not the game. Tabs from before 11.7 are not counted. Three such days put a player on the Ban wave list above.",
          r.noNote ?? [],
          true,
          "noNote",
        ),
      ]),
      this.part("2", "Long hours", "Hours with real actions, and tabs left open without play.", () => [
        this.flagList(r, "Long play", r.partial ? "Real actions in 3 of every 4 hours so far." : "Real actions in 18+ of 24 hours.", r.hours.long, false, "hours.long"),
        this.flagList(r, "Tab left open", "The game open 20+ hours with 6+ of them idle. Usually harmless.", r.hours.tabOpen, true, "hours.tabOpen"),
      ]),
      this.part(
        "3",
        "Shared and extra accounts",
        "Accounts on one device or network, signing in together, or feeding each other helps. N1 and D1 are labels for this scan only, never real addresses.",
        () => [
          this.groupList(r, "One device or network", "2+ accounts on one device (network and browser), or 3+ on one network.", r.shared.groups, "shared.groups"),
          this.pairList(r, r.shared.lockstep),
          this.groupList(
            r,
            "Help-feeding groups",
            "3-15 accounts giving 70%+ of 10+ helps to each other over 7 days, with half of them new or two on one network.",
            r.shared.help,
            "shared.help",
          ),
          this.flagList(
            r,
            "Most devices and networks",
            "Accounts that signed in from 2+ networks or devices this day. Sharing is allowed: report only. A browser counts once per network.",
            (r as ResultWithChecks).devices?.most ?? [],
            true,
            "devices.most",
          ),
        ],
      ),
      this.part(
        "4",
        "Empire growth",
        r.empire.now === "live" ? "The board now against the end of yesterday and a week before." : "The end of the day against the day before and a week before.",
        () => [
          this.flagList(r, r.partial ? "Biggest gains today" : "Biggest gains in the day", baseHint(r.empire.dayBase), r.empire.dayGains, true, "empire.dayGains"),
          this.flagList(r, "Biggest gains in a week", baseHint(r.empire.weekBase), r.empire.weekGains, true, "empire.weekGains"),
          this.flagList(r, "Big climbs", "Up 20+ places into the top 50.", r.empire.climbs, false, "empire.climbs"),
          this.flagList(r, "New accounts in the top 100", "Made in the last 14 days.", r.empire.newInTop, false, "empire.newInTop"),
        ],
      ),
      this.part("5", "Server load", "Signed-out tabs that will not stop, and the busiest accounts.", () => [
        this.loopList(r, r.load.loops),
        this.flagList(r, "Heaviest accounts", "The 10 accounts with the most requests; marked past 40,000 (half the daily cap).", r.load.heaviest, true, "load.heaviest"),
      ]),
    ];
    replace(
      this.body,
      h(
        "div",
        { class: "figures sus-figures" },
        this.figure("chart", "Accounts seen", count(r.totals.accounts)),
        this.figure("server", "Requests", count(r.totals.requests)),
        this.figure("out", "Signed-out traffic", count(r.totals.signedOutRequests), `${count(r.totals.signedOutUnauth)} refused (not signed in)`),
        this.figure("flag", "Flags", count(this.flagTotal), "The amber counts below"),
      ),
      h("div", { class: "sus-layout" }, h("aside", { class: "sus-rail" }, this.jumpBar(parts), this.repeatPanel(r)), h("div", { class: "sus-parts" }, ...parts)),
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

  /** The five parts with their amber counts; a press scrolls to the part. */
  private jumpBar(parts: HTMLElement[]): HTMLElement {
    return h(
      "nav",
      { class: "sus-jump", attrs: { "aria-label": "Parts of the scan" } },
      ...PART_NAMES.map(([number, name], i) => {
        const found = this.partCounts.get(number) ?? 0;
        return h(
          "button",
          {
            class: "sus-jump-link",
            attrs: { type: "button", "data-part": number },
            onClick: () => parts[i]?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
          },
          h("span", {}, `${number}. ${name}`),
          h("span", { class: `chip ${found ? "chip-warn" : "chip-quiet"}` }, count(found)),
        );
      }),
    );
  }

  /** Players found by two or more warning lists: where to start. */
  private repeatPanel(r: SuspiciousResult): HTMLElement {
    const repeat = [...this.seen.entries()]
      .filter(([, lists]) => lists.length > 1)
      .sort((a, b) => b[1].length - a[1].length || this.name(r, a[0]).localeCompare(this.name(r, b[0])));
    return h(
      "section",
      { class: "panel sus-repeat", attrs: { "aria-labelledby": "sus-repeat-title" } },
      h(
        "h2",
        { class: "sus-list-title", attrs: { id: "sus-repeat-title" } },
        "In more than one check",
        h("span", { class: `chip ${repeat.length ? "chip-warn" : "chip-quiet"}` }, count(repeat.length)),
      ),
      repeat.length
        ? h(
            "ul",
            { class: "sus-repeat-list" },
            ...repeat.slice(0, REPEAT_SHOWN).map(([userid, lists]) =>
              h(
                "li",
                { attrs: { "data-repeat": String(userid) } },
                h("div", { class: "row-top" }, ...this.who(r, userid), h("span", { class: "sus-repeat-count" }, `${lists.length} checks`)),
                h("p", { class: "hint" }, lists.join(" · ")),
              ),
            ),
          )
        : h("p", { class: "hint" }, "Nobody is in more than one check."),
      repeat.length > REPEAT_SHOWN ? h("p", { class: "hint" }, `And ${count(repeat.length - REPEAT_SHOWN)} more.`) : null,
    );
  }

  private part(number: string, title: string, lede: string, lists: () => HTMLElement[]): HTMLElement {
    this.currentPart = number;
    return h(
      "section",
      { class: "panel sus-part", attrs: { "data-part": number, "aria-labelledby": `sus-part-${number}` } },
      h("h2", { class: "section-title", attrs: { id: `sus-part-${number}` } }, `${number}. ${title}`),
      h("p", { class: "hint sus-part-lede" }, lede),
      ...lists(),
    );
  }

  /** Starts a list's rows: who is in it counts for "In more than one check" when it is a warning list. */
  private startList(title: string, warn: boolean): void {
    this.currentList = { title, warn };
  }

  private note(userid: number): void {
    if (!this.currentList.warn) return;
    const lists = this.seen.get(userid) ?? [];
    if (!lists.includes(this.currentList.title)) lists.push(this.currentList.title);
    this.seen.set(userid, lists);
  }

  /** A list's heading, hint and rows, with "Show all" past {@link SHOWN}. */
  private list(key: string, title: string, hint: string, rows: HTMLElement[], informational = false, total = rows.length): HTMLElement {
    if (!informational) {
      this.flagTotal += total;
      this.partCounts.set(this.currentPart, (this.partCounts.get(this.currentPart) ?? 0) + total);
    }
    const open = this.opened.has(key);
    const shown = open ? rows : rows.slice(0, SHOWN);
    const more = rows.length - shown.length;
    const ul = h("ul", { class: "rows sus-rows" }, ...shown);
    const showAll = more
      ? h("button", { class: "button link sus-more", attrs: { type: "button" } }, `Show all ${count(rows.length)}`)
      : null;
    showAll?.addEventListener("click", () => {
      this.opened.add(key);
      replace(ul, ...rows);
      showAll.remove();
    });
    return h(
      "div",
      { class: "sus-list", attrs: { "data-list": key } },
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

  private flagList(r: SuspiciousResult, title: string, hint: string, flags: SuspiciousFlag[], informational: boolean, key: string): HTMLElement {
    this.startList(title, !informational);
    return this.list(
      key,
      title,
      hint,
      flags.map((f) => this.playerRow(r, f, `${title}: ${f.why}`, !informational || f.flagged === true)),
      informational,
      r.listTotals?.[key] || flags.length,
    );
  }

  /**
   * Picture checks answered with a robot-like cursor (beta 12): the worst
   * answer's reasons, and its replay with the player's other robot-like ones.
   * Record only: nobody is acted on.
   */
  private robotCursorList(r: SuspiciousResult): HTMLElement {
    const title = "Robot-like cursor in picture checks";
    const flags = (r as ResultWithChecks).checks?.robotCursor ?? [];
    this.startList(title, true);
    return this.list(
      "checks.robotCursor",
      title,
      "Record only: nothing is done to anyone. The mouse path while solving a picture check looked scripted (jumps, ruler-straight lines, one steady speed, the same gap between taps, taps on exact middles). Phones are judged on timing only.",
      flags.map((f) => {
        const row = this.playerRow(r, f, `${title}: ${f.why}`, true);
        row.querySelector(".sus-row-main")?.append(replayButtons(f.replays));
        return row;
      }),
      false,
      r.listTotals?.["checks.robotCursor"] || flags.length,
    );
  }

  private groupList(r: SuspiciousResult, title: string, hint: string, groups: SuspiciousGroup[], key: string): HTMLElement {
    this.startList(title, true);
    return this.list(
      key,
      title,
      hint,
      groups.map((group) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": group.kind } },
          h(
            "div",
            { class: "row-top sus-group-top" },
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
    this.startList("Signing in together", true);
    return this.list(
      "shared.lockstep",
      "Signing in together",
      "Two accounts on one network whose sign-ins came within 30 s of each other 3+ times.",
      pairs.map((pair) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": "lockstep" } },
          h(
            "div",
            { class: "row-top sus-group-top" },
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
    this.startList("Stuck tabs and sign-in floods", true);
    return this.list(
      "load.loops",
      "Stuck tabs and sign-in floods",
      "Signed-out game tabs with 5,000+ requests in a day, 1,000+ refused, or 300+ in one hour.",
      loops.map((loop) =>
        h(
          "li",
          { class: "sus-group", attrs: { "data-kind": loop.kind } },
          h(
            "div",
            { class: "row-top sus-group-top" },
            h("span", { class: `chip ${loop.kind === "loop" ? "chip-bad" : "chip-warn"}` }, loop.kind === "loop" ? "Looping tab" : "Sign-in flood"),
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

  /** The player's name (opens their account), number and marks (banned, new). */
  private who(r: SuspiciousResult, userid: number): Child[] {
    const player = this.player(r, userid);
    const made = player?.madeAt ? Date.parse(player.madeAt) : null;
    const fresh = made !== null && Date.parse(`${r.day}T00:00:00Z`) + 86_400_000 - made <= 14 * 86_400_000;
    return [
      player
        ? h(
            "button",
            {
              class: "link-button sus-name",
              attrs: { type: "button", title: `Open ${player.username}'s account`, "data-action": "open-player" },
              onClick: () => this.options.openPlayer(userid),
            },
            player.username,
          )
        : h("span", { class: "row-title sus-name" }, "Account gone"),
      h("span", { class: "chip chip-quiet" }, `#${userid}`),
      player?.level ? h("span", { class: "chip chip-quiet", attrs: { title: "Main yard level" } }, `Lv ${player.level}`) : null,
      devicesChip(r as ResultWithChecks, userid),
      turnstileChip(r as ResultWithChecks, userid),
      fresh ? h("span", { class: "chip chip-warn", attrs: { title: `Account made ${player!.madeAt!.slice(0, 10)}` } }, "New") : null,
      player?.banned ? h("span", { class: "chip chip-bad" }, "Banned") : null,
    ];
  }

  private playerRow(r: SuspiciousResult, f: SuspiciousFlag, reason: string, canCheck: boolean): HTMLElement {
    this.note(f.userid);
    return h(
      "li",
      { class: `sus-row${f.flagged ? " is-flagged" : ""}`, attrs: { "data-player": String(f.userid) } },
      h(
        "div",
        { class: "sus-row-main" },
        h("div", { class: "row-top" }, ...this.who(r, f.userid), f.flagged ? h("span", { class: "chip chip-bad" }, "Over 40,000") : null),
        h("p", { class: "row-meta" }, f.why),
      ),
      this.actions(r, f.userid, reason, canCheck),
    );
  }

  private memberRow(r: SuspiciousResult, userid: number, reason: string): HTMLElement {
    this.note(userid);
    return h(
      "li",
      { class: "sus-member", attrs: { "data-player": String(userid) } },
      h("div", { class: "row-top" }, ...this.who(r, userid)),
      this.actions(r, userid, reason, true),
    );
  }

  /** A waiting check shows on every row of the player; the button only on warning rows of players not banned. */
  private actions(r: SuspiciousResult, userid: number, reason: string, canCheck: boolean): HTMLElement {
    const player = this.player(r, userid);
    if (this.pending.has(userid)) return h("div", { class: "sus-actions" }, pendingChip());
    return h("div", { class: "sus-actions" }, canCheck && player && !player.banned ? this.checkControl(userid, player.username, reason) : null);
  }

  /** "Send bot check": the first press arms it for {@link ARM_MS}, the second sends. One armed at a time; Escape disarms. */
  private checkControl(userid: number, username: string, reason: string): HTMLElement {
    const button = h(
      "button",
      { class: "button sus-check", attrs: { type: "button", "data-action": "bot-check", "aria-label": `Send bot check to ${username}` } },
      "Send bot check",
    );
    let armed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const disarm = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      armed = false;
      button.classList.remove("primary", "is-armed");
      button.textContent = "Send bot check";
      button.setAttribute("aria-label", `Send bot check to ${username}`);
      if (this.disarm === disarm) this.disarm = null;
    };
    button.addEventListener("click", async () => {
      if (!armed) {
        this.disarm?.();
        armed = true;
        this.disarm = disarm;
        button.classList.add("primary", "is-armed");
        button.textContent = "Press again to send";
        button.setAttribute("aria-label", `Press again to send a bot check to ${username}`);
        timer = setTimeout(disarm, ARM_MS);
        return;
      }
      if (timer) clearTimeout(timer);
      if (this.disarm === disarm) this.disarm = null;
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
          disarm();
          return;
        }
      }
      // Every row of this player shows it, in place: open lists stay open.
      for (const box of this.element.querySelectorAll(`[data-player="${userid}"] > .sus-actions`)) replace(box, pendingChip());
    });
    return button;
  }
}

const pendingChip = (): HTMLElement =>
  h("span", { class: "chip chip-warn sus-pending", attrs: { title: "A bot check is waiting for this player's answer" } }, icon("clock", 14), " Check waiting");

const baseHint = (base: string | null): string =>
  base ? `Compared with the end of ${base} (UTC).` : "No earlier snapshot yet: this list starts once there is one.";
