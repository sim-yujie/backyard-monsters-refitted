import { addWatchWord, fetchWatchWords, removeWatchWord, type WatchKind, type WatchWordView } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { plural } from "../../admin/format";
import { errorWords } from "../../admin/shiny";
import type { Desk } from "../frame";
import { btn, quiet, Region } from "../parts";
import { card, Page, press } from "./page";

/** The words the chat filter looks for. The rules themselves are the server's (`services/chat/chatFilter.ts`). */

interface Reading {
  readonly words: readonly WatchWordView[];
  readonly days: number;
}

const KINDS: readonly { kind: WatchKind; title: string; means: string; label: string; empty: string }[] = [
  {
    kind: "always",
    title: "Always caught",
    means: "A line with one of these comes to your Cases. From a new player (a yard under 3 days old) it is also hidden from everybody else.",
    label: "Word or phrase",
    empty: "No words yet.",
  },
  { kind: "near", title: "Caught only beside another word", means: "“FB” alone is mostly harmless talk, so these count only right before or after one of the words below.", label: "One word", empty: "No words yet." },
  { kind: "context", title: "The words that make those count", means: "For example “add” in “add me on FB”.", label: "One word", empty: "No words yet, so nothing in the list above is ever caught." },
];

/** One field and its button; the word typed stays while the lists are read again. */
class AddWord {
  readonly element: HTMLFormElement;
  private readonly input = h("input", { attrs: { type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "40" } });
  private readonly problem = h("p", { class: "need", attrs: { role: "alert", hidden: "" } });

  constructor(desk: Desk, kind: WatchKind, label: string, done: () => Promise<void>) {
    const add = btn("Add", null, { look: "primary", submit: true });
    this.input.id = `add-${kind}`;
    this.element = h("form", { class: "addrow", attrs: { novalidate: "" } }, h("label", { class: "field" }, h("span", {}, label), this.input), add, this.problem);
    const say = (words: string | null): void => {
      this.problem.hidden = words === null;
      this.problem.textContent = words ?? "";
    };
    this.input.addEventListener("input", () => say(null));
    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      const word = this.input.value.trim();
      if (!word) return say("Type a word first.");
      add.disabled = true;
      void addWatchWord(word, kind)
        .then(async (answer) => {
          this.input.value = "";
          desk.say(`“${answer.word.word}” is watched from now on.`);
          await done();
        })
        .catch((err: unknown) => say(`Not added: ${errorWords(err)}`))
        .finally(() => {
          add.disabled = false;
          this.input.focus();
        });
    });
  }
}

export class WordsPage extends Page<Reading> {
  private readonly lists = new Map(KINDS.map(({ kind }) => [kind, new Region(h("div", {}))]));

  constructor(desk: Desk) {
    super(desk, { id: "words", topics: ["words"], lede: "What the chat filter looks for in every room. A change counts within a minute." });
  }

  protected fetch(): Promise<Reading> {
    return fetchWatchWords().then(({ words, days }) => ({ words, days: days || 7 }));
  }

  protected parts(): Child[] {
    return KINDS.map(({ kind, title, means, label }) => card(title, quiet(means), new AddWord(this.desk, kind, label, () => this.again()).element, this.lists.get(kind)!.element));
  }

  protected draw({ words, days }: Reading): void {
    for (const { kind, empty } of KINDS) {
      const mine = words.filter((word) => word.kind === kind);
      this.lists.get(kind)!.show([mine, days], () => [
        mine.length
          ? h(
              "ul",
              { class: "rows" },
              ...mine.map((word) => {
                const remove = btn("Remove", () => void this.remove(word, remove), { look: "small", key: `word-${word.id}`, attrs: { "aria-label": `Remove “${word.word}”` } });
                return h("li", {}, h("span", {}, h("strong", {}, word.word), word.hits === null ? null : h("small", {}, word.hits ? `Caught in ${plural(word.hits, "line")} in ${days} days` : `Not seen in ${days} days`)), remove);
              }),
            )
          : quiet(empty),
      ]);
    }
  }

  private remove(word: WatchWordView, button: HTMLButtonElement): Promise<void> {
    return press(this.desk, button, async () => {
      await removeWatchWord(word.id);
      await this.again();
      return `“${word.word}” is not watched any more.`;
    });
  }
}
