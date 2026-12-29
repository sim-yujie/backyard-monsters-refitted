import { isNotFound } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { errorWords } from "../admin/shiny";
import type { PlayerPic } from "./calls";
import type { CaseRow, OpenCases } from "./feeds";
import type { Topic } from "./live";
import { btn, errorBox, ic, link, linkBtn, reasonOf, Region, skeleton } from "./parts";
import { caseHash } from "./route";

export type Topics = ReadonlySet<Topic> | "all";

/** What every screen may use of the dashboard around it (`app.ts`). */
export interface Desk {
  readonly open: OpenCases;
  /** Short words at the bottom of the screen, read out too. */
  say(words: string): void;
  go(hash: string): void;
  /** Typed text, kept while the page is open: by case and field. */
  readonly drafts: Map<string, string>;
  /** Shows a picture large. */
  picture(src: string, alt: string): void;
  /** Remembers a player as opened lately, with their picture once it is known. */
  opened(userid: number, username: string, picture?: PlayerPic): void;
}

/** One place of the dashboard while it is on screen. */
export interface Screen {
  readonly element: HTMLElement;
  readonly title: string;
  /** Reads again what changed ("all" on coming back online). */
  refresh(topics: Topics): Promise<void>;
  /** The lists of open cases changed. */
  casesChanged?(): void;
  /** The player whose own actions this screen shows. */
  look?(): number;
  leave?(): void;
  /** The owner is back at this tab. */
  seen?(): void;
}

export const touches = (topics: Topics, ...mine: Topic[]): boolean => topics === "all" || mine.some((topic) => topics.has(topic));

/** Keeps what is typed in a field, also while another case is open. */
export const draftField = <F extends HTMLInputElement | HTMLTextAreaElement>(desk: Desk, key: string, field: F, start = "", changed?: () => void): F => {
  field.value = desk.drafts.get(key) ?? start;
  field.addEventListener("input", () => {
    if (field.value === start) desk.drafts.delete(key);
    else desk.drafts.set(key, field.value);
    changed?.();
  });
  return field;
};

export interface Next {
  /** The step that comes next, or null when nothing is left to do. */
  readonly step: string | null;
  readonly small: string;
  readonly words: string;
  /** The words on the button that goes there. */
  readonly go?: string;
  /** A step to stop at on the way, while the owner is still above it. */
  readonly via?: { readonly step: string; readonly words: string; readonly go: string };
  /** Instead of going to a step: the last press. */
  readonly act?: { readonly label: string; readonly run: () => void; readonly off?: boolean };
}

/** The page of a case: its steps on the left, the cards, the side, and the bar with the one next step. */
export class CaseFrame {
  readonly element: HTMLElement;
  /** Who it is about and its status: at the top beside the case, or right under its heading where there is no room beside it. */
  readonly who = h("div", { class: "who" });
  /** What else is beside the case, or below it: the note, the history... */
  readonly side = h("div", { class: "side-more" });
  private readonly aside = h("aside", { class: "side", attrs: { "aria-label": "About this case" } });
  private readonly wide = window.matchMedia?.("(min-width: 1200px)");
  private readonly head = new Region(h("header", { class: "chead" }));
  private readonly bar = new Region(h("div", { class: "in" }));
  private readonly bodies = new Map<string, HTMLElement>();
  private readonly cards = new Map<string, HTMLElement>();
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private here: string;
  private next: Next = { step: null, small: "", words: "" };
  private done: ReadonlySet<string> = new Set();
  private at = -1;
  private readonly notice = h("div", { attrs: { hidden: "" } });
  private readonly main: HTMLElement;

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly steps: readonly (readonly [string, string])[],
  ) {
    this.here = steps[0]![0];
    const nav = h(
      "nav",
      { class: "steps", attrs: { "aria-label": "Steps of this case" } },
      ...steps.map(([id, title]) => {
        const button = h("button", { attrs: { type: "button", "data-key": `step-${id}` }, onClick: () => this.jump(id) }, h("i", {}), h("span", {}, title));
        this.buttons.set(id, button);
        return button;
      }),
    );
    const cards = steps.map(([id, title]) => {
      const body = h("div", { class: "step-body" }, skeleton());
      const card = h(
        "section",
        { class: "step", attrs: { id: `s-${id}`, "aria-labelledby": `h-${id}` } },
        h("h2", { attrs: { id: `h-${id}`, tabindex: "-1" } }, title, h("span", { class: "ok", attrs: { hidden: "" } }, ic("ok", 16), "Done")),
        body,
      );
      this.bodies.set(id, body);
      this.cards.set(id, card);
      return card;
    });
    this.main = h("main", { class: "case" }, nav, h("div", { class: "col" }, this.head.element, this.notice, ...cards), this.aside);
    this.aside.append(this.side);
    this.placeWho();
    this.wide?.addEventListener?.("change", this.placeWho);
    this.element = h("div", {}, this.main, h("footer", { class: "bar", attrs: { "aria-label": "Next step" } }, this.bar.element));
    window.addEventListener("scroll", this.onScroll, { passive: true });
    this.draw();
  }

  leave(): void {
    window.removeEventListener("scroll", this.onScroll);
    this.wide?.removeEventListener?.("change", this.placeWho);
  }

  private readonly placeWho = (): void => {
    if (this.wide?.matches ?? true) this.aside.prepend(this.who);
    else this.head.element.after(this.who);
  };

  body(id: string): HTMLElement {
    return this.bodies.get(id)!;
  }

  /** What else is beside the case is below it on a narrow screen: this leads there, and is hidden on a wide one. */
  sideLink(words: string): HTMLElement {
    return h("span", { class: "to-side" }, linkBtn(words, () => this.side.scrollIntoView({ block: "start" }), "to-side"));
  }

  showHead(row: { critical: string | null; title: string; from: string }): void {
    this.head.show(row, () => [
      row.critical === null ? null : h("p", {}, h("span", { class: "mark crit" }, ic("warn", 14), row.critical)),
      h("h1", {}, row.title),
      h("p", { class: "quiet" }, row.from),
    ]);
  }

  /** The case cannot be shown: the reason instead of its steps. */
  fail(err: unknown, again: () => void, gone = "This case is not here any more."): void {
    const missing = isNotFound(err) && reasonOf(err) !== null;
    if (missing) return this.gone(gone);
    this.notice.replaceChildren(errorBox(`This case could not be read: ${errorWords(err)}`, again));
    this.failed();
  }

  gone(words: string): void {
    this.notice.replaceChildren(h("div", { class: "state" }, h("h1", {}, "Not here"), h("p", {}, words), h("p", {}, link("#/cases", "Open the list of cases"))));
    this.failed();
  }

  private failed(): void {
    this.notice.hidden = false;
    this.main.classList.add("is-failed");
  }

  ready(): void {
    this.notice.hidden = true;
    this.main.classList.remove("is-failed");
  }

  set(done: ReadonlySet<string>, next: Next): void {
    this.done = done;
    this.next = next;
    this.draw();
  }

  jump(id: string): void {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    this.cards.get(id)?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    document.getElementById(`h-${id}`)?.focus({ preventScroll: true });
  }

  /** The next or previous case of the list this one is in. */
  step(by: number): void {
    const rows = this.list();
    if (rows.length === 0) return this.desk.go("#/now");
    const now = rows.findIndex((row) => row.key === this.key);
    // Closed meanwhile: its place in the list is now the next one's.
    const to = now >= 0 ? now + by : by > 0 ? Math.max(this.at, 0) : this.at - 1;
    const row = rows[((to % rows.length) + rows.length) % rows.length]!;
    this.desk.go(row.key === this.key ? "#/now" : caseHash(row.key));
  }

  private list(): readonly CaseRow[] {
    return this.key.startsWith("idea-") ? this.desk.open.ideas.rows : this.desk.open.rows();
  }

  private readonly onScroll = (): void => {
    const middle = window.innerHeight * 0.45;
    let here = this.steps[0]![0];
    for (const [id, card] of this.cards) if (card.getBoundingClientRect().top < middle) here = id;
    if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) here = this.steps.at(-1)![0];
    if (here === this.here) return;
    this.here = here;
    this.draw();
  };

  draw(): void {
    const order = this.steps.map(([id]) => id);
    const via = this.next.via && order.indexOf(this.here) < order.indexOf(this.next.via.step) ? this.next.via : null;
    const { small, act } = this.next;
    const { step, words, go } = { ...this.next, ...via };
    this.steps.forEach(([id], i) => {
      const button = this.buttons.get(id)!;
      const done = this.done.has(id);
      button.classList.toggle("ok", done);
      button.classList.toggle("here", id === this.here);
      if (id === this.here) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
      button.querySelector("i")!.replaceChildren(done ? ic("ok", 14) : String(i + 1));
      const card = this.cards.get(id)!;
      card.querySelector<HTMLElement>(".ok")!.hidden = !done;
    });
    const rows = this.list();
    const found = rows.findIndex((row) => row.key === this.key);
    if (found >= 0) this.at = found;
    const press = act ? btn(act.label, act.run, { look: "primary", key: "bar-act", off: act.off ?? false }) : step && go && step !== this.here ? btn(go, () => this.jump(step), { look: "primary", key: "bar-go" }) : null;
    const place = found >= 0 ? `${this.key.startsWith("idea-") ? "Suggestion" : "Case"} ` : null;
    this.bar.show([place, found, rows.length, small, words, go, step === this.here, act?.label, act?.off, step], (): Child[] => [
      h(
        "span",
        { class: "pos" },
        h("button", { class: "iconbtn", attrs: { type: "button", "aria-label": "Previous case", "data-key": "bar-prev" }, onClick: () => this.step(-1) }, ic("back", 18)),
        found >= 0 ? h("span", {}, h("span", { class: "word" }, place), `${found + 1} of ${rows.length}`) : h("span", { class: "word" }, "Not in the open list"),
      ),
      h("p", {}, h("small", {}, small), h("strong", {}, words)),
      btn(step === null ? "Next case" : h("span", {}, h("span", { class: "word" }, "Later, "), h("span", { class: "next" }, "next case")), () => this.step(1), { look: "plain", key: "bar-next" }),
      press,
    ]);
  }
}
