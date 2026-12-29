import { ApiError } from "@/api/http";
import { fetchSuspicious, scanSuspiciousNow, sendBotCheck, type SuspiciousAnswer, type SuspiciousFlag, type SuspiciousGroup, type SuspiciousResult } from "../../admin/api";
import type { ResultWithChecks } from "../../admin/botCheckApi";
import { openCheckReplay } from "../../admin/checkReplay";
import { h, type Child } from "../../admin/dom";
import { count, plural, shortDay } from "../../admin/format";
import { checkTimesFlags, turnstileTotalsLine } from "../../admin/suspiciousChecks";
import type { Desk } from "../frame";
import { btn, link, linkBtn, quiet, Region, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { Asks, card, figures, fold, Page, press } from "./page";

/**
 * Who may play with a robot or several accounts, from the daily scan
 * (server `services/suspicious/scan.ts`). By player, with every reason on its
 * own line, instead of by check. Nothing happens to anyone from here except a
 * picture check the owner sends.
 */

export interface Reason {
  readonly check: string;
  readonly why: string;
}
export interface Suspect {
  readonly userid: number;
  readonly reasons: readonly Reason[];
  readonly replays: readonly number[];
}

type Pick = (result: ResultWithChecks) => readonly SuspiciousFlag[] | undefined;
/** The checks that point at a robot or a changed game: what puts a player on the list. */
const SIGNS: readonly (readonly [string, Pick])[] = [
  ["Even timing", (r) => r.scripts.even],
  ["No background checks", (r) => r.scripts.noHousekeeping],
  ["A script or tool, not a browser", (r) => r.scripts.agents],
  ["Browser run by a script, sign-in refused", (r) => r.checks?.blocks],
  ["Robot-like cursor in a picture check", (r) => r.checks?.robotCursor],
  ["Monsters dropped on buildings", (r) => r.drops],
  ["Very long play", (r) => r.hours.long],
  ["Big climb in the empire list", (r) => r.empire.climbs],
  ["New account in the top 100", (r) => r.empire.newInTop],
];
/** The server's own names of the lists it may cut to their first 100 (`listTotals`). */
const TOTALS: Readonly<Record<string, string>> = { "Actions without the game's note": "noNote", "Checks the game sent by itself": "scripts.botChecks", "Mouse not moved before clicks": "mouse", "Tab left open": "hours.tabOpen", "Most devices and networks": "devices.most", "Biggest gains in a day": "empire.dayGains", "Biggest gains in a week": "empire.weekGains", "Cloudflare check": "turnstile.trouble" };
/** Only counted: nobody is on the list for these. */
const COUNTED: readonly (readonly [string, string, Pick])[] = [
  ["Actions without the game's note", "20 or more in the day. Three such days put a player on the list for a ban.", (r) => r.noNote],
  ["Picture checks and how fast", "Every check of that day, with the time from the check to the right answer.", (r) => checkTimesFlags(r)],
  ["Failed picture checks", "Three wrong answers in a row, then a wait of 10 minutes.", (r) => r.checks?.failed],
  ["Checks the game sent by itself", "For even timing, one action 200 times in an hour, or 12 hours of play in a day.", (r) => r.scripts.botChecks],
  ["Mouse not moved before clicks", "Players with 20 or more clicks on a PC. A touch is never judged.", (r) => r.mouse],
  ["Cloudflare check", "", (r) => r.turnstile?.trouble],
  ["Tab left open", "Open 20 hours or more, 6 of them idle. Mostly harmless.", (r) => r.hours.tabOpen],
  ["Most devices and networks", "Sharing is allowed, so this is only to know.", (r) => r.devices?.most],
  ["Biggest gains in a day", "", (r) => r.empire.dayGains],
  ["Biggest gains in a week", "", (r) => r.empire.weekGains],
  ["Most requests to the server", "The ten accounts with the most.", (r) => r.load.heaviest],
];

/** Everyone with a sign, the most signs first. */
export const suspects = (result: ResultWithChecks): Suspect[] => {
  const found = new Map<number, { userid: number; reasons: Reason[]; replays: number[] }>();
  for (const [check, pick] of SIGNS)
    for (const flag of pick(result) ?? []) {
      const one = found.get(flag.userid) ?? { userid: flag.userid, reasons: [], replays: [] };
      one.reasons.push({ check, why: flag.why });
      one.replays.push(...((flag as { replays?: number[] }).replays ?? []));
      found.set(flag.userid, one);
    }
  return [...found.values()].sort((a, b) => b.reasons.length - a.reasons.length || a.userid - b.userid);
};

const SHOWN = 12;

export class SuspiciousPage extends Page<SuspiciousAnswer> {
  private readonly head = new Region(h("div", {}));
  private readonly region = new Region(h("div", {}));
  private readonly asks = new Asks();
  private scan: number | undefined;
  private scanning = false;
  private all = false;

  constructor(desk: Desk) {
    super(desk, { id: "suspicious", topics: ["scans"], lede: "From a scan of each day, made just after 8:00 Singapore time. It only reports: nothing happens to a player unless you do it." });
  }

  protected fetch(): Promise<SuspiciousAnswer> {
    return fetchSuspicious(this.scan);
  }

  protected parts(): Child[] {
    return [this.head.element, this.region.element];
  }

  private async scanNow(button: HTMLButtonElement): Promise<void> {
    this.scanning = true;
    await press(this.desk, button, async () => {
      try {
        const answer = await scanSuspiciousNow();
        this.scan = undefined;
        this.scanning = false;
        this.take(answer);
        return "Scanned today so far.";
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) return "A scan is running already. Try again in a moment.";
        throw err;
      }
    });
    this.scanning = false;
    if (!this.gone) this.draw(this.value!);
  }

  protected draw(answer: SuspiciousAnswer): void {
    const { scan, scans } = answer;
    this.head.show([scan?.id, scans, this.scanning, new Date().toDateString()], () => {
      const now = btn(this.scanning ? "Scanning…" : "Scan today so far", () => void this.scanNow(now), { key: "scan", off: this.scanning });
      const picker = h("select", { attrs: { "aria-label": "Which day", "data-key": "which" } }, ...scans.map((row) => h("option", { attrs: { value: String(row.id) } }, row.kind === "daily" ? `${shortDay(row.day)}, whole day` : `${when(row.ranAt)}, until then`)));
      picker.value = String(scan?.id ?? "");
      picker.addEventListener("change", () => {
        this.scan = Number(picker.value) || undefined;
        void this.again();
      });
      return [h("div", { class: "row tools" }, scans.length > 1 ? picker : null, now), h("p", { class: "links" }, link(moreHash("refused"), "Saves the server refused"), link(moreHash("bans"), "Ban several robots"))];
    });
    if (!scan) {
      this.region.show(null, () => [quiet("No scan has run yet.")]);
      return;
    }
    const result = scan.result as ResultWithChecks;
    this.region.show([scan.id, answer.pending, this.all], () => this.build(result, scan, answer.pending));
  }

  private build(result: ResultWithChecks, scan: NonNullable<SuspiciousAnswer["scan"]>, pending: readonly number[]): Child[] {
    const list = suspects(result);
    // A list of signs was longer than the 100 the server keeps.
    const cut = Object.keys(result.listTotals ?? {}).some((key) => !Object.values(TOTALS).includes(key));
    const shown = this.all ? list : list.slice(0, SHOWN);
    const { shared, load, totals, notes } = result;
    const groups = shared.groups.length + shared.lockstep.length + shared.help.length;
    const counted = COUNTED.map(([title, means, pick]) => [title, title === "Cloudflare check" ? turnstileTotalsLine(result) : means, pick(result) ?? []] as const).filter(([, , flags]) => flags.length > 0);
    return [
      quiet(scan.partial ? `Today so far, ${result.coveredHours} of 24 hours, scanned ${when(scan.ranAt)}.` : `The whole of ${shortDay(result.day)}, scanned ${when(scan.ranAt)}. Days are UTC.`),
      figures([count(totals.accounts), "accounts played"], [`${count(list.length)}${cut ? " or more" : ""}`, "with a sign of a robot"], [count(groups), "groups of accounts"], [count(load.loops.length), "stuck tabs"]),
      card(
        "Players to look at",
        shown.length ? h("ul", { class: "rows tall" }, ...shown.map((one) => this.suspect(result, one, pending))) : quiet("Nobody."),
        list.length > shown.length ? h("p", { class: "pad" }, btn(`Show all ${count(list.length)}`, () => {
          this.all = true;
          this.draw(this.value!);
        }, { key: "all" })) : null,
      ),
      card(
        "Accounts that go together",
        quiet("N1 and D1 are names for a network and a device in this scan only. Playing on one network is allowed."),
        groups
          ? h(
              "ul",
              { class: "rows tall" },
              ...shared.groups.map((group) => this.group(result, group, group.kind === "device" ? "One device" : "One network", pending)),
              ...shared.lockstep.map((pair) => this.group(result, { ...pair, userids: [pair.a, pair.b] }, "Signing in together", pending)),
              ...shared.help.map((group) => this.group(result, group, "Mostly helping each other", pending)),
            )
          : quiet("None."),
      ),
      load.loops.length ? fold(`Stuck tabs (${load.loops.length})`, "loops", quiet("Game tabs that are signed out and keep asking the server."), h("ul", { class: "rows tall" }, ...load.loops.map((loop) => h("li", {}, h("span", {}, h("strong", {}, `${loop.kind === "loop" ? "Tab in a loop" : "Many sign-ins"}, ${loop.label}`), h("p", {}, loop.why), loop.signedInAs.length ? h("p", { class: "links" }, ...loop.signedInAs.map((id) => this.name(result, id))) : null))))) : null,
      ...counted.map(([title, means, flags]) => fold(`${title} (${count(this.total(result, title, flags.length))})`, title, means ? quiet(means) : null, this.total(result, title, flags.length) > flags.length ? quiet(`The first ${count(flags.length)} are listed.`) : null, h("ul", { class: "rows tall" }, ...flags.map((flag) => h("li", {}, h("span", {}, this.name(result, flag.userid), h("p", {}, flag.why))))))),
      notes.length ? fold("About this scan", "notes", h("ul", { class: "bits" }, ...notes.map((note) => h("li", {}, note)))) : null,
    ];
  }

  private total(result: SuspiciousResult, title: string, listed: number): number {
    return Math.max(listed, result.listTotals?.[TOTALS[title] ?? ""] ?? 0);
  }

  private name(result: SuspiciousResult, userid: number): HTMLElement {
    const player = result.players[String(userid)];
    return player ? link(playerHash(userid), player.username) : h("span", {}, `Deleted account ${userid}`);
  }

  /** Level, new and banned, in words. */
  private marks(result: SuspiciousResult, userid: number): string {
    const player = result.players[String(userid)];
    if (!player) return "";
    const fresh = player.madeAt !== null && Date.parse(`${result.day}T00:00:00Z`) - Date.parse(player.madeAt) <= 13 * 86_400_000;
    return [player.level ? `Level ${player.level}` : null, fresh ? "new account" : null, player.banned ? "banned" : null].filter(Boolean).join(", ");
  }

  /** `place`: the list it stands in; one player can be in several, each with its own button. */
  private check(result: SuspiciousResult, userid: number, why: string, pending: readonly number[], place: string): Child {
    const player = result.players[String(userid)];
    if (pending.includes(userid)) return h("small", {}, "A picture check is waiting for them");
    if (!player || player.banned) return null;
    return this.asks.of(`check-${place}-${userid}`, {
      label: "Send a picture check",
      look: "",
      question: `Send ${player.username} a picture check?`,
      lines: ["They have to tap the right things in a picture before they can go on playing.", "They are not told why."],
      yes: "Yes, send it",
      run: async () => {
        try {
          await sendBotCheck(userid, why.slice(0, 300));
          this.desk.say(`A picture check is on its way to ${player.username}.`);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) throw err;
          this.desk.say("One is waiting for them already.");
        }
        await this.again();
      },
    });
  }

  private suspect(result: SuspiciousResult, { userid, reasons, replays }: Suspect, pending: readonly number[]): HTMLElement {
    const about = this.marks(result, userid);
    return h(
      "li",
      {},
      h("div", {}, h("p", {}, h("strong", {}, this.name(result, userid)), about ? h("small", {}, ` ${about}`) : null), h("ul", { class: "bits" }, ...reasons.map(({ check, why }) => h("li", {}, h("strong", {}, `${check}: `), why)))),
      h("div", { class: "askrow" }, replays.length ? linkBtn("Watch how they solved it", () => openCheckReplay(replays[0]!), `replay-${userid}`) : null, this.check(result, userid, `${reasons[0]!.check}: ${reasons[0]!.why}`, pending, "sign")),
    );
  }

  private group(result: SuspiciousResult, group: Together, title: string, pending: readonly number[]): HTMLElement {
    const size = group.size ?? group.userids.length;
    return h(
      "li",
      {},
      h(
        "div",
        {},
        h("p", {}, h("strong", {}, `${title}, ${group.label}`), h("small", {}, ` ${plural(size, "account")}`)),
        h("p", {}, group.why),
        h(
          "details",
          { attrs: { "data-key": `group-${title}-${group.label}` } },
          h("summary", {}, "The accounts"),
          h("ul", { class: "rows" }, ...group.userids.map((id) => h("li", {}, h("span", {}, this.name(result, id), h("small", {}, this.marks(result, id))), this.check(result, id, `${title}: ${group.why}`, pending, `${title}-${group.label}`)))),
          size > group.userids.length ? quiet(`The first ${count(group.userids.length)} of ${count(size)}.`) : null,
        ),
      ),
    );
  }
}
type Together = Partial<Omit<SuspiciousGroup, "label" | "userids" | "why">> & { readonly label: string; readonly userids: readonly number[]; readonly why: string };
