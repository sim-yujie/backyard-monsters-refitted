import { countdownText } from "./IdleWarning";
import { BOT_CHECK_TAPS_MAX, type BotCheckChallenge, type BotCheckTap } from "@/api/botCheck";
import { ApiError } from "@/api/http";
import type { BotCheckView } from "@/game/presence/botCheckWatch";
import { CheckRecorder, type CheckReplay, PressCode, type PressCodeValue } from "@/game/presence/checkRecorder";

/** The card's plain words. */
export const BOT_CHECK_TEXT = {
  title: "Quick check",
  why: "Until you answer, building, training, collecting and attacks wait, and you count as away: other players can attack your yard.",
  retry: "Not quite. Here is a new picture.",
  failed: "Could not reach the server. Try again.",
  tooFast: "Too many tries in a minute. Wait a moment, then answer again.",
  undo: "Undo",
  done: "Done",
  /** Under the wait's countdown: real actions stay paused (owner, 12 Dec 2026). */
  paused: "Building, training, collecting and attacks wait until the check is solved.",
} as const;

/** The line under the title while three wrong answers wait out their time. */
export const botCheckWaitText = (msLeft: number): string =>
  `${msLeft > 0 ? `Too many wrong answers. The next check comes in ${countdownText(msLeft)}.` : "The next check is coming."} ${BOT_CHECK_TEXT.paused}`;

/** "2 marked", beside Done. */
export const markedText = (count: number): string => (count ? `${count} marked` : "");

/**
 * A tap this close (in CSS pixels) to a mark takes the mark off instead of
 * adding one: a second tap on the same monster is a change of mind, not a
 * second answer.
 */
export const UNMARK_RADIUS_PX = 16;

/**
 * The in-game check's card (#273, part 2 12 Dec 2026): the monster's
 * portrait and "Tap every one of these in the picture, even if turned or
 * walking, then press Done", over
 * a picture of the yard the server drew. Each tap on the picture puts a mark
 * there; a tap on a mark takes it off; Undo takes off the last; Done sends the
 * taps, in the picture's own pixels (scaled from the size it is shown at).
 * Works the same with a finger (phone, iPad) and a mouse (PC).
 *
 * While a picture is up, the card records how it is solved (beta 12,
 * `checkRecorder.ts`): the mouse path on a PC and every press, sent with the
 * answer for the dashboard's replay. Nothing about it shows.
 *
 * A card near the top of the screen, as the "Stay protected?" prompt is, and
 * in its place: it does not dim or block the game behind it, which keeps
 * working. It says plainly that the yard can be attacked until it is
 * answered. It lives on the game's host, so a screen change does not take it
 * down.
 *
 * Known gap: the picture has no text alternative, so the check cannot be
 * answered with a screen reader or keyboard. Describing it would answer it.
 */
export class BotCheckCard {
  private readonly element: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly reference: HTMLImageElement;
  private readonly stage: HTMLElement;
  private readonly picture: HTMLImageElement;
  private readonly marks: HTMLElement;
  private readonly undo: HTMLButtonElement;
  private readonly done: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly line: HTMLElement;
  private view: BotCheckView | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sending = false;
  /** The taps so far, in picture pixels, oldest first. */
  private taps: BotCheckTap[] = [];
  /** A line to show under the picture until the next tap ({@link nudge}). */
  private note = "";
  /** The recording of the picture up now; null while none is. */
  private recorder: CheckRecorder | null = null;
  /** How the last press was made: `mouse`, `touch`, `pen`. */
  private pointerType = "";
  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.recorder) return;
    const at = this.toPicture(event.clientX, event.clientY);
    if (at) this.recorder.move(at[0], at[1], event.pointerType);
  };
  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerType = event.pointerType;
    if (!this.recorder) return;
    const target = event.target as Node | null;
    // Presses on the picture and the buttons are noted by what they do; any other press here.
    if (target && (this.stage.contains(target) || this.undo.contains(target) || this.done.contains(target))) return;
    this.notePress(event, PressCode.other);
  };

  constructor(
    private readonly host: HTMLElement,
    private readonly onAnswer: (taps: readonly BotCheckTap[], replay?: CheckReplay) => Promise<void>,
    private readonly now: () => number = Date.now,
  ) {
    this.element = document.createElement("section");
    this.element.className = "presence-check kit";
    this.element.setAttribute("role", "alertdialog");
    this.element.setAttribute("aria-label", BOT_CHECK_TEXT.title);

    const title = document.createElement("strong");
    title.className = "presence-check__title";
    title.textContent = BOT_CHECK_TEXT.title;

    this.reference = document.createElement("img");
    this.reference.className = "presence-check__reference";
    this.reference.alt = "";
    this.reference.draggable = false;
    const target = document.createElement("figure");
    target.className = "presence-check__target";
    target.append(this.reference);
    this.prompt = document.createElement("p");
    this.prompt.className = "presence-check__prompt";
    const why = document.createElement("p");
    why.className = "presence-check__why";
    why.textContent = BOT_CHECK_TEXT.why;
    const words = document.createElement("div");
    words.className = "presence-check__words";
    words.append(this.prompt, why);
    const question = document.createElement("div");
    question.className = "presence-check__question";
    question.append(target, words);

    this.picture = document.createElement("img");
    this.picture.className = "presence-check__picture";
    this.picture.alt = "";
    this.picture.draggable = false;
    this.marks = document.createElement("div");
    this.marks.className = "presence-check__marks";
    this.marks.setAttribute("aria-hidden", "true");
    this.stage = document.createElement("div");
    this.stage.className = "presence-check__stage";
    this.stage.append(this.picture, this.marks);
    this.stage.addEventListener("click", (event) => this.tap(event));

    this.undo = document.createElement("button");
    this.undo.type = "button";
    this.undo.className = "btn presence-check__undo";
    this.undo.textContent = BOT_CHECK_TEXT.undo;
    this.undo.addEventListener("click", (event) => {
      if (this.sending) return;
      this.notePress(event, PressCode.undo);
      this.taps.pop();
      this.drawMarks();
    });
    this.count = document.createElement("span");
    this.count.className = "presence-check__count";
    this.count.setAttribute("aria-live", "polite");
    this.done = document.createElement("button");
    this.done.type = "button";
    this.done.className = "btn btn--primary presence-check__done";
    this.done.textContent = BOT_CHECK_TEXT.done;
    this.done.addEventListener("click", (event) => {
      if (!this.sending && this.view?.kind === "challenge" && this.taps.length) this.notePress(event, PressCode.done);
      void this.send();
    });
    const actions = document.createElement("div");
    actions.className = "presence-check__actions";
    actions.append(this.undo, this.count, this.done);

    this.line = document.createElement("p");
    this.line.className = "presence-check__line";
    this.line.setAttribute("aria-live", "polite");

    this.element.append(title, question, this.stage, actions, this.line);
  }

  get shown(): boolean {
    return this.element.isConnected;
  }

  /** The taps placed on the picture now, in picture pixels. */
  get placed(): readonly BotCheckTap[] {
    return this.taps;
  }

  show(view: BotCheckView): void {
    const same =
      this.view?.kind === "challenge" && view.kind === "challenge" && this.view.challenge.id === view.challenge.id;
    this.view = view;
    if (!same) this.render();
    if (!this.shown) this.host.append(this.element);
    if (view.kind === "wait") this.timer ??= setInterval(() => this.tick(), 250);
    else this.stopTimer();
  }

  hide(): void {
    this.stopTimer();
    this.stopRecording();
    this.view = null;
    this.note = "";
    this.taps = [];
    this.element.remove();
  }

  /**
   * Says why the card is (back) up: an action was refused while the check
   * waits. Shown under the picture until the next answer, also when the check
   * itself comes a moment later.
   */
  nudge(text: string): void {
    this.note = text;
    if (this.view?.kind === "challenge" && !this.sending) this.line.textContent = text;
    this.element.classList.remove("presence-check--nudge");
    // Restart the attention pulse: the class comes off and back on in the next frame.
    void this.element.offsetWidth;
    this.element.classList.add("presence-check--nudge");
  }

  private render(): void {
    const view = this.view;
    if (view === null) return;
    this.sending = false;
    this.taps = [];
    this.element.classList.toggle("presence-check--wait", view.kind === "wait");
    this.stopRecording();
    if (view.kind === "wait") {
      this.picture.removeAttribute("src");
      this.reference.removeAttribute("src");
      this.drawMarks();
      this.tick();
      return;
    }
    const { challenge } = view;
    this.prompt.textContent = challenge.prompt;
    this.reference.src = challenge.reference;
    this.picture.src = challenge.picture;
    this.stage.style.aspectRatio = `${challenge.width} / ${challenge.height}`;
    this.line.textContent = view.retry ? BOT_CHECK_TEXT.retry : this.note;
    this.drawMarks();
    this.startRecording();
  }

  /** A new recording for the picture shown now. */
  private startRecording(): void {
    this.recorder = new CheckRecorder();
    window.addEventListener("pointermove", this.onPointerMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", this.onPointerDown, { capture: true, passive: true });
  }

  private stopRecording(): void {
    this.recorder = null;
    window.removeEventListener("pointermove", this.onPointerMove, { capture: true });
    window.removeEventListener("pointerdown", this.onPointerDown, { capture: true });
  }

  /** A screen place in the picture's own pixels; null with no picture up. */
  private toPicture(clientX: number, clientY: number): [number, number] | null {
    const challenge = this.challenge();
    const rect = this.stage.getBoundingClientRect();
    if (!challenge || rect.width <= 0 || rect.height <= 0) return null;
    return [((clientX - rect.left) * challenge.width) / rect.width, ((clientY - rect.top) * challenge.height) / rect.height];
  }

  private notePress(event: MouseEvent, code: PressCodeValue): void {
    const at = this.recorder ? this.toPicture(event.clientX, event.clientY) : null;
    if (!at) return;
    const type = (event as PointerEvent).pointerType || this.pointerType || "mouse";
    this.recorder!.press(at[0], at[1], code, type, event.isTrusted);
  }

  /** The recording, with where the buttons are, to send with the answer. */
  private finishRecording(): CheckReplay | undefined {
    const recorder = this.recorder;
    const challenge = this.challenge();
    if (!recorder || !challenge) return undefined;
    const stage = this.stage.getBoundingClientRect();
    const toPicture = (rect: DOMRect): [number, number, number, number] => {
      const sx = challenge.width / (stage.width || 1);
      const sy = challenge.height / (stage.height || 1);
      return [(rect.left - stage.left) * sx, (rect.top - stage.top) * sy, rect.width * sx, rect.height * sy];
    };
    recorder.layout(this.done.getBoundingClientRect(), this.undo.getBoundingClientRect(), toPicture, stage.width);
    return recorder.finish();
  }

  private challenge(): BotCheckChallenge | null {
    return this.view?.kind === "challenge" ? this.view.challenge : null;
  }

  /** A tap or click on the picture: a mark there, or off the mark it is on. */
  private tap(event: MouseEvent): void {
    const challenge = this.challenge();
    if (!challenge || this.sending) return;
    const rect = this.stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cssX = event.clientX - rect.left;
    const cssY = event.clientY - rect.top;
    if (cssX < 0 || cssY < 0 || cssX > rect.width || cssY > rect.height) return;
    const scaleX = challenge.width / rect.width;
    const scaleY = challenge.height / rect.height;
    const near = this.taps.findIndex(
      ([x, y]) => Math.hypot(x / scaleX - cssX, y / scaleY - cssY) <= UNMARK_RADIUS_PX,
    );
    if (near >= 0) {
      this.taps.splice(near, 1);
      this.notePress(event, PressCode.unmark);
    } else if (this.taps.length < BOT_CHECK_TAPS_MAX) {
      this.taps.push([cssX * scaleX, cssY * scaleY]);
      this.notePress(event, PressCode.mark);
    }
    this.drawMarks();
  }

  /** The marks over the picture, in percent so they stay put however the card is sized. */
  private drawMarks(): void {
    const challenge = this.challenge();
    this.marks.replaceChildren(
      ...(challenge
        ? this.taps.map(([x, y], i) => {
            const mark = document.createElement("span");
            mark.className = "presence-check__mark";
            mark.style.left = `${(x / challenge.width) * 100}%`;
            mark.style.top = `${(y / challenge.height) * 100}%`;
            mark.textContent = String(i + 1);
            return mark;
          })
        : []),
    );
    this.count.textContent = markedText(this.taps.length);
    this.undo.disabled = this.sending || this.taps.length === 0;
    this.done.disabled = this.sending || this.taps.length === 0;
  }

  private async send(): Promise<void> {
    if (this.sending || this.view?.kind !== "challenge" || this.taps.length === 0) return;
    this.sending = true;
    this.note = "";
    this.drawMarks();
    try {
      // The watch shows what comes next: solved, a new picture, or the wait.
      await this.onAnswer([...this.taps], this.finishRecording());
      // Nothing new came (the answer was not sent): the same picture again, marks kept.
      if (this.sending) {
        this.sending = false;
        this.drawMarks();
      }
    } catch (error) {
      // The server's limit on answers (429): the same picture, answered a little later.
      this.line.textContent =
        error instanceof ApiError && error.status === 429 ? BOT_CHECK_TEXT.tooFast : BOT_CHECK_TEXT.failed;
      this.sending = false;
      this.drawMarks();
    }
  }

  private tick(): void {
    if (this.view?.kind === "wait") this.line.textContent = botCheckWaitText(this.view.until - this.now());
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
