import { SKIP_WORDS } from "../../admin/banWave";
import { fetchBanLog, fetchBanWave, liftWaveBan, sendBanWave, type BanCandidate, type BanLogEntry, type BanWaveList, type EvidenceRow } from "../../admin/banWaveApi";
import { h, type Child } from "../../admin/dom";
import { count, plural, shortDay } from "../../admin/format";
import type { Desk } from "../frame";
import { btn, link, quiet, Region, when } from "../parts";
import { playerHash } from "../route";
import { Ask, Asks, card, Page } from "./page";

/** Players whose game sent real actions without the game's own note, on several days: a script, not the game. The owner ticks and confirms; nobody is ever banned by itself. */

interface Reading {
  readonly list: BanWaveList;
  readonly log: readonly BanLogEntry[];
}

const PAGE = 25;
const NAMES = 30;

const signal = (row: EvidenceRow): HTMLElement =>
  h(
    "li",
    { class: row.days.some((day) => day.hot) ? "is-warn" : "" },
    h("p", {}, h("strong", {}, `${row.label}: `), row.summary),
    row.unavailable ? h("p", { class: "need" }, `Could not be read, so it says nothing either way: ${row.unavailable}`) : null,
    row.days.length ? h("ul", { class: "chips" }, ...row.days.slice(0, 10).map((day) => h("li", { class: day.hot ? "hot" : "" }, `${shortDay(day.day)}: ${day.value}`)), row.days.length > 10 ? h("li", {}, `and ${row.days.length - 10} more days`) : null) : null,
  );
const proof = (one: BanCandidate, words: string): HTMLElement => h("details", { attrs: { "data-key": `proof-${one.userid}-${words}` } }, h("summary", {}, words), h("ul", { class: "log" }, ...one.signals.map(signal)));

export class BansPage extends Page<Reading> {
  private readonly region = new Region(h("div", {}));
  private readonly bar = new Region(h("div", { class: "row tools" }));
  private readonly logs = new Region(h("div", {}));
  private readonly ticked = new Set<number>();
  private readonly ask = new Ask("wave", { label: "Ban", question: "", yes: "", run: () => Promise.resolve(), off: true });
  private readonly asks = new Asks();
  private shownLog = PAGE;

  constructor(desk: Desk) {
    super(desk, { id: "bans", topics: ["bans", "moderation"], lede: "Their game sent real actions without the game's own note on several days, so a script did it. Nobody is banned until you tick them and confirm." });
  }

  protected async fetch(): Promise<Reading> {
    const [list, { bans }] = await Promise.all([fetchBanWave(), fetchBanLog()]);
    return { list, log: bans };
  }

  protected parts(): Child[] {
    return [card("On the list", this.region.element, this.bar.element, this.ask.element), card("Banned this way", this.logs.element)];
  }

  protected draw({ list, log }: Reading): void {
    const { candidates, rule } = list;
    for (const id of [...this.ticked]) if (!candidates.some((one) => one.userid === id)) this.ticked.delete(id);
    this.region.show([candidates, rule, list.noteSince, list.windowFrom], () => [
      quiet(`Here after ${rule.minDays} days with ${rule.minActions} such actions or more, since ${shortDay(list.windowFrom)}. One odd day never puts anyone here.${list.noteSince ? "" : " No game has sent its note to this server yet."}`),
      candidates.length ? h("ul", { class: "rows tall" }, ...candidates.map((one) => this.candidate(one))) : quiet("Nobody."),
    ]);
    this.drawBar();
    this.logs.show([log, this.shownLog], () => [
      log.length ? h("ul", { class: "rows tall" }, ...log.slice(0, this.shownLog).map((ban) => this.ban(ban))) : quiet("Nobody yet."),
      log.length > this.shownLog ? h("p", { class: "pad" }, btn("Show older", () => {
        this.shownLog += PAGE;
        this.draw(this.value!);
      }, { key: "older" })) : null,
    ]);
  }

  private candidate(one: BanCandidate): HTMLElement {
    const box = h("input", { attrs: { type: "checkbox", "data-key": `tick-${one.userid}`, "aria-label": `Ban ${one.username}` } });
    box.checked = this.ticked.has(one.userid);
    box.addEventListener("change", () => {
      if (box.checked) this.ticked.add(one.userid);
      else this.ticked.delete(one.userid);
      this.ask.back();
      this.drawBar();
    });
    const fresh = one.madeAt !== null && Date.now() - Date.parse(one.madeAt) <= 14 * 86_400_000;
    return h(
      "li",
      {},
      h("label", { class: "tick" }, box, h("span", {}, h("strong", {}, one.username), h("small", {}, [one.level ? `Level ${one.level}` : null, fresh ? "new account" : null].filter(Boolean).join(", ")))),
      h("p", {}, `${count(one.noNoteActions)} such actions on ${plural(one.noNoteDays, "day")}`),
      h("div", { class: "askrow" }, link(playerHash(one.userid), "Open the player")),
      proof(one, "The proof"),
    );
  }

  private drawBar(): void {
    const { candidates, rule } = this.value!.list;
    const picked = candidates.filter((one) => this.ticked.has(one.userid));
    const tick = (all: boolean) => (): void => {
      this.ticked.clear();
      if (all) for (const one of candidates) this.ticked.add(one.userid);
      for (const box of this.region.element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) box.checked = all;
      this.ask.back();
      this.drawBar();
    };
    this.bar.element.hidden = candidates.length === 0;
    this.ask.element.hidden = candidates.length === 0;
    this.bar.show([candidates.length, picked.length], () => [btn("Tick all", tick(true), { look: "small", key: "all" }), btn("Clear", tick(false), { look: "small", key: "none", off: !picked.length }), h("small", {}, picked.length ? `${picked.length} ticked` : "Nobody ticked")]);
    const names = picked.slice(0, NAMES).map((one) => one.username);
    const tooMany = picked.length > rule.maxPerWave;
    this.ask.with({
      label: picked.length ? `Ban ${plural(picked.length, "player")}` : "Ban the ticked players",
      look: "danger",
      off: !picked.length,
      question: `Ban ${plural(picked.length, "player")}?`,
      lines: [`${names.join(", ")}${picked.length > names.length ? ` and ${picked.length - names.length} more` : ""}`, "Each is signed out at once and cannot sign in again.", "They read that the account is suspended, and how to ask about it on Discord.", "Their yards stay as they are. You can lift each ban below."],
      yes: `Yes, ban ${plural(picked.length, "player")}`,
      check: () => (tooMany ? `At most ${rule.maxPerWave} at once. Untick ${picked.length - rule.maxPerWave}.` : null),
      run: async () => {
        const { banned, skipped } = await sendBanWave(picked.map((one) => one.userid));
        this.ticked.clear();
        const names = new Map(picked.map((one) => [one.userid, one.username]));
        this.desk.say(`Banned ${plural(banned.length, "player")}.${skipped.length ? ` Not banned: ${skipped.map((one) => `${names.get(one.userid) ?? one.userid} (${SKIP_WORDS[one.why] ?? one.why})`).join(", ")}.` : ""}`);
        await this.again();
      },
    });
  }

  private ban(ban: BanLogEntry): HTMLElement {
    return h(
      "li",
      {},
      h("span", {}, link(playerHash(ban.userid), ban.username), h("small", {}, `Banned ${when(ban.waveAt)} by ${ban.bannedByName ?? `number ${ban.bannedBy}`}`), h("small", {}, ban.liftedAt ? `Lifted ${when(ban.liftedAt)} by ${ban.liftedByName ?? `number ${ban.liftedBy}`}` : ban.bannedNow ? "Still banned" : "Lifted on the player's page")),
      ban.liftedAt || !ban.bannedNow
        ? null
        : this.asks.of(`lift-${ban.id}`, {
            label: "Lift the ban",
            look: "",
            question: `Let ${ban.username} play again?`,
            lines: ["They can sign in at once."],
            yes: "Yes, lift it",
            run: async () => {
              await liftWaveBan(ban.id);
              this.desk.say(`${ban.username} can sign in again.`);
              await this.again();
            },
          }),
      proof(ban.evidence, "The proof at that time"),
    );
  }
}
