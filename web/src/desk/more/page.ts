import { h, type Child } from "../../admin/dom";
import { errorWords } from "../../admin/shiny";
import { touches, type Desk, type Screen, type Topics } from "../frame";
import type { Topic } from "../live";
import { btn, errorBox, ic, link, Reader, Region, skeleton, type IconName } from "../parts";
import { moreHash, type PageId } from "../route";
import { pageInfo } from "./pages";

/** What the pages under More are made of. */

export interface About {
  readonly id: PageId;
  /** Instead of the page's own name: one event, one conversation. */
  readonly title?: string;
  /** Null: none. Without it, the page's line from the menu. */
  readonly lede?: string | null;
  /** Read again when the server says one of these changed. */
  readonly topics: readonly Topic[];
  /** The page above, when it is not the one from the menu. */
  readonly up?: { readonly href: string; readonly words: string };
  readonly wide?: boolean;
  /** Read again when the owner comes back to the tab: for figures nothing tells about. */
  readonly onReturn?: boolean;
}

/** One page: its head, then what `draw` makes of what `fetch` read. What was read stays on screen when a later reading fails. */
export abstract class Page<T> implements Screen {
  readonly element: HTMLElement;
  readonly title: string;
  protected value: T | null = null;
  protected readonly body = h("div", { class: "pagebody" }, skeleton());
  private readonly failed = new Region(h("div", {}));
  private readonly reader = new Reader(() => this.read());
  private laid = false;
  protected gone = false;

  constructor(
    protected readonly desk: Desk,
    protected readonly about: About,
  ) {
    const info = pageInfo(about.id);
    this.title = about.title ?? info.label;
    const up = about.up ?? (about.title ? { href: moreHash(about.id), words: info.label } : info.from ? { href: moreHash(info.from), words: pageInfo(info.from).label } : { href: "#/more", words: "More" });
    const lede = about.lede === undefined ? `${info.line}.` : about.lede;
    this.element = h(
      "main",
      { class: `col tool page${about.wide ? " wide" : ""}` },
      h("p", { class: "up" }, link(up.href, ic("back", 16), up.words)),
      h("header", { class: "pagehead" }, h("h1", {}, this.title)),
      lede ? h("p", { class: "lede" }, lede) : null,
      this.failed.element,
      this.body,
    );
    // The page's own fields are set only after this returns.
    queueMicrotask(() => void this.reader.ask());
  }

  protected abstract fetch(): Promise<T>;
  /** The page's fixed parts, in order; asked for once, when there is something to show. */
  protected abstract parts(): Child[];
  protected abstract draw(value: T): void;

  refresh(topics: Topics): Promise<void> {
    return touches(topics, ...this.about.topics) ? this.reader.ask() : Promise.resolve();
  }

  /** The owner is back at this tab. */
  seen(): void {
    if (this.about.onReturn) void this.reader.ask();
  }

  leave(): void {
    this.gone = true;
  }

  protected again(): Promise<void> {
    return this.reader.ask();
  }

  protected take(value: T): void {
    this.value = value;
    if (!this.laid) {
      this.laid = true;
      this.body.replaceChildren(...this.parts().filter((part): part is Node => part instanceof Node));
    }
    this.draw(value);
  }

  private async read(): Promise<void> {
    try {
      const value = await this.fetch();
      if (this.gone) return;
      this.failed.show(null, () => []);
      this.take(value);
    } catch (err) {
      if (this.gone) return;
      this.fail(err);
    }
  }

  private fail(err: unknown): void {
    const words = errorWords(err);
    this.failed.show(words, () => [errorBox(this.value === null ? `This could not be read: ${words}` : `Not up to date, the last reading failed: ${words}`, () => void this.again())]);
    if (this.value === null) this.body.replaceChildren();
  }
}

/** A white card with a heading. */
export const card = (title: Child, ...children: Child[]): HTMLElement => h("section", { class: "step card" }, h("h2", {}, title), ...children);
/** The same, shut until the owner opens it. `key` keeps it open when the page is drawn again. */
export const fold = (title: Child, key: string, ...children: Child[]): HTMLDetailsElement =>
  h("details", { class: "fold", attrs: { "data-key": `fold-${key}` } }, h("summary", {}, h("h2", {}, title)), h("div", { class: "folded" }, ...children));

export const field = (label: Child, input: HTMLElement, hint?: Child): HTMLElement => h("label", { class: "field" }, h("span", {}, label), input, hint ? h("small", {}, hint) : null);

/** "Name: value" lines, one to a row. */
export const pairs = (...rows: (readonly [Child, Child] | null)[]): HTMLElement =>
  h("dl", { class: "pairs" }, ...rows.filter((row) => row !== null && row[1] !== null && row[1] !== "").map((row) => h("div", {}, h("dt", {}, row![0]), h("dd", {}, row![1]))));

/** A few big numbers in a row. */
export const figures = (...items: (readonly [value: Child, label: string, more?: Child])[]): HTMLElement =>
  h("ul", { class: "figs" }, ...items.map(([value, label, more]) => h("li", {}, h("strong", {}, value), h("span", {}, label), more ? h("small", {}, more) : null)));

export type Level = "ok" | "warn" | "bad";
const LEVEL_ICON: Readonly<Record<Level, IconName>> = { ok: "ok", warn: "warn", bad: "warn" };
const LEVEL_WORD: Readonly<Record<Level, string>> = { ok: "Fine", warn: "Look at this", bad: "Problem" };
/** One line of a list of states: a mark, what it is, how it is, and a line more. */
export const state = (level: Level, label: Child, value: Child, ...more: Child[]): HTMLElement =>
  h("li", { class: `is-${level}` }, h("span", { class: "lvl" }, ic(LEVEL_ICON[level], 18), h("span", { class: "sr" }, LEVEL_WORD[level])), h("div", {}, h("p", { class: "what" }, h("strong", {}, label), h("span", {}, value)), ...more));

/** Several to choose from as buttons in one row. */
export const segments = <V extends string>(label: string, name: string, choices: readonly (readonly [V, string])[], now: V, pick: (value: V) => void): HTMLElement =>
  h(
    "div",
    { class: "seg", attrs: { role: "radiogroup", "aria-label": label } },
    ...choices.map(([value, words]) => {
      const radio = h("input", { attrs: { type: "radio", name, value, "data-key": `${name}-${value}` } });
      radio.checked = value === now;
      radio.addEventListener("change", () => pick(value));
      return h("label", {}, radio, h("span", {}, words));
    }),
  );

export interface Question {
  /** The button before the question. */
  readonly label: string;
  /** Asked before the press counts, with what players will notice. */
  readonly question: string;
  /** What it does, one line each. */
  readonly lines?: readonly Child[];
  readonly yes: string;
  readonly run: () => Promise<void>;
  readonly look?: "primary" | "danger" | "";
  readonly off?: boolean;
  /** Says why it cannot be asked yet (a field to fill in), or null. */
  readonly check?: () => string | null;
}

/** A button that says what will happen and asks once more, in place. Keeps where it was when its page is drawn again. */
export class Ask {
  readonly element: HTMLElement;
  private readonly region: Region;
  private stage: "idle" | "ask" | "busy" = "idle";
  private problem: string | null = null;
  private asked: Question | null = null;

  constructor(
    private readonly key: string,
    private question: Question,
  ) {
    this.region = new Region(h("div", { class: "asks", attrs: { "data-ask": key } }));
    this.element = this.region.element;
    this.draw();
  }

  with(question: Question): HTMLElement {
    this.question = question;
    this.draw();
    return this.element;
  }

  /** What it was about has changed: ask again from the start. */
  back(): void {
    if (this.stage === "busy") return;
    this.stage = "idle";
    this.asked = null;
    this.problem = null;
    this.draw();
  }

  private start(): void {
    this.problem = this.question.check?.() ?? null;
    if (this.problem === null) {
      this.asked = this.question;
      this.stage = "ask";
    }
    this.draw();
    if (this.stage === "ask") this.element.querySelector<HTMLElement>(`[data-key="${this.key}-yes"]`)?.focus();
  }

  private async run(): Promise<void> {
    if (this.stage !== "ask" || !this.asked) return;
    this.stage = "busy";
    this.draw();
    try {
      await this.asked.run();
      this.stage = "idle";
      this.problem = null;
    } catch (err) {
      this.stage = "idle";
      this.problem = `Not done: ${errorWords(err)}`;
    }
    this.asked = null;
    this.draw();
  }

  private draw(): void {
    // The question stands as it was asked, whatever the page reads meanwhile.
    const { label, question, lines = [], yes, look = "primary", off } = this.asked ?? this.question;
    const busy = this.stage === "busy";
    this.region.show([this.stage, this.problem, label, question, lines.map(String), yes, look, off], () => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      this.stage === "idle"
        ? h("div", { class: "row" }, btn(`${label}…`, () => this.start(), { look, key: `${this.key}-ask`, off: off ?? false }))
        : h(
            "div",
            { class: "confirm", attrs: { role: "group", "aria-label": "Confirm" } },
            h("p", {}, h("strong", {}, question)),
            lines.length ? h("ul", { class: "effects" }, ...lines.map((line) => h("li", {}, line))) : null,
            h("div", { class: "row" }, btn(busy ? "Working…" : yes, () => void this.run(), { look, key: `${this.key}-yes`, off: busy }), btn("Go back", () => this.back(), { key: `${this.key}-back`, off: busy })),
          ),
    ]);
  }
}

/** The questions of a page, by key, so that one being asked is not lost when its row is drawn again. */
export class Asks {
  private readonly all = new Map<string, Ask>();

  of(key: string, question: Question): HTMLElement {
    let one = this.all.get(key);
    if (!one) this.all.set(key, (one = new Ask(key, question)));
    return one.with(question);
  }

  back(key: string): void {
    this.all.get(key)?.back();
  }
}

/** Runs a press that needs no question; says so when it fails. */
export const press = async (desk: Desk, button: HTMLButtonElement | null, run: () => Promise<string | null>): Promise<void> => {
  if (button) button.disabled = true;
  try {
    const words = await run();
    if (words) desk.say(words);
  } catch (err) {
    desk.say(`Not done: ${errorWords(err)}`);
  } finally {
    if (button) button.disabled = false;
  }
};

/** Goes to the setting an address names (`?at=`), once it is there. */
export const goToSetting = (body: HTMLElement, at: string | null): void => {
  if (!at) return;
  const target = body.querySelector<HTMLElement>(`[data-at="${CSS.escape(at)}"]`);
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.classList.add("is-next");
  requestAnimationFrame(() => target.scrollIntoView?.({ block: "start" }));
};
