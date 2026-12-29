import { fetchChatLog, type ChatLogEntry } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { isPrivateMessage, roomLabel } from "../../admin/moderation";
import type { Desk } from "../frame";
import { btn, link, quiet, Region, time } from "../parts";
import { moreHash, playerHash } from "../route";
import { field, Page } from "./page";
import { localInput, localTime } from "./times";

/** What was said in the game's chat, by words, player, room and time. */

interface Reading {
  readonly lines: readonly ChatLogEntry[];
  readonly next: number | null;
}

const ROOMS = ["chat:mr1-global", "chat:mr2-global", "chat:mr3-global", "chat:inferno-global"] as const;

export class LinesPage extends Page<Reading> {
  private readonly region = new Region(h("div", {}));
  private readonly words = h("input", { attrs: { type: "search", autocomplete: "off" } });
  private readonly player = h("input", { attrs: { type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: "false" } });
  private readonly room = h("select", {}, h("option", { attrs: { value: "" } }, "Every room"), ...ROOMS.map((channel) => h("option", { attrs: { value: channel } }, roomLabel(channel))));
  private readonly until = h("input", { attrs: { type: "datetime-local" } });
  private readonly caught = h("input", { attrs: { type: "checkbox" } });
  private older: ChatLogEntry[] = [];
  private olderNext: number | null | undefined;
  /** Everything said in one room is listed: a line needs no link to its room. */
  private wholeRoom = false;

  constructor(desk: Desk, query: URLSearchParams) {
    super(desk, { id: "lines", topics: [], lede: "Every line, as it was typed. A player's name must be whole; words can be a part." });
    this.words.value = query.get("q") ?? "";
    this.player.value = query.get("player") ?? "";
    const room = query.get("room");
    if (room) {
      // A country's or an alliance's room, reached from one of its lines.
      if (![...this.room.options].some((one) => one.value === room)) this.room.append(h("option", { attrs: { value: room } }, roomLabel(room)));
      this.room.value = room;
    }
    const until = Number(query.get("until"));
    if (until) this.until.value = localInput(until);
  }

  private query(): Parameters<typeof fetchChatLog>[0] {
    const player = this.player.value.trim();
    return {
      ...(player ? (/^\d+$/.test(player) ? { userid: Number(player) } : { player }) : {}),
      ...(this.words.value.trim() ? { q: this.words.value.trim() } : {}),
      ...(this.room.value ? { channel: this.room.value } : {}),
      ...(localTime(this.until.value) === null ? {} : { until: localTime(this.until.value)! }),
      ...(this.caught.checked ? { flagged: true } : {}),
    };
  }

  protected fetch(): Promise<Reading> {
    const asked = this.query();
    this.wholeRoom = Boolean(asked.channel) && !asked.q && !asked.player && !asked.userid && !asked.flagged;
    return fetchChatLog(asked).then(({ lines, nextBefore }) => ({ lines, next: nextBefore }));
  }

  protected parts(): Child[] {
    const form = h(
      "form",
      { class: "step card form", attrs: { role: "search", novalidate: "" } },
      h("div", { class: "amounts" }, field("Words", this.words), field("Player, whole name or number", this.player), field("Room", this.room), field("Said before", this.until, "Empty: the newest.")),
      h("label", { class: "tick" }, this.caught, h("span", {}, "Only lines the word filter caught")),
      h("div", { class: "row" }, btn("Search", null, { submit: true, look: "primary" })),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.older = [];
      this.olderNext = undefined;
      history.replaceState(null, "", moreHash("lines", "", { q: this.words.value.trim(), player: this.player.value.trim(), room: this.room.value, until: localTime(this.until.value) ?? undefined }));
      void this.again();
    });
    return [form, this.region.element];
  }

  protected draw({ lines, next }: Reading): void {
    const all = [...lines, ...this.older].sort((a, b) => b.id - a.id);
    const more = this.olderNext === undefined ? next : this.olderNext;
    this.region.show([all, more, this.wholeRoom, new Date().toDateString()], () => [
      all.length ? h("ul", { class: "step card log said" }, ...all.map((line) => h("li", {}, h("small", {}, link(playerHash(line.userid), line.username ?? `Number ${line.userid}`), `, ${roomLabel(line.channel)}, `, time(line.at)), h("p", { class: "pre words" }, line.message), line.shown !== line.message ? h("small", {}, `Players saw: ${line.shown}`) : null, line.flagged ? h("small", { class: "need" }, "Caught by the word filter") : null, this.wholeRoom || isPrivateMessage(line.channel) ? null : h("small", {}, link(moreHash("lines", "", { room: line.channel, until: Date.parse(line.at) + 3 * 60_000 }), "The room at that time"))))) : quiet("No line fits."),
      more !== null
        ? h("p", { class: "pad" }, btn("Show older", () => void this.showOlder(more), { key: "older" }))
        : null,
    ]);
  }

  private async showOlder(before: number): Promise<void> {
    try {
      const answer = await fetchChatLog({ ...this.query(), before });
      const known = new Set([...this.value!.lines, ...this.older].map((line) => line.id));
      this.older.push(...answer.lines.filter((line) => !known.has(line.id)));
      this.olderNext = answer.nextBefore;
      this.draw(this.value!);
    } catch (err) {
      this.desk.say(`Not read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
