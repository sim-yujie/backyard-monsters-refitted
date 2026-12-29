import {
  fetchBanLog,
  fetchBanWave,
  liftWaveBan,
  sendBanWave,
  type BanCandidate,
  type BanLogEntry,
  type BanWaveList,
  type EvidenceRow,
} from "./banWaveApi";
import { h, replace, type Child } from "./dom";
import { count, dateTime, plural, shortDay } from "./format";
import { errorWords } from "./shiny";

/**
 * The bot ban wave, at the top of the Suspicious play tab (patch 11.7; owner
 * grilled 13 Dec 2026):
 *
 * - Candidates: players with 3+ days, in the last 30, of 20+ real actions
 *   that reached the server without the game's note (`server/src/services/watch/noNote.ts`).
 *   Each shows every bot signal, one row each, for the owner to judge.
 * - The owner ticks names and presses Ban wave; a confirm step says how many
 *   and names them; only then are they banned. Nothing is ever banned by itself.
 * - Ban log: every wave ban with the evidence as it was shown, and Lift.
 */

export interface BanWaveOptions {
  say(message: string): void;
  /** Opens the player's account (in Find a player). */
  openPlayer(userid: number): void;
}

/** How many names the confirm step lists before "and N more". */
const NAMES_SHOWN = 30;
/** How long an armed Lift waits for the second press. */
const ARM_MS = 8_000;
/** Day chips a signal row shows before "+N more days". */
const DAYS_SHOWN = 10;

/** What the player reads, for the confirm step (server `SUSPENDED_TEXT`). */
const PLAYER_READS =
  "Each is signed out at once and can't sign in again: they read \"This account is suspended\" and how to appeal on Discord. Their yards are left as they are. You can lift any ban from the Ban log.";

export const SKIP_WORDS: Record<string, string> = {
  notCandidate: "no longer on the list",
  noPlayer: "account gone",
  gameTeam: "game team account",
  longerBan: "already banned",
  notBanned: "not banned",
  failed: "failed, try again",
};

type Tab = "candidates" | "log";

/**
 * One signal's row: its name, its line, and its days (amber where it looks
 * like a bot). A source that could not be read (patch 11.8) says so with an
 * "Unavailable" chip, so a missing log never reads as a clean one.
 */
export const signalRow = (row: EvidenceRow): HTMLElement => {
  const hot = row.days.some((day) => day.hot);
  const shown = row.days.slice(0, DAYS_SHOWN);
  return h(
    "div",
    { class: `bw-signal${hot ? " is-hot" : ""}${row.unavailable ? " is-unavailable" : ""}`, attrs: { "data-signal": row.signal, role: "row" } },
    h("span", { class: "bw-signal-name", attrs: { role: "rowheader" } }, row.label),
    h(
      "div",
      { class: "bw-signal-body", attrs: { role: "cell" } },
      h("p", { class: "bw-signal-summary" }, row.summary),
      row.unavailable
        ? h("p", { class: "bw-unavailable" }, h("span", { class: "chip chip-info" }, "Unavailable"), " ", row.unavailable)
        : null,
      shown.length
        ? h(
            "p",
            { class: "bw-days" },
            ...shown.map((day) =>
              h("span", { class: `chip ${day.hot ? "chip-warn" : "chip-quiet"}`, attrs: { title: day.day } }, `${shortDay(day.day)} · ${day.value}`),
            ),
            row.days.length > shown.length ? h("span", { class: "hint" }, `+${count(row.days.length - shown.length)} more days`) : null,
          )
        : null,
    ),
  );
};

/** Every signal of one player, one row each. */
export const signalTable = (candidate: BanCandidate): HTMLElement =>
  h("div", { class: "bw-signals", attrs: { role: "table", "aria-label": `Bot signals for ${candidate.username}` } }, ...candidate.signals.map(signalRow));

export class BanWaveView {
  readonly element = h("section", { class: "panel bw", attrs: { "aria-labelledby": "bw-title" } });
  private readonly countChip = h("span", { class: "chip chip-quiet" }, "…");
  private readonly tabs = h("div", { class: "segmented bw-tabs", attrs: { role: "group", "aria-label": "Ban wave" } });
  private readonly body = h("div", { class: "bw-body" });
  private tab: Tab = "candidates";
  private list: BanWaveList | null = null;
  private log: BanLogEntry[] | null = null;
  private readonly ticked = new Set<number>();
  private busy = false;
  private loadSeq = 0;
  private disarm: (() => void) | null = null;

  constructor(private readonly options: BanWaveOptions) {
    replace(
      this.element,
      h("h2", { class: "section-title bw-title", attrs: { id: "bw-title" } }, "Ban wave", this.countChip),
      h(
        "p",
        { class: "hint" },
        "Players whose game sent real actions without the game's note on several days: a script talking to the server, not the game. Nothing happens to anyone until you tick names and press Ban wave.",
      ),
      this.tabs,
      this.body,
    );
    this.renderTabs();
  }

  async refresh(): Promise<void> {
    const seq = ++this.loadSeq;
    if (this.tab === "candidates" ? this.list === null : this.log === null) replace(this.body, h("div", { class: "skeleton" }));
    try {
      if (this.tab === "candidates") {
        const list = await fetchBanWave();
        if (seq !== this.loadSeq) return;
        this.list = list;
        const listed = new Set(list.candidates.map((c) => c.userid));
        for (const id of [...this.ticked]) if (!listed.has(id)) this.ticked.delete(id);
      } else {
        const answer = await fetchBanLog();
        if (seq !== this.loadSeq) return;
        this.log = answer.bans;
      }
    } catch (err) {
      if (seq !== this.loadSeq) return;
      replace(this.body, h("p", { class: "form-error" }, `Could not load the ban wave: ${errorWords(err)}`));
      return;
    }
    this.render();
  }

  private renderTabs(): void {
    const seg = (tab: Tab, words: string) =>
      h(
        "button",
        {
          class: "seg",
          attrs: { type: "button", "aria-pressed": String(this.tab === tab), "data-tab": tab },
          onClick: () => {
            if (this.tab === tab) return;
            this.tab = tab;
            this.renderTabs();
            void this.refresh();
          },
        },
        words,
      );
    replace(this.tabs, seg("candidates", "Candidates"), seg("log", "Ban log"));
  }

  private render(): void {
    this.disarm?.();
    if (this.list) {
      const total = this.list.candidates.length;
      this.countChip.className = `chip ${total ? "chip-warn" : "chip-quiet"}`;
      this.countChip.textContent = count(total);
    }
    if (this.tab === "candidates") this.renderCandidates();
    else this.renderLog();
  }

  // ---- Candidates ---------------------------------------------------------------------

  private renderCandidates(): void {
    const list = this.list;
    if (!list) return;
    const rule = list.rule;
    const ruleLine = h(
      "p",
      { class: "hint" },
      `On the list: ${rule.minDays}+ different days since ${shortDay(list.windowFrom)} with ${rule.minActions}+ such actions each. One odd day never lists anyone; tabs from before 11.7 are not counted. Days are UTC.`,
      list.noteSince ? ` The game's notes started ${dateTime(list.noteSince)}.` : " No game page has sent its notes to this server yet.",
    );
    if (list.candidates.length === 0) {
      replace(this.body, ruleLine, h("p", { class: "note bw-none" }, "Nobody is on the list."));
      return;
    }
    const rows = list.candidates.map((c) => this.candidateRow(c));
    replace(this.body, ruleLine, this.waveBar(list), h("ul", { class: "rows bw-list" }, ...rows));
  }

  private candidateRow(c: BanCandidate): HTMLElement {
    const box = h("input", {
      class: "bw-tick",
      attrs: { type: "checkbox", "aria-label": `Tick ${c.username} for the ban wave`, "data-tick": String(c.userid) },
    });
    box.checked = this.ticked.has(c.userid);
    box.addEventListener("change", () => {
      if (box.checked) this.ticked.add(c.userid);
      else this.ticked.delete(c.userid);
      this.updateBar();
    });
    const fresh = c.madeAt !== null && Date.now() - Date.parse(c.madeAt) <= 14 * 86_400_000;
    return h(
      "li",
      { class: "bw-player", attrs: { "data-player": String(c.userid) } },
      h(
        "div",
        { class: "row-top bw-player-top" },
        box,
        h(
          "button",
          {
            class: "link-button sus-name",
            attrs: { type: "button", title: `Open ${c.username}'s account`, "data-action": "open-player" },
            onClick: () => this.options.openPlayer(c.userid),
          },
          c.username,
        ),
        h("span", { class: "chip chip-quiet" }, `#${c.userid}`),
        c.level ? h("span", { class: "chip chip-quiet", attrs: { title: "Main yard level" } }, `Lv ${c.level}`) : null,
        fresh ? h("span", { class: "chip chip-warn", attrs: { title: `Account made ${c.madeAt!.slice(0, 10)}` } }, "New") : null,
        h("span", { class: "chip chip-bad" }, `${plural(c.noNoteDays, "day")} · ${count(c.noNoteActions)} no-note actions`),
      ),
      signalTable(c),
    );
  }

  private readonly tickedLine = h("p", { class: "bw-ticked", attrs: { "aria-live": "polite" } });
  private readonly waveButton = h("button", { class: "button danger", attrs: { type: "button", "data-action": "ban-wave" } }, "Ban wave…");
  private readonly confirmBox = h("div", { class: "confirm bw-confirm", attrs: { hidden: "" } });

  private waveBar(list: BanWaveList): HTMLElement {
    const all = h(
      "button",
      {
        class: "button quiet",
        attrs: { type: "button", "data-action": "tick-all" },
        onClick: () => {
          for (const c of list.candidates) this.ticked.add(c.userid);
          for (const box of this.body.querySelectorAll<HTMLInputElement>(".bw-tick")) box.checked = true;
          this.updateBar();
        },
      },
      "Tick all",
    );
    const none = h(
      "button",
      {
        class: "button quiet",
        attrs: { type: "button", "data-action": "tick-none" },
        onClick: () => {
          this.ticked.clear();
          for (const box of this.body.querySelectorAll<HTMLInputElement>(".bw-tick")) box.checked = false;
          this.updateBar();
        },
      },
      "Clear",
    );
    this.waveButton.onclick = () => this.showConfirm(true);
    const bar = h(
      "div",
      { class: "bw-bar" },
      h("div", { class: "bw-bar-row" }, this.tickedLine, h("div", { class: "actions" }, all, none, this.waveButton)),
      this.confirmBox,
    );
    this.updateBar();
    return bar;
  }

  private tickedCandidates(): BanCandidate[] {
    return (this.list?.candidates ?? []).filter((c) => this.ticked.has(c.userid));
  }

  private updateBar(): void {
    const n = this.ticked.size;
    this.tickedLine.textContent = n ? `${plural(n, "player")} ticked` : "Tick the players to ban.";
    this.waveButton.disabled = n === 0 || this.busy;
    if (n === 0) this.showConfirm(false);
  }

  /** The confirm step: how many, and who (owner decision 4). */
  private showConfirm(on: boolean): void {
    const picks = this.tickedCandidates();
    if (!on || picks.length === 0) {
      this.confirmBox.hidden = true;
      this.waveButton.hidden = false;
      return;
    }
    const names = picks.slice(0, NAMES_SHOWN).map((c) => c.username);
    const yes = h("button", { class: "button danger", attrs: { type: "button", "data-action": "confirm-wave" } }, `Yes, ban ${plural(picks.length, "player")}`);
    const back = h("button", { class: "button quiet", attrs: { type: "button" } }, "Go back");
    back.addEventListener("click", () => this.showConfirm(false));
    yes.addEventListener("click", () => void this.sendWave(picks.map((c) => c.userid), yes, back));
    replace(
      this.confirmBox,
      h("p", { class: "confirm-question" }, `Ban ${plural(picks.length, "player")} in this wave?`),
      h(
        "p",
        { class: "bw-names" },
        names.join(", "),
        picks.length > names.length ? ` and ${count(picks.length - names.length)} more` : "",
        ".",
      ),
      h("p", { class: "note" }, PLAYER_READS),
      h("div", { class: "actions" }, back, yes),
    );
    this.confirmBox.hidden = false;
    this.waveButton.hidden = true;
    yes.focus();
  }

  private async sendWave(userids: number[], yes: HTMLButtonElement, back: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    yes.disabled = true;
    back.disabled = true;
    yes.textContent = "Banning…";
    try {
      const outcome = await sendBanWave(userids);
      this.ticked.clear();
      const skipped = outcome.skipped.length
        ? ` Not banned: ${outcome.skipped.map((s) => `#${s.userid} (${SKIP_WORDS[s.why] ?? s.why})`).join(", ")}.`
        : "";
      this.options.say(`Banned ${plural(outcome.banned.length, "player")}.${skipped}`);
      this.log = null;
    } catch (err) {
      this.options.say(`Ban wave not sent: ${errorWords(err)}`);
    } finally {
      this.busy = false;
    }
    await this.refresh();
  }

  // ---- Ban log ------------------------------------------------------------------------

  private renderLog(): void {
    const bans = this.log ?? [];
    if (bans.length === 0) {
      replace(this.body, h("p", { class: "note bw-none" }, "No ban wave yet."));
      return;
    }
    const waves = new Map<string, BanLogEntry[]>();
    for (const ban of bans) waves.set(ban.waveAt, [...(waves.get(ban.waveAt) ?? []), ban]);
    replace(
      this.body,
      ...[...waves].map(([waveAt, rows]) =>
        h(
          "div",
          { class: "bw-wave", attrs: { "data-wave": waveAt } },
          h(
            "h3",
            { class: "sus-list-title" },
            `Wave ${dateTime(waveAt)}`,
            h("span", { class: "chip chip-quiet" }, plural(rows.length, "player")),
            h("span", { class: "hint" }, `by ${rows[0]!.bannedByName ?? `#${rows[0]!.bannedBy}`}`),
          ),
          h("ul", { class: "rows bw-list" }, ...rows.map((ban) => this.logRow(ban))),
        ),
      ),
    );
  }

  private logRow(ban: BanLogEntry): HTMLElement {
    const status: Child = ban.liftedAt
      ? h("span", { class: "chip chip-good" }, `Lifted ${dateTime(ban.liftedAt)} by ${ban.liftedByName ?? `#${ban.liftedBy}`}`)
      : ban.bannedNow
        ? h("span", { class: "chip chip-bad" }, "Suspended")
        : h("span", { class: "chip chip-quiet" }, "Lifted elsewhere");
    const evidence = h(
      "details",
      { class: "bw-evidence" },
      h("summary", {}, `Evidence when banned (${plural(ban.evidence.noNoteDays, "day")}, ${count(ban.evidence.noNoteActions)} no-note actions)`),
      signalTable(ban.evidence),
    );
    return h(
      "li",
      { class: "bw-player", attrs: { "data-ban": String(ban.id) } },
      h(
        "div",
        { class: "row-top bw-player-top" },
        h(
          "button",
          {
            class: "link-button sus-name",
            attrs: { type: "button", title: `Open ${ban.username}'s account`, "data-action": "open-player" },
            onClick: () => this.options.openPlayer(ban.userid),
          },
          ban.username,
        ),
        h("span", { class: "chip chip-quiet" }, `#${ban.userid}`),
        status,
        !ban.liftedAt ? h("span", { class: "bw-lift" }, this.liftControl(ban)) : null,
      ),
      evidence,
    );
  }

  /** "Lift ban": the first press arms it for {@link ARM_MS}, the second lifts. */
  private liftControl(ban: BanLogEntry): HTMLElement {
    const words = `Lift ban`;
    const button = h("button", { class: "button quiet", attrs: { type: "button", "data-action": "lift", "aria-label": `Lift ${ban.username}'s ban` } }, words);
    let armed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const disarm = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      armed = false;
      button.classList.remove("primary", "is-armed");
      button.textContent = words;
      if (this.disarm === disarm) this.disarm = null;
    };
    button.addEventListener("click", async () => {
      if (!armed) {
        this.disarm?.();
        armed = true;
        this.disarm = disarm;
        button.classList.add("primary", "is-armed");
        button.textContent = "Press again to lift";
        timer = setTimeout(disarm, ARM_MS);
        return;
      }
      disarm();
      button.disabled = true;
      button.textContent = "Lifting…";
      try {
        await liftWaveBan(ban.id);
        this.options.say(`${ban.username} can sign in again.`);
        this.list = null;
      } catch (err) {
        this.options.say(`Not lifted: ${errorWords(err)}`);
      }
      await this.refresh();
    });
    return button;
  }
}
