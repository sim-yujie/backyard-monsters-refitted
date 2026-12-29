import { h, type Child } from "../../admin/dom";
import { errorWords } from "../../admin/shiny";
import { fetchMore, type MoreSummary } from "../calls";
import { touches, type Screen, type Topics } from "../frame";
import { errorBox, ic, link, Reader, Region } from "../parts";
import { moreHash } from "../route";
import { GROUPS, type PageInfo } from "./pages";

/** More: the pages that are not cases or players, by what the owner comes to do, each with what is on there now. */
export class MoreScreen implements Screen {
  readonly title = "More";
  readonly element: HTMLElement;
  private readonly list = new Region(h("div", { class: "moregrid" }));
  private readonly failed = new Region(h("div", {}));
  private more: MoreSummary | null = null;
  private readonly reader = new Reader(async () => {
    try {
      this.more = (await fetchMore()).more;
      this.failed.show(null, () => []);
    } catch (err) {
      this.failed.show(errorWords(err), () => [errorBox(`What is on now could not be read: ${errorWords(err)}`, () => void this.reader.ask())]);
    }
    this.draw();
  });

  constructor() {
    this.element = h("main", { class: "col tool wide" }, h("header", { class: "pagehead" }, h("h1", {}, "More")), this.failed.element, this.list.element);
    this.draw();
    void this.reader.ask();
  }

  refresh(topics: Topics): Promise<void> {
    return touches(topics, "announcements", "events", "settings", "service", "words", "moderators", "watches", "scans", "tickets") ? this.reader.ask() : Promise.resolve();
  }

  private draw(): void {
    this.list.show([this.more, new Date().toDateString()], () =>
      GROUPS.map(({ title, pages }) => h("section", {}, h("h2", {}, title), h("ul", {}, ...pages.filter((page) => !page.from).map((page) => this.item(page))))),
    );
  }

  private item(page: PageInfo): Child {
    const now = this.more && page.now?.(this.more);
    return h("li", {}, link(moreHash(page.id), h("span", {}, h("strong", {}, page.label), h("small", {}, page.line)), now ? h("span", { class: `now${now.on ? " on" : ""}` }, now.text) : null, ic("chev")));
  }
}
