import { deleteAnnouncement, fetchAnnouncementImage, fetchAnnouncements, saveAnnouncement, type AdminAnnouncement, type AnnouncementLimits } from "../../admin/api";
import {
  announcementPreview,
  DEFAULT_LIMITS,
  draftProblem,
  emptyDraft,
  formOf,
  fromLocalInput,
  giftNeedsConfirm,
  giftWords,
  PICTURE_TYPES,
  pictureProblem,
  shrinkPicture,
  standing,
  toLocalInput,
  type Draft,
  type FormPicture,
} from "../../admin/announcements";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { errorWords } from "../../admin/shiny";
import type { Desk } from "../frame";
import { btn, errorBox, ic, link, quiet, Region, when } from "../parts";
import { moreHash } from "../route";
import { Ask, Asks, card, field, fold, Page, press } from "./page";
import { momentWords } from "./times";

/** The pop-ups players see after their yard loads: what shows now first, then what is coming, drafts, and old ones folded. */

interface Reading {
  readonly items: readonly AdminAnnouncement[];
  readonly limits: AnnouncementLimits;
}

const read = (): Promise<Reading> => fetchAnnouncements().then(({ announcements, limits }) => ({ items: announcements, limits: { ...DEFAULT_LIMITS, ...limits } }));
const giftText = (item: AdminAnnouncement): string => giftWords({ shiny: String(item.shiny), glimmers: String(item.glimmers ?? 0) });
const hasGift = (item: AdminAnnouncement): boolean => item.shiny > 0 || (item.glimmers ?? 0) > 0;

export class AnnouncementsPage extends Page<Reading> {
  private readonly list = new Region(h("div", {}));
  private readonly asks = new Asks();
  private timer = 0;

  constructor(desk: Desk) {
    super(desk, { id: "announcements", topics: ["announcements"], onReturn: true, lede: "Each player sees one once, after their yard loads, until they press “Got it”. The game's News keeps it." });
  }

  protected fetch(): Promise<Reading> {
    return read();
  }

  override leave(): void {
    super.leave();
    window.clearTimeout(this.timer);
  }

  protected parts(): Child[] {
    return [h("p", { class: "row" }, h("a", { class: "btn primary", attrs: { href: moreHash("announcements", "new") } }, "Write a new one")), this.list.element];
  }

  protected draw({ items }: Reading): void {
    const groups = [
      ["Showing now", items.filter((item) => item.live)],
      ["Coming", items.filter((item) => !item.live && standing(item).tone === "info")],
      ["Drafts", items.filter((item) => item.status === "draft")],
    ] as const;
    const ended = items.filter((item) => standing(item).word === "Ended");
    this.list.show([items, new Date().toDateString()], () => [
      ...groups.map(([title, mine]) => (mine.length || title === "Showing now" ? card(title, mine.length ? this.rows(mine) : quiet("Nothing. Players see no pop-up.")) : null)),
      ended.length ? fold(`Over (${ended.length})`, "ended", this.rows(ended)) : null,
    ]);
    // One that starts or ends by the clock changes nothing in the database: read again then.
    window.clearTimeout(this.timer);
    const next = Math.min(...items.filter((item) => item.status === "published").flatMap((item) => [item.startsAt, item.endsAt]).map((at) => (at ? Date.parse(at) - Date.now() : 0)).filter((ms) => ms > 0));
    if (Number.isFinite(next)) this.timer = window.setTimeout(() => void this.again(), Math.min(next + 1_000, 86_400_000));
  }

  private rows(items: readonly AdminAnnouncement[]): HTMLElement {
    return h(
      "ul",
      { class: "rows tall" },
      ...items.map((item) => {
        const facts = [
          item.startsAt && !item.live && item.status === "published" ? `Starts ${when(item.startsAt)}` : null,
          item.endsAt ? `${Date.parse(item.endsAt) > Date.now() ? "Until" : "Ended"} ${when(item.endsAt)}` : item.live ? "No end set" : null,
          item.imageIds.length ? plural(item.imageIds.length, "picture") : null,
          item.status === "published" ? `${count(item.dismissals)} pressed “Got it”` : null,
          hasGift(item) ? `Gift: ${giftText(item)}, ${count(item.claims)} claimed` : null,
          `Changed ${when(item.updatedAt)}`,
        ].filter((words): words is string => words !== null);
        return h(
          "li",
          {},
          h("span", {}, h("strong", {}, item.title), h("ul", { class: "bits" }, ...facts.map((words) => h("li", {}, words)))),
          h(
            "div",
            { class: "askrow" },
            h("a", { class: "btn small", attrs: { href: moreHash("announcements", item.id), "data-key": `edit-${item.id}`, "aria-label": `Change “${item.title}”` } }, "Change"),
            this.asks.of(`delete-${item.id}`, {
              label: "Delete",
              look: "",
              question: `Delete “${item.title}”?`,
              lines: [item.live ? "It disappears for every player at once, also from News." : "It cannot be brought back.", ...(item.live && hasGift(item) ? ["Players who did not claim the gift yet cannot any more."] : [])],
              yes: "Yes, delete",
              run: async () => {
                await deleteAnnouncement(item.id);
                this.desk.say("Deleted.");
                await this.again();
              },
            }),
          ),
        );
      }),
    );
  }
}

/** What is typed for each, pictures too, while the dashboard stays open. */
const kept = new Map<string, Draft>();

export class AnnouncementEditor extends Page<Reading> {
  private readonly mark: string;
  private draft: Draft = emptyDraft();
  private readonly preview = new Region(h("div", {}));
  private readonly pictures = new Region(h("div", {}));
  private readonly notes = new Region(h("div", {}));
  private readonly save: Ask;
  private readonly plain = new Region(h("div", {}));
  private readonly foot = h("div", { class: "form" });
  private problem: string | null = null;
  private busy = false;
  private started = false;

  constructor(
    desk: Desk,
    private readonly id: number | null,
  ) {
    super(desk, { id: "announcements", title: id === null ? "New announcement" : "Change announcement", topics: ["announcements"], lede: null, wide: true });
    this.mark = `announcement:${id ?? "new"}`;
    this.save = new Ask("publish", { label: "Publish", question: "", yes: "", run: () => Promise.resolve() });
  }

  protected fetch(): Promise<Reading> {
    return read();
  }

  private get saved(): AdminAnnouncement | undefined {
    return this.value?.items.find((item) => item.id === this.id);
  }

  protected parts(): Child[] {
    const item = this.saved;
    if (this.id !== null && !item) return [h("div", { class: "state" }, h("p", {}, "This announcement is not here any more."), link(moreHash("announcements"), "See all announcements"))];
    const before = this.desk.drafts.has(this.mark) ? kept.get(this.mark) : undefined;
    this.started = true;
    if (before) this.draft = before;
    else if (item) {
      this.draft = { title: item.title, body: item.body, status: item.status, startsAt: toLocalInput(item.startsAt), endsAt: toLocalInput(item.endsAt), pictures: [], shiny: item.shiny > 0 ? String(item.shiny) : "", glimmers: item.glimmers > 0 ? String(item.glimmers) : "" };
      if (item.imageIds.length) void this.loadPictures(item.imageIds);
    }
    const { limits } = this.value!;
    const bind = <F extends HTMLInputElement | HTMLTextAreaElement>(input: F, key: "title" | "body" | "startsAt" | "endsAt" | "shiny" | "glimmers"): F => {
      input.value = this.draft[key];
      input.addEventListener("input", () => this.set({ [key]: input.value }));
      return input;
    };
    const text = (type: string, attrs: Record<string, string> = {}): HTMLInputElement => h("input", { attrs: { type, autocomplete: "off", ...attrs } });
    const claimed = (item?.claims ?? 0) > 0;
    const locked: Record<string, string> = claimed ? { disabled: "" } : {};
    const form = h(
      "form",
      { class: "form", attrs: { novalidate: "" } },
      field("Title", bind(text("text", { maxlength: String(limits.titleMax) }), "title")),
      field("What it says", bind(h("textarea", { attrs: { rows: "7", maxlength: String(limits.bodyMax) } }), "body"), "An empty line starts a new paragraph. An address that begins with https:// becomes a link."),
      this.pictures.element,
      h("div", { class: "amounts" }, field("Shows from", bind(text("datetime-local"), "startsAt"), "Your time. Empty: at once."), field("Until", bind(text("datetime-local"), "endsAt"), "Empty: until you change it.")),
      h(
        "div",
        { class: "amounts" },
        field("Gift of Shiny", bind(text("text", { inputmode: "numeric", placeholder: "None", ...locked }), "shiny"), claimed ? `${count(item!.claims)} players have it, so it cannot change.` : "For each player, once, when they press Claim."),
        field("Gift of Glimmers", bind(text("text", { inputmode: "numeric", placeholder: "None", ...locked }), "glimmers"), claimed ? "Claimed, so it cannot change." : "The coins for decorations, 5 to 500 each."),
      ),
      this.notes.element,
      this.foot,
    );
    form.addEventListener("submit", (event) => event.preventDefault());
    return [h("div", { class: "sidebyside" }, h("section", { class: "step card" }, form), h("section", { class: "look" }, h("h2", {}, "How players see it"), this.preview.element))];
  }

  protected draw(): void {
    if (this.started) this.show();
  }

  private set(change: Partial<Draft>): void {
    this.draft = { ...this.draft, ...change };
    kept.set(this.mark, this.draft);
    this.desk.drafts.set(this.mark, this.draft.title || this.draft.body || "changed");
    this.problem = null;
    this.save.back();
    this.show();
  }

  private forget(): void {
    kept.delete(this.mark);
    this.desk.drafts.delete(this.mark);
  }

  private async loadPictures(ids: readonly number[]): Promise<void> {
    const pictures: FormPicture[] = [];
    // One that cannot be shown is still kept unless the owner removes it.
    for (const id of ids) pictures.push({ kind: "saved", id, src: await fetchAnnouncementImage(id).catch(() => "") });
    if (this.gone) return;
    this.draft = { ...this.draft, pictures: [...pictures, ...this.draft.pictures] };
    if (kept.has(this.mark)) kept.set(this.mark, this.draft);
    this.show();
  }

  private async addPictures(files: FileList | null): Promise<void> {
    const { limits } = this.value!;
    for (const file of files ?? []) {
      const bad = this.draft.pictures.length >= limits.images ? `At most ${limits.images} pictures.` : pictureProblem(file);
      if (bad) {
        this.problem = bad;
        break;
      }
      try {
        const data = await shrinkPicture(file, limits.imageBytesMax);
        this.set({ pictures: [...this.draft.pictures, { kind: "new", data, src: data }] });
      } catch (err) {
        this.problem = `The picture could not be used: ${errorWords(err)}`;
      }
    }
    this.show();
  }

  private async send(status: Draft["status"]): Promise<void> {
    const { announcement } = await saveAnnouncement(this.id, formOf({ ...this.draft, status }));
    this.forget();
    this.desk.say(status === "draft" ? "Kept as a draft. Players do not see it." : announcement.live ? "Players see it now." : "Saved. It shows when its time comes.");
    this.desk.go(moreHash("announcements"));
  }

  private async quietly(status: Draft["status"], button: HTMLButtonElement): Promise<void> {
    this.problem = draftProblem({ ...this.draft, status }, this.value!.limits);
    if (this.problem === null) {
      this.busy = true;
      await press(this.desk, button, async () => {
        await this.send(status);
        return null;
      });
      this.busy = false;
    }
    if (!this.gone) this.show();
  }

  private show(): void {
    const { limits } = this.value!;
    const { draft } = this;
    const item = this.saved;
    const live = item?.status === "published";
    this.preview.show([draft.title, draft.body, draft.shiny, draft.glimmers, draft.pictures.map((one) => one.src)], () => [announcementPreview(draft)]);
    this.pictures.show([draft.pictures.map((one) => one.src), limits.images], () => {
      const file = h("input", { class: "sr", attrs: { type: "file", accept: PICTURE_TYPES.join(","), multiple: "", id: "ann-file" } });
      file.addEventListener("change", () => void this.addPictures(file.files));
      return [
        h("p", {}, h("strong", {}, "Pictures"), h("small", {}, ` Up to ${limits.images}, on top of the words`)),
        h(
          "ul",
          { class: "thumbs" },
          ...draft.pictures.map((one, i) => h("li", {}, one.src ? h("img", { attrs: { src: one.src, alt: `Picture ${i + 1}` } }) : quiet("Not shown"), btn("Remove", () => this.set({ pictures: draft.pictures.filter((_, j) => j !== i) }), { look: "small", attrs: { "aria-label": `Remove picture ${i + 1}` } }))),
          draft.pictures.length < limits.images ? h("li", {}, file, h("label", { class: "btn small", attrs: { for: "ann-file" } }, ic("photo", 16), "Add a picture")) : null,
        ),
      ];
    });
    this.notes.show([this.problem], () => (this.problem ? [errorBox(this.problem)] : []));
    const from = fromLocalInput(draft.startsAt);
    const until = fromLocalInput(draft.endsAt);
    const later = from !== null && Date.parse(from) > Date.now();
    const gift = giftNeedsConfirm({ ...draft, status: "published" }, item);
    const publish = this.save.with({
      label: live ? "Save the changes" : "Publish",
      question: live ? "Change what players see?" : "Show this to every player?",
      lines: [
        later ? `It shows from ${momentWords(Date.parse(from))}, your time.` : "Players see it at once, or the next time their yard loads.",
        until ? `It goes on ${momentWords(Date.parse(until))}, your time.` : "It stays until you change it.",
        ...(gift ? [`Every player can claim ${giftWords(draft)} once.`, "What is claimed cannot be taken back, and the amount cannot change after the first claim."] : []),
        ...(live ? ["Players who pressed “Got it” do not see it again."] : []),
      ],
      yes: gift ? "Yes, publish with the gift" : live ? "Yes, save" : "Yes, publish",
      check: () => draftProblem({ ...this.draft, status: "published" }, limits),
      run: () => this.send("published"),
    });
    this.plain.show([live, this.busy], () => {
      const keep = btn(live ? "Take it down, keep as a draft" : "Keep as a draft", () => void this.quietly("draft", keep), { key: "draft", off: this.busy });
      return [h("div", { class: "row" }, keep, btn("Forget the changes", () => {
        this.forget();
        this.desk.go(moreHash("announcements"));
      }, { look: "plain", key: "forget" }))];
    });
    if (!this.foot.childElementCount) this.foot.append(publish, this.plain.element);
  }
}
