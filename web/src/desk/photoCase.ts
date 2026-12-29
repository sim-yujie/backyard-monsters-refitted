import { actOnPhoto, type PhotoAction, type PhotoCaseView } from "../admin/api";
import { h } from "../admin/dom";
import { plural } from "../admin/format";
import { closedWords, reporterWords } from "../admin/photos";
import { fetchPhotos } from "./calls";
import { FactList, playerCard, PlayerReading } from "./facts";
import { DecisionForm, type Choice, type Decision } from "./forms";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { btn, doneBox, quiet, Reader, Region, when } from "./parts";

/** A reported profile photo: keep it, take it away, or stop this player's uploads. */

const DONE: Readonly<Record<PhotoAction, string>> = { keep: "Photo kept", remove: "Photo removed", block: "Photo removed and uploads blocked", unblock: "Uploads allowed again" };

export const photoChoices = (name: string): Choice[] => [
  { id: "keep", label: "Keep the photo", means: "Everyone sees it, and the reports are closed.", reason: null, question: () => `Keep ${name}'s photo?`, yes: "Yes, keep it" },
  { id: "remove", label: "Remove the photo", means: "The player can choose another.", reason: null, question: () => `Remove ${name}'s photo?`, yes: "Yes, remove it" },
  { id: "block", label: "Remove and block", means: "The photo goes, and they cannot upload another.", danger: true, reason: null, question: () => `Remove ${name}'s photo and block uploads?`, yes: "Yes, remove and block" },
];

/** Only a real picture's data URL is shown. */
export const safePhoto = (photo: string | null): string | null => (photo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) ? photo : null);

export class PhotoCase implements Screen {
  readonly title = "Photo report";
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private view: PhotoCaseView | null = null;
  private readonly player: PlayerReading;
  private readonly picture = new Region(h("div", {}));
  private readonly facts = new FactList();
  private readonly card = new Region(h("div", {}));
  private readonly result = h("div", { attrs: { role: "status" } });
  private readonly formBox = h("div", {});
  /** The upload the form decides about: another one asks again. */
  private formFor: number | null = null;
  private readonly state = new Region(h("div", {}));
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly userid: number,
  ) {
    this.key = `photo-${userid}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "The report"],
      ["know", "Facts"],
      ["fix", "Your decision"],
    ]);
    this.element = this.frame.element;
    this.player = new PlayerReading(userid, () => this.view && this.draw());
    void this.reader.ask();
    void this.player.refresh("all");
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([touches(topics, "photos") ? this.reader.ask() : undefined, this.player.refresh(topics)]);
  }

  casesChanged(): void {
    this.frame.draw();
  }

  look(): number {
    return this.userid;
  }

  step(by: number): void {
    this.frame.step(by);
  }

  leave(): void {
    this.frame.leave();
  }

  private async read(): Promise<void> {
    try {
      const open = (await fetchPhotos({ status: "open", userid: this.userid })).cases[0];
      const view = open ?? (await fetchPhotos({ status: "closed", userid: this.userid })).cases[0] ?? null;
      if (!view) {
        if (!this.view) this.frame.gone("There is no photo report for this player.");
        return;
      }
      this.take(view);
    } catch (err) {
      if (!this.view) this.frame.fail(err, () => void this.reader.ask());
    }
  }

  private take(view: PhotoCaseView): void {
    if (!this.view) {
      this.frame.ready();
      this.frame.body("said").replaceChildren(this.picture.element);
      this.frame.body("know").replaceChildren(this.facts.element);
      this.frame.body("fix").replaceChildren(this.result, this.formBox, this.state.element);
      this.frame.who.replaceChildren(this.card.element);
    }
    this.view = view;
    this.desk.opened(view.userid, this.name);
    this.draw();
  }

  private get name(): string {
    return this.view?.username ?? `#${this.userid}`;
  }

  private draw(): void {
    const view = this.view!;
    const open = view.closed === null;
    const photo = safePhoto(view.photo);
    this.frame.showHead({ critical: null, title: `Profile photo of ${this.name}`, from: `Reported by ${plural(view.reporters.length, "player")}${view.lastReportAt ? `, last ${when(view.lastReportAt)}` : ""}` });
    this.picture.show([photo, view.photoVersion, view.hidden], () => [
      photo ? h("figure", { class: "photo" }, h("img", { attrs: { src: photo, alt: `The profile photo of ${this.name}` } }), h("figcaption", {}, view.hidden ? "Players do not see it now." : "Players see it now.")) : quiet("There is no photo now: it was removed or replaced."),
    ]);
    this.facts.show(
      [
        { title: "Reported by", main: true, value: reporterWords(view) || "Nobody", source: "Photo reports" },
        ...(view.kept ? [{ title: "Kept before", main: true, value: "You looked at this photo before and kept it.", source: "Photo reports" }] : []),
        ...(view.blocked ? [{ title: "Uploads", main: true, value: "This player cannot upload photos.", source: "Photo reports" }] : []),
        ...this.player.facts(this.key),
      ],
      this.player.loading,
    );
    const forVersion = open ? view.photoVersion : null;
    if (forVersion !== this.formFor || (forVersion !== null && !this.formBox.childElementCount)) {
      this.formFor = forVersion;
      this.formBox.replaceChildren(...(forVersion === null ? [] : [new DecisionForm(this.desk, this.key, "What should happen?", photoChoices(this.name), (decision) => this.act(decision)).element]));
    }
    this.state.show([view.closed, view.blocked], () => [
      view.closed ? quiet(closedWords(view.closed)) : null,
      view.blocked ? h("div", { class: "row" }, btn("Allow uploads again", () => void this.act({ choice: "unblock", length: null, reason: "" }).catch((err: unknown) => this.desk.say(String(err instanceof Error ? err.message : err))), { key: "unblock" })) : null,
    ]);
    this.card.show([this.name, this.player.page.value], () => playerCard(this.desk, this.player.page.value, { userid: this.userid, username: this.name }));
    this.frame.set(new Set(open ? [] : ["fix"]), open ? { step: "fix", small: "Next step", words: "Your decision", go: "Go to your decision" } : { step: null, small: "All done", words: view.closed ? closedWords(view.closed) : "Closed" });
  }

  private async act({ choice }: Decision): Promise<void> {
    const action = choice as PhotoAction;
    const { case: view } = await actOnPhoto(this.userid, action);
    this.result.replaceChildren(doneBox(h("strong", {}, DONE[action])));
    this.desk.say(DONE[action]);
    this.take(view);
  }
}
