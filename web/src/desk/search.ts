import { searchPlayers, type PlayerMatch } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { errorWords } from "../admin/shiny";
import { face, ic, Region, when } from "./parts";
import { findPages, type Find } from "./more/pages";
import { playerHash } from "./route";

const TYPING_MS = 250;
let boxes = 0;

/** Finds a player by name, an earlier name, or account number; the one in the top bar also finds pages and settings by plain words. */
export class PlayerSearch {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly hits: Region;
  private timer = 0;
  private asked = 0;
  private pages: readonly Find[] = [];

  constructor(words: string, private readonly shortcut: boolean) {
    const n = ++boxes;
    this.input = h("input", {
      attrs: { id: `find-${n}`, type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: words, "aria-controls": `hits-${n}`, "aria-label": shortcut ? "Find a player, a page or a setting" : "Find a player by name or number" },
    });
    this.hits = new Region(h("div", { attrs: { id: `hits-${n}`, "aria-live": "polite" } }));
    this.element = h("div", { class: "search" }, h("label", {}, ic("search", 18), this.input, shortcut ? h("kbd", { attrs: { "aria-hidden": "true" } }, "/") : null), this.hits.element);
    this.input.addEventListener("input", () => {
      window.clearTimeout(this.timer);
      if (this.input.value.trim() === "") return this.clear(false);
      this.timer = window.setTimeout(() => void this.find(), TYPING_MS);
    });
    this.element.addEventListener("keydown", (event) => this.key(event));
    this.element.addEventListener("focusout", (event) => {
      if (this.shortcut && !this.element.contains(event.relatedTarget as Node | null)) this.show(null);
    });
    this.input.addEventListener("focus", () => {
      if (this.input.value.trim() && this.hits.element.childElementCount === 0) void this.find();
    });
  }

  clear(words = true): void {
    window.clearTimeout(this.timer);
    this.asked += 1;
    if (words) this.input.value = "";
    this.show(null);
  }

  private async find(): Promise<void> {
    const asked = ++this.asked;
    const q = this.input.value.trim();
    // The pages are known here: they show at once, the players when the server answers.
    this.pages = this.shortcut ? findPages(q) : [];
    if (this.pages.length) this.show("Looking for players…");
    try {
      const { players } = await searchPlayers(q);
      if (asked === this.asked) this.show(players);
    } catch (err) {
      if (asked === this.asked) this.show(`Could not search: ${errorWords(err)}`);
    }
  }

  private show(result: readonly PlayerMatch[] | string | null): void {
    this.hits.show(result === null ? null : [result, this.pages], (): Child[] => {
      if (result === null) return [];
      if (this.pages.length) return [h("ul", { class: "hits" }, ...this.pages.map((page) => h("li", {}, this.hit(page.href, `page-${page.href}`, ic("more"), page.label, page.line))), ...(typeof result === "string" ? [h("li", { class: "none" }, result)] : result.map((player) => this.player(player))))];
      if (typeof result === "string") return [h("p", { class: "hits none" }, result)];
      if (!result.length) return [h("p", { class: "hits none" }, "No player has that name. Try a part of it, or the account number.")];
      return [
        h(
          "ul",
          { class: "hits" },
          ...result.map((player) => this.player(player)),
        ),
      ];
    });
  }

  private hit(href: string, key: string, mark: Child, title: string, line: string): HTMLElement {
    const link = h("a", { attrs: { href, "data-key": key } }, mark, h("span", {}, title, h("small", {}, line)));
    link.addEventListener("click", () => this.clear());
    return link;
  }

  private player(player: PlayerMatch): HTMLElement {
    const about = [player.formerName ? `was ${player.formerName}` : null, player.bot ? "computer-run" : null, `number ${player.userid}`, `last here ${when(player.lastSeenAt)}`];
    return h("li", {}, this.hit(playerHash(player.userid), `hit-${player.userid}`, face(player.userid, player.picture), player.username, about.filter(Boolean).join(", ")));
  }

  private key(event: KeyboardEvent): void {
    const links = [...this.hits.element.querySelectorAll<HTMLAnchorElement>("a")];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "Escape") {
      this.clear();
      this.input.blur();
    } else if (event.key === "ArrowDown" && links.length) links[Math.min(at + 1, links.length - 1)]!.focus();
    else if (event.key === "ArrowUp" && at >= 0) (at === 0 ? this.input : links[at - 1]!).focus();
    else if (event.key === "Enter" && at < 0 && links.length) links[0]!.click();
    else return;
    event.preventDefault();
  }
}
