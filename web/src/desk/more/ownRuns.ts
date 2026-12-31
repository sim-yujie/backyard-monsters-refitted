import { h } from "../../admin/dom";
import { everydayCalls } from "../../admin/everydayWasteland";
import { errorWords } from "../../admin/shiny";
import { ic, link, Region } from "../parts";
import { moreHash, type PageId } from "../route";
import { pageInfo } from "./pages";

/** What has its own switch and is not in the schedule: one line each on the Events page, with how it is now. */
interface OwnRun {
  readonly page: PageId;
  now(): Promise<{ text: string; on?: boolean }>;
}

const OWN: readonly OwnRun[] = [
  { page: "wasteland", now: () => everydayCalls.fetch().then(({ on }) => ({ text: on ? "On" : "Off", on })) },
];

export class OwnRuns {
  private readonly rows = new Region(h("ul", { class: "wait" }));
  readonly element = h("section", { class: "step card" }, h("h2", {}, "With a switch of their own"), this.rows.element);

  /** One that cannot be read says so on its own line. */
  async read(): Promise<void> {
    const states = await Promise.all(OWN.map((one) => one.now().catch((err: unknown) => ({ text: `Not read: ${errorWords(err)}`, on: false }))));
    this.rows.show(states, () =>
      OWN.map(({ page }, i) => {
        const { label, line } = pageInfo(page);
        const { text, on } = states[i]!;
        return h("li", {}, link(moreHash(page), h("span", {}, h("strong", {}, label), h("small", {}, line)), h("span", { class: `end${on ? " is-on" : ""}` }, text), ic("chev")));
      }),
    );
  }
}
