import { fetchReportImage } from "../admin/api";
import { h } from "../admin/dom";
import { errorWords } from "../admin/shiny";
import type { Desk } from "./frame";
import { btn, quiet } from "./parts";

/** A picture sent with a report: loaded and shown as soon as the case opens. A press shows it large. */
export class Evidence {
  readonly element: HTMLElement;
  private readonly box = h("div", { class: "shot-box" });
  private src: string | null = null;
  private left = false;

  constructor(
    private readonly desk: Pick<Desk, "picture">,
    private readonly id: number,
    private readonly which: "screenshot" | "picture",
    private readonly words: string,
  ) {
    this.element = h("figure", { class: "shot" }, h("figcaption", {}, words), this.box);
    void this.load();
  }

  private async load(): Promise<void> {
    this.box.replaceChildren(quiet("Loading…"));
    try {
      const src = await fetchReportImage(this.id, this.which);
      if (this.left) return URL.revokeObjectURL(src);
      this.src = src;
      const open = h("button", { class: "shot-open", attrs: { type: "button", "data-key": `picture-${this.which}`, "aria-label": `${this.words}: show it large` } }, h("img", { attrs: { src, alt: this.words } }));
      open.addEventListener("click", () => this.desk.picture(src, this.words));
      this.box.replaceChildren(open);
    } catch (err) {
      this.box.replaceChildren(quiet(errorWords(err)), btn("Try again", () => void this.load(), { look: "small", key: `picture-${this.which}` }));
    }
  }

  leave(): void {
    this.left = true;
    if (this.src) URL.revokeObjectURL(this.src);
    this.src = null;
  }
}
