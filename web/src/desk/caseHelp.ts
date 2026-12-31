import { h, type Child } from "../admin/dom";
import { plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import { fetchCase, pressCase, REASON_WORDS, setCritical, type CaseSuggestion, type CaseView, type CriticalReason, type GroupMember, type HandResult, type ServerFact } from "./calls";
import type { Fact, FactList } from "./facts";
import { draftField, type Desk, type Next } from "./frame";
import { errorList, reportErrors } from "./errorList";
import { btn, doneBox, errorBox, ic, link, linkBtn, quiet, Reader, reasonOf, Region, time, when } from "./parts";
import { caseHash } from "./route";

/**
 * What the server and Claude worked out about a case (docs/design/
 * new-dashboard.md "Cases that think along"), for a report's page and a
 * ticket's: the numbered facts, a likely cause, a repair, a draft, the same
 * problem of other players, and handing it over for a code fix. A dashed
 * purple edge always means Claude suggested it. Nothing here acts by itself.
 */

const NOTE_MAX = 1000;
const MARK_NOTE_MAX = 300;
const REASONS = Object.keys(REASON_WORDS) as CriticalReason[];

const RESULT_WORDS: Readonly<Record<HandResult, string>> = {
  fix_ready: "a fix is ready for the next version",
  not_a_fault: "it is not a fault in the game",
  need_info: "more is needed to find it",
  other: "see what it says",
};

/** One sentence per line: the first says it, the rest explain it. */
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u);
const itemised = (text: string): Child[] => {
  const [first, ...rest] = sentences(text);
  return [h("p", { class: "big" }, first!), rest.length > 1 ? h("ul", { class: "points" }, ...rest.map((one) => h("li", {}, one))) : rest.length ? h("p", {}, rest[0]!) : null];
};

/** The facts that say something is in order, when the server does not call them unusual. */
const FINE_WORDS: Readonly<Record<string, string>> = { errors: "no errors were recorded", "stuck-none": "nothing is stuck", storage: "storage is not full", version: "the game is the live version" };

/** A fact that is errors. A report's own line holds its place and the player's clock in its words. */
const errorBody = (errors: NonNullable<ServerFact["errors"]>): HTMLElement => {
  const others = Math.max(...errors.map((one) => one.others));
  const raw = errors.flatMap(({ message, place, screen, gameVersion, lastSeen }) =>
    reportErrors([message]).map((one) => ({ ...one, ...(!one.place && place && { place }), ...(screen && { screen }), ...(gameVersion && { gameVersion }), ...(lastSeen && { lastSeen }) })),
  );
  return h("div", {}, errorList(raw), others > 0 ? h("p", {}, `${others >= 199 ? "199 or more" : others} other ${others === 1 ? "player" : "players"} had one of these too.`) : null);
};

const guess = (tag: string, ...body: Child[]): HTMLElement => h("div", { class: "guess" }, h("p", { class: "tag" }, tag), ...body);

const loose = (text: string): string => text.replace(/\s+/g, " ").trim();
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

export class CaseHelp {
  view: CaseView | null = null;
  private error: unknown = null;
  /** A press on its way: no second one meanwhile. */
  private busy = false;
  private handing = false;
  /** The player's words in English, for under the original. */
  readonly translation = h("div", { class: "translated" });
  readonly cause = h("div", {});
  readonly repeats = h("div", {});
  readonly fix = h("div", {});
  readonly hand = h("div", {});
  readonly mark: MarkForm;
  private readonly translationRegion = new Region(this.translation);
  private readonly causeRegion = new Region(this.cause);
  private readonly repeatsRegion = new Region(this.repeats);
  private readonly fixRegion = new Region(this.fix);
  private readonly handRegion = new Region(h("div", {}));
  private readonly handForm: HTMLElement;
  private readonly handNote: HTMLTextAreaElement;
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly deps: {
      readonly facts: FactList;
      readonly changed: () => void;
      /** Opens the suggested repair's own "See what will change". False: it is not offered there. */
      readonly start: (repair: NonNullable<CaseSuggestion["repair"]>) => boolean;
    },
  ) {
    this.handNote = draftField(desk, `${key}:hand`, h("textarea", { attrs: { id: "hand-note", rows: "2", maxlength: String(NOTE_MAX) } }));
    this.handForm = h(
      "div",
      { class: "confirm", attrs: { role: "group", "aria-label": "Hand to Claude" } },
      h("h3", {}, "Hand to Claude for a code fix"),
      h("p", {}, "Claude gets the player's words, the facts above and what was suggested, without the player's name or email. The case waits as “With Claude”, and a fix comes to your Review Desk."),
      h("label", { class: "field", attrs: { for: "hand-note" } }, h("span", {}, "Add a line, ", h("small", {}, "if you like")), this.handNote),
      h("div", { class: "row" }, btn("Hand it over", () => void this.handOver(), { look: "primary", key: "hand-yes" }), btn("Not now", () => this.askHand(false), { key: "hand-no" })),
    );
    this.handForm.hidden = true;
    this.hand.append(this.handRegion.element, this.handForm);
    this.mark = new MarkForm(desk, key, () => void this.ask());
    void this.ask();
  }

  ask(): Promise<void> {
    return this.reader.ask();
  }

  private async read(): Promise<void> {
    try {
      this.take((await fetchCase(this.key)).case);
    } catch (err) {
      this.error = err;
      this.draw();
      this.deps.changed();
    }
  }

  take(view: CaseView): void {
    this.view = view;
    this.error = null;
    this.draw();
    this.deps.changed();
  }

  /** Its ticket was deleted on Discord, so there is only what the page itself read. */
  get gone(): boolean {
    return this.view === null && reasonOf(this.error) === "notFound";
  }

  get loading(): boolean {
    return this.view === null && this.error === null;
  }

  /** The server's numbered facts; null when they could not be read. */
  facts(): Fact[] | null {
    const cause = this.view?.suggestion.cause;
    const facts = this.view?.facts;
    const errors = facts?.some((fact) => fact.errors?.length) ?? false;
    // What is out of the ordinary and what the cause rests on; the rest is a press away.
    const main = (unusual: boolean | undefined, n: number): boolean => unusual === true || (cause?.facts.some((one) => one.n === n) ?? false);
    const fine = (id: string): string | undefined => (id === "errors" && errors ? undefined : FINE_WORDS[id]);
    return facts?.map(({ id, label, value, errors, source, at, unusual }, i) => ({ id, title: label, value: id === "seen" && at ? when(at) : value, restless: id === "seen", main: main(unusual, i + 1), ...(!unusual && fine(id) && { fine: fine(id)! }), ...(errors?.length && { body: () => errorBody(errors) }), source: at && id !== "seen" ? `${source}, ${when(at)}` : source })) ?? null;
  }

  /** "Storage", or "Attacked, 2 of 3" when others have that title too. */
  private factName(n: number): string {
    const facts = this.view?.facts ?? [];
    const label = facts[n - 1]?.label ?? `Fact ${n}`;
    const same = facts.flatMap((fact, i) => (fact.label === label ? [i + 1] : []));
    return same.length > 1 ? `${label}, ${same.indexOf(n) + 1} of ${same.length}` : label;
  }

  /** One press for the server; its answer is the case as it is then. */
  async press(what: Parameters<typeof pressCase>[1], body: { note?: string; other?: string } = {}, key = this.key): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const { case: answer } = await pressCase(key, what, body);
      if (key === this.key) this.take(answer);
      else await this.ask();
      return true;
    } catch (err) {
      this.desk.say(errorWords(err));
      void this.ask();
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** What the bar at the bottom says while the case is with Claude or came back. */
  next(answered: boolean): Next | null {
    const { hand } = this.view ?? {};
    if (hand?.state === "back") return { step: "fix", small: "Claude gave it back", words: sentence(RESULT_WORDS[hand.result ?? "other"]), go: "Read it" };
    if (hand?.state === "with" && answered) return { step: null, small: `With Claude since ${when(hand.at)}`, words: "Nothing to do until it comes back" };
    return null;
  }

  private draw(): void {
    const { view } = this;
    this.causeRegion.show([view?.suggestion, view?.finding, this.error !== null, this.gone], () => this.causeParts());
    if (!view) return;
    this.repeatsRegion.show([view.group, view.maybe, view.players], () => this.repeatParts(view));
    this.fixRegion.show(view.suggestion.repair, () => this.fixParts(view.suggestion.repair));
    this.drawHand();
    this.mark.show(view);
  }

  /**
   * Under the player's words, which stay the main text: Claude's English of
   * them, when they are in another language. `newestAt`: when the player last
   * wrote, as far as the page knows.
   */
  showTranslation(newestAt: string | null): void {
    const { translation = null, askedAt = null } = this.view?.suggestion ?? {};
    const older = askedAt !== null && newestAt !== null && Date.parse(newestAt) > Date.parse(askedAt);
    this.translationRegion.show([translation, askedAt, older], () =>
      translation
        ? [
            guess(
              `In English, translated by Claude${translation.language ? ` from ${translation.language}` : ""}`,
              h("p", { class: "pre words" }, translation.text),
              older ? h("p", { class: "care-note" }, "The newest message is not in it yet.") : null,
              h("small", {}, "Only for you, never sent to the player. It can hold mistakes."),
            ),
          ]
        : [],
    );
  }

  /* ── A likely cause ───────────────────────────────────────────────── */

  private causeParts(): Child[] {
    const { view } = this;
    if (!view) return this.error === null || this.gone ? [] : [errorBox(`The facts could not be gathered: ${errorWords(this.error)}`, () => void this.ask())];
    const { suggestion } = view;
    const { cause, check } = suggestion;
    const shown = suggestion.askedAt !== null;
    const moved = cause?.facts.flatMap(({ n, changed }) => (changed && n !== null ? [n] : [])) ?? [];
    const lost = cause?.facts.some(({ n }) => n === null);
    return [
      view.finding ? h("div", { class: "found" }, h("h3", {}, "What Claude found in the code"), h("p", { class: "pre" }, view.finding)) : null,
      shown
        ? guess(
            cause ? `Claude's suggestion, ${cause.sure}` : "Claude's suggestion",
            ...itemised(cause ? cause.text : "The facts do not show a cause."),
            cause?.facts.length
              ? h("p", { class: "rests" }, "Based on ", ...cause.facts.flatMap(({ n }) => (n === null ? [] : [n])).flatMap((n, i) => [i ? ", " : null, linkBtn(this.factName(n), () => this.deps.facts.point(n), `rests-${n}`)]))
              : null,
            moved.length || lost
              ? h("p", { class: "care-note" }, [moved.length ? `${moved.map((n) => this.factName(n)).join(" and ")} changed since.` : null, lost ? "A fact it rests on is gone since." : null].filter(Boolean).join(" "))
              : null,
            check ? h("p", {}, h("strong", {}, "To make sure: "), check) : null,
            h("small", {}, "Worked out ", time(suggestion.askedAt)),
          )
        : null,
      this.askLine(suggestion, shown),
    ];
  }

  private askLine({ state, why, canAsk }: CaseSuggestion, shown: boolean): Child {
    if (why && !(shown && state === "none")) return h("div", { class: "ask" }, quiet(shown ? "" : "No suggestion. ", why), !shown && state !== "waiting" && canAsk ? this.askButton("Ask Claude") : null);
    if (state === "waiting") return h("p", { class: "quiet", attrs: { role: "status" } }, shown ? "Claude looks at it again…" : "Claude looks at the facts. This takes a minute or two…");
    return null;
  }

  askButton(words: string): HTMLButtonElement {
    const button: HTMLButtonElement = btn(words, () => {
      button.disabled = true;
      void this.press("ask").then((done) => {
        if (!done) button.disabled = false;
      });
    }, { look: "small", key: "ask-claude" });
    return button;
  }

  /* ── The repair ───────────────────────────────────────────────────── */

  private fixParts(repair: CaseSuggestion["repair"]): Child[] {
    if (!repair) return [];
    if (repair.state === "done") return [doneBox("The suggested repair is done.")];
    if (repair.state === "gone") return [quiet("Claude suggested a repair, but it does not apply any more: the yard or the account changed since.")];
    return [
      guess(
        "Claude's suggested repair, not done",
        h("p", { class: "big" }, repair.words),
        repair.why ? h("p", {}, repair.why) : null,
        h(
          "div",
          { class: "row" },
          btn("See what will change", () => {
            if (!this.deps.start(repair)) this.desk.say("That repair is not offered any more. Look at the list below.");
          }, { look: "primary", key: "suggested" }),
          h("small", {}, "Nothing happens until you confirm."),
        ),
      ),
    ];
  }

  /* ── The same problem of others ───────────────────────────────────── */

  private repeatParts(view: CaseView): Child[] {
    const { group, maybe, players } = view;
    const item = (page: string, line: string, more: Child, ...buttons: Child[]): HTMLElement =>
      h("li", {}, h("p", {}, link(caseHash(page), line || "Open it"), more), h("div", { class: "row" }, ...buttons));
    return [
      group.length
        ? h(
            "details",
            { class: "do repeats", attrs: { "data-key": "repeats" } },
            h("summary", {}, players > 1 ? `${plural(players - 1, "more player has", "more players have")} the same problem` : `${plural(group.length, "more case")} about the same problem`),
            h(
              "ul",
              { class: "reps" },
              ...group.map((member) =>
                item(
                  member.page,
                  member.line,
                  h("small", {}, memberWords(member)),
                  btn("Not the same", () => void this.press("split", {}, member.page).then((done) => done && this.desk.say("Taken out. It is not put back by itself.")), { look: "small", key: `split-${member.key}` }),
                ),
              ),
            ),
            group.length > 1 ? h("p", {}, linkBtn("This case is the odd one out", () => void this.press("split"), "split-own")) : null,
          )
        : null,
      maybe.length
        ? h(
            "details",
            { class: "do repeats", attrs: { "data-key": "maybe" } },
            h("summary", {}, `${plural(maybe.length, "other case looks", "other cases look")} a bit alike`),
            h("ul", { class: "reps" }, ...maybe.map((one) => item(one.page, one.line, null, btn("Same problem", () => void this.press("join", { other: one.page }), { look: "small", key: `join-${one.key}` })))),
          )
        : null,
    ];
  }

  /* ── Hand to Claude ───────────────────────────────────────────────── */

  private askHand(on: boolean): void {
    this.handing = on;
    this.drawHand();
    if (on) {
      this.handNote.focus({ preventScroll: true });
      this.handForm.scrollIntoView({ block: "nearest" });
    } else this.hand.querySelector<HTMLElement>('[data-key="hand"]')?.focus({ preventScroll: true });
  }

  private async handOver(): Promise<void> {
    if (!(await this.press("hand", { note: this.handNote.value.trim() }))) return;
    this.handNote.value = "";
    this.handNote.dispatchEvent(new Event("input"));
    this.handing = false;
    this.drawHand();
    this.desk.say("Handed to Claude. A fix comes to your Review Desk");
  }

  private drawHand(): void {
    const hand = this.view?.hand ?? null;
    if (hand?.state === "with") this.handing = false;
    this.handForm.hidden = !this.handing;
    this.handRegion.show([hand, this.handing], (): Child[] => {
      if (hand?.state === "with")
        return [
          h(
            "div",
            { class: "handed" },
            h("p", {}, ic("arrow", 16), h("strong", {}, " With Claude for a code fix"), " since ", time(hand.at), "."),
            hand.note ? h("p", { class: "pre" }, "You wrote: ", hand.note) : null,
            quiet("Claude reads it when it runs, and a fix comes to your Review Desk."),
            h("div", { class: "row" }, btn("Take it back", () => void this.press("take-back").then((done) => done && this.desk.say("It is with you again")), { look: "small", key: "take-back" })),
          ),
        ];
      return [
        hand?.state === "back"
          ? h("div", { class: "handed back" }, h("p", {}, ic("back", 16), h("strong", {}, ` Claude gave it back: ${RESULT_WORDS[hand.result ?? "other"]}`), ", ", time(hand.backAt), "."), h("p", { class: "pre" }, hand.words))
          : null,
        this.handing ? null : h("p", { class: "other" }, "Is it a fault in the game itself? ", linkBtn(hand ? "Hand it to Claude again" : "Hand it to Claude", () => this.askHand(true), "hand")),
      ];
    });
  }
}

const memberWords = (member: GroupMember): string =>
  [
    member.username ?? "Player not known",
    when(member.at),
    member.open ? (member.answered ? "answered" : null) : "closed",
    member.by === "claude" ? "put together by Claude" : member.by === "owner" ? "put together by you" : null,
  ]
    .filter(Boolean)
    .join(", ");

/** The owner marks a case as critical. "Many players" is suggested from the count, never set by it. */
class MarkForm {
  readonly element: HTMLDetailsElement;
  private readonly hint = new Region(h("div", {}));
  private readonly foot = new Region(h("div", {}));
  private readonly pick: HTMLSelectElement;
  private readonly note: HTMLInputElement;
  private problem: string | null = null;
  private busy = false;
  private hinted = false;

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly done: () => void,
  ) {
    this.pick = h("select", { attrs: { id: "mark-why" } }, ...REASONS.map((reason) => h("option", { attrs: { value: reason } }, reason === "many_players" ? "Many players" : sentence(REASON_WORDS[reason]))));
    this.note = draftField(desk, `${key}:mark`, h("input", { attrs: { id: "mark-note", type: "text", maxlength: String(MARK_NOTE_MAX), autocomplete: "off" } }));
    this.element = h(
      "details",
      { class: "markform", attrs: { "data-key": "mark" } },
      h("summary", {}, "Mark as critical"),
      h(
        "div",
        { class: "form" },
        this.hint.element,
        h("label", { class: "field", attrs: { for: "mark-why" } }, "Why", this.pick),
        h("label", { class: "field", attrs: { for: "mark-note" } }, h("span", {}, "Note, ", h("small", {}, "if you like")), this.note),
        this.foot.element,
      ),
    );
    this.element.hidden = true;
    this.draw();
  }

  show(view: CaseView): void {
    this.element.hidden = view.critical?.state === "open";
    if (view.many && !this.hinted && view.critical === null) {
      this.hinted = true;
      this.element.open = true;
      this.pick.value = "many_players";
    }
    this.hint.show([view.many, view.players], () => (view.many ? [h("p", {}, h("strong", {}, `${plural(view.players, "player")} wrote about this lately.`), " That can be a reason to mark it.")] : []));
  }

  private async set(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.problem = null;
    this.draw();
    try {
      await setCritical(this.key, "open", this.note.value.trim(), this.pick.value as CriticalReason);
      this.note.value = "";
      this.note.dispatchEvent(new Event("input"));
      this.element.open = false;
      this.desk.say("Marked as critical. It blocks the next release");
      this.done();
    } catch (err) {
      this.problem = `Not marked: ${errorWords(err)}`;
    }
    this.busy = false;
    this.draw();
  }

  private draw(): void {
    this.foot.show([this.problem, this.busy], () => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      h("div", { class: "row" }, btn(this.busy ? "Saving…" : "Mark it", () => void this.set(), { key: "mark-yes", off: this.busy }), h("small", {}, "It then blocks the next release.")),
    ]);
  }
}

/**
 * Claude's draft in a reply box. It is put there only while the owner has
 * written nothing, a newer one never replaces their words, and while it says
 * something that is not so yet it cannot go out unchanged (the server
 * refuses it too).
 */
export class Draft {
  readonly head = new Region(h("div", {}));
  readonly foot = new Region(h("div", {}));
  private placed: string | null = null;
  private suggestion: CaseSuggestion | null = null;
  private stale = false;

  constructor(
    private readonly box: HTMLTextAreaElement,
    private readonly label: string,
    private readonly askButton: (words: string) => HTMLButtonElement,
    private readonly changed: () => void,
  ) {
    box.addEventListener("input", () => this.draw());
    this.draw();
  }

  /** `answeredAt`: when the team last wrote; an older draft is not for now. */
  take(suggestion: CaseSuggestion | null, answeredAt: string | null): void {
    this.suggestion = suggestion;
    const draft = suggestion?.draft ?? null;
    this.stale = draft !== null && answeredAt !== null && suggestion?.askedAt != null && answeredAt >= suggestion.askedAt;
    if (draft && !this.stale && draft.text !== this.placed && (this.box.value.trim() === "" || this.box.value === this.placed)) this.place(draft.text);
    this.draw();
  }

  private place(text: string): void {
    this.placed = text;
    this.box.value = text;
    // All of it to be seen at once, or it goes out half read.
    this.box.style.height = "auto";
    if (this.box.scrollHeight > 0) this.box.style.height = `${Math.min(this.box.scrollHeight + 6, 460)}px`;
    this.changed();
  }

  private get isDraft(): boolean {
    const draft = this.suggestion?.draft;
    return draft != null && this.box.value.trim() !== "" && [draft.text, draft.english].some((text) => loose(text) === loose(this.box.value));
  }

  /** The language of the draft in the box when it is not English, for a reply that goes to others too. */
  get foreign(): string | null {
    const language = this.isDraft ? this.suggestion?.draft?.language : undefined;
    return language && language !== "English" ? language : null;
  }

  /** Why the words in the box cannot go out, or null. */
  get lock(): string | null {
    return this.isDraft ? (this.suggestion?.draft?.lock ?? null) : null;
  }

  private draw(): void {
    const { suggestion, isDraft, lock, stale } = this;
    const draft = suggestion?.draft ?? null;
    const waiting = suggestion?.state === "waiting";
    const foreign = draft !== null && loose(draft.text) !== loose(draft.english);
    const more = suggestion !== null && !waiting && suggestion.canAsk && suggestion.askedAt !== null;
    this.box.classList.toggle("is-guess", isDraft);
    this.head.show([isDraft], () => [h("label", { attrs: { for: this.box.id } }, isDraft ? h("span", { class: "tag" }, "Draft by Claude, not sent") : h("strong", {}, this.label))]);
    this.foot.show([lock, isDraft, stale, draft, waiting, more, suggestion?.askedAt], () => [
      lock ? h("p", { class: "care-note" }, ic("lock", 16), h("span", {}, lock)) : null,
      foreign && isDraft ? guess(`The same in English, for you. The player reads it in ${draft.language || "their language"}.`, h("p", { class: "pre" }, draft.english)) : null,
      h(
        "div",
        { class: "row" },
        draft && !isDraft
          ? btn(stale ? "Use Claude's earlier draft" : "Use Claude's draft", () => {
              // Their own words are asked about first: they are not kept anywhere else.
              if (this.box.value.trim() && !window.confirm("Replace what you wrote with Claude's draft?")) return;
              this.place(draft.text);
              this.box.dispatchEvent(new Event("input"));
              this.box.focus();
            }, { look: "small", key: "use-draft" })
          : null,
        more ? this.askButton("Ask for a new draft") : null,
        waiting && suggestion?.askedAt ? quiet("Claude is writing a new one…") : null,
      ),
    ]);
  }
}
