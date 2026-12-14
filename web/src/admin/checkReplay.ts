import "./checkReplay.css";

import { adminGet, type Envelope } from "./api";
import {
  cursorAt,
  durationOf,
  inputWord,
  onTarget,
  pressesOf,
  type Press,
  type ReplayFull,
  type ReplaySummary,
  type Sample,
  samplesOf,
  scoreTone,
  solveWords,
  timingsLine,
  viewBox,
} from "./checkReplayModel";
import { h, replace } from "./dom";
import { dateTime, plural } from "./format";
import { errorWords } from "./shiny";
import { deviceWord } from "./watchModel";

/**
 * The picture checks' cursor replays on the owner's dashboard (owner's
 * grilling, 14 Dec 2026, beta 12). A player's answers are listed on their
 * card in Find a player ({@link checkReplaysBlock}); the Suspicious play
 * report links its robot-like ones. {@link openCheckReplay} plays one back
 * like a video: the picture the player saw, the cursor moving as it was
 * recorded (never smoothed: a pointer that jumped is shown jumping), the
 * taps as numbered marks, the targets, and a timeline at real speed or 2x.
 *
 *   GET /api/:apiVersion/admin/botcheck/replays?userid=   a player's answers
 *   GET /api/:apiVersion/admin/botcheck/replays/:id       one, with its picture
 */

const ADMIN = "/api/:apiVersion/admin";

export interface ReplayList {
  replays: ReplaySummary[];
  keepDays: number;
  robotLike: number;
}

export interface ReplayAnswer {
  replay: ReplayFull;
  picture: string;
  reference: string;
  width: number;
  height: number;
  robotLike: number;
}

export const fetchPlayerReplays = (userid: number): Promise<Envelope<ReplayList>> =>
  adminGet(`${ADMIN}/botcheck/replays`, { userid: String(userid) });
export const fetchReplay = (id: number): Promise<Envelope<ReplayAnswer>> => adminGet(`${ADMIN}/botcheck/replays/${id}`);

const chip = (tone: string, text: string, title?: string): HTMLElement =>
  h("span", { class: `chip chip-${tone}`, ...(title && { attrs: { title } }) }, text);

const scoreChip = (score: number | null, robotLike: number, input: string): HTMLElement => {
  const tone = scoreTone(score, robotLike);
  if (score === null) return chip("quiet", input === "none" ? "No recording" : "Not scored");
  return chip(tone, score >= robotLike ? `Robot-like ${score}` : `Score ${score}`, "Robot-like cursor score, 0-100. Record only: nothing acts on it.");
};

/**
 * A player's picture checks on their card: each answer with its result,
 * time, input and score, and Replay. Reads when the card opens.
 */
export const checkReplaysBlock = (userid: number): HTMLElement => {
  const body = h("div", { class: "cr-list" }, h("p", { class: "hint" }, "Reading picture checks…"));
  const block = h(
    "section",
    { class: "cr-block", attrs: { "data-block": "check-replays" } },
    h("h4", { class: "mod-log-title" }, "Picture checks"),
    body,
  );
  void fetchPlayerReplays(userid)
    .then((list) => {
      if (!list.replays.length) {
        replace(body, h("p", { class: "note" }, `No picture check answered in the last ${list.keepDays} days.`));
        return;
      }
      replace(
        body,
        h("p", { class: "hint" }, `Every answer, kept ${list.keepDays} days. The player is not told.`),
        h(
          "ul",
          { class: "rows cr-rows" },
          ...list.replays.map((r) =>
            h(
              "li",
              { class: "cr-row", attrs: { "data-replay": String(r.id) } },
              h("span", { class: "cr-when" }, dateTime(r.answeredAt)),
              chip(r.passed ? "good" : "bad", r.passed ? "Passed" : "Wrong"),
              h("span", { class: "cr-meta" }, `${solveWords(r.solveMs)} · ${inputWord(r.input)} · ${plural(r.taps, "tap")}`),
              scoreChip(r.score, list.robotLike, r.input),
              r.hasReplay
                ? h("button", { class: "button quiet cr-open", attrs: { type: "button", "data-action": "replay" }, onClick: () => openCheckReplay(r.id) }, "Replay")
                : null,
            ),
          ),
        ),
      );
    })
    .catch((err) => replace(body, h("p", { class: "note" }, `Picture checks not read: ${errorWords(err)}`)));
  return block;
};

/** Replay buttons for the report's row: the worst first. */
export const replayButtons = (ids: readonly number[]): HTMLElement =>
  h(
    "div",
    { class: "cr-links" },
    ...ids.map((id, i) =>
      h(
        "button",
        { class: `button ${i === 0 ? "" : "quiet "}cr-open`.trim(), attrs: { type: "button", "data-action": "replay", "data-replay": String(id) }, onClick: () => openCheckReplay(id) },
        i === 0 ? "Replay worst" : `Replay ${i + 1}`,
      ),
    ),
  );

/** The replay player, over the page. One at a time; Escape or Close shuts it. */
export const openCheckReplay = (id: number): void => {
  document.querySelector("dialog.cr-dialog")?.remove();
  const body = h("div", { class: "cr-body" }, h("p", { class: "hint" }, "Reading the replay…"));
  const dialog = h(
    "dialog",
    { class: "cr-dialog", attrs: { "aria-label": "Picture check replay" } },
    h(
      "div",
      { class: "cr-head" },
      h("strong", { class: "cr-title" }, "Picture check replay"),
      h("button", { class: "button quiet", attrs: { type: "button", "data-action": "close-replay" }, onClick: () => dialog.close() }, "Close"),
    ),
    body,
  );
  let player: ReplayPlayer | null = null;
  dialog.addEventListener("close", () => {
    player?.stop();
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  void fetchReplay(id)
    .then((answer) => {
      player = new ReplayPlayer(answer);
      replace(body, player.element);
      player.start();
    })
    .catch((err) => replace(body, h("p", { class: "note" }, `The replay could not be read: ${errorWords(err)}`)));
};

/** Plays one answer back on a canvas, with a timeline. */
export class ReplayPlayer {
  readonly element: HTMLElement;
  private readonly canvas = h("canvas", { class: "cr-canvas" });
  private readonly scrub = h("input", { class: "cr-scrub", attrs: { type: "range", min: "0", step: "10", "aria-label": "Time" } });
  private readonly clock = h("span", { class: "cr-clock" });
  private readonly playButton = h("button", { class: "button cr-play", attrs: { type: "button", "data-action": "play" } });
  private readonly speedButton = h("button", { class: "button quiet cr-speed", attrs: { type: "button", "data-action": "speed" } });
  private readonly targetsBox = h("input", { attrs: { type: "checkbox", "data-action": "targets" } });
  private readonly picture = new Image();
  private readonly samples: Sample[];
  private readonly presses: Press[];
  private readonly duration: number;
  private readonly box: { x: number; y: number; w: number; h: number };
  private t = 0;
  private playing = false;
  /** Real speed or twice it. */
  private speed: 1 | 2 = 1;
  private frame = 0;
  private last = 0;

  constructor(private readonly answer: ReplayAnswer) {
    const { replay } = answer;
    const rec = replay.replay;
    this.samples = rec ? samplesOf(rec) : [];
    this.presses = rec ? pressesOf(rec) : [];
    this.duration = durationOf(this.samples, this.presses);
    this.box = viewBox(answer.width, answer.height, rec, this.samples, this.presses);
    this.scrub.max = String(this.duration);
    this.scrub.addEventListener("input", () => {
      this.pause();
      this.t = Number(this.scrub.value);
      this.draw();
    });
    this.playButton.addEventListener("click", () => (this.playing ? this.pause() : this.play()));
    this.speedButton.addEventListener("click", () => {
      this.speed = this.speed === 1 ? 2 : 1;
      this.speedButton.textContent = `${this.speed}x`;
    });
    this.speedButton.textContent = "1x";
    this.targetsBox.checked = true;
    this.targetsBox.addEventListener("change", () => this.draw());
    this.picture.onload = () => this.draw();
    this.picture.src = answer.picture;

    const serverSolve = replay.madeAtMs !== null ? Date.parse(replay.answeredAt) - replay.madeAtMs : null;
    const robot = replay.score !== null && replay.score >= answer.robotLike;
    this.element = h(
      "div",
      { class: "cr-player", attrs: { "data-replay": String(replay.id) } },
      h(
        "div",
        { class: "cr-facts" },
        h("img", { class: "cr-reference", attrs: { src: answer.reference, alt: "", width: "56", height: "56" } }),
        h(
          "div",
          { class: "cr-facts-text" },
          h("div", { class: "row-top" }, h("strong", {}, `${replay.username} (#${replay.userid})`), chip(replay.passed ? "good" : "bad", replay.passed ? "Passed" : "Wrong answer"), scoreChip(replay.score, answer.robotLike, replay.input)),
          h(
            "p",
            { class: "row-meta" },
            `${dateTime(replay.answeredAt)} · ${inputWord(replay.input)} on a ${deviceWord(replay.device)} · ${plural(replay.count, "target")}, ${plural(replay.taps, "tap")} · solved in ${solveWords(replay.solveMs)} on screen${serverSolve !== null ? `, ${solveWords(serverSolve)} from the check being made` : ""}`,
          ),
        ),
      ),
      replay.reasons
        ? h("p", { class: `cr-reasons${robot ? " is-robot" : ""}` }, `${robot ? "Robot-like cursor" : "Signs"}: ${replay.reasons}.`)
        : h("p", { class: "hint cr-reasons" }, replay.score === null ? "Not scored: no mouse recording with this answer." : "No robot-like signs."),
      h("div", { class: "cr-stage" }, this.canvas),
      h(
        "div",
        { class: "cr-controls" },
        this.playButton,
        this.speedButton,
        this.scrub,
        this.clock,
        h("label", { class: "cr-check" }, this.targetsBox, " Targets"),
      ),
      h("p", { class: "hint cr-timings" }, timingsLine(this.samples, this.presses)),
      h(
        "p",
        { class: "hint cr-legend" },
        "The cursor shows each recorded place as it was (no smoothing; one every 40 ms while the mouse moved). Numbers are taps: green on a target, red off. Dashed rings are the targets.",
      ),
    );
    this.size();
  }

  /** The canvas at the box's shape, crisp on a sharp screen. */
  private size(): void {
    const scale = Math.min(2, 760 / this.box.w);
    const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    this.canvas.width = Math.round(this.box.w * scale * ratio);
    this.canvas.height = Math.round(this.box.h * scale * ratio);
    this.canvas.style.aspectRatio = `${this.box.w} / ${this.box.h}`;
    // Short enough that the timeline under it stays on screen.
    this.canvas.style.maxWidth = `max(320px, calc((100vh - 330px) * ${(this.box.w / this.box.h).toFixed(3)}))`;
    this.canvas.style.maxWidth = `max(320px, calc((100dvh - 330px) * ${(this.box.w / this.box.h).toFixed(3)}))`;
  }

  start(): void {
    this.draw();
    this.play();
  }

  play(): void {
    if (this.t >= this.duration) this.t = 0;
    this.playing = true;
    this.playButton.textContent = "Pause";
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.playing) return;
      this.t = Math.min(this.duration, this.t + (now - this.last) * this.speed);
      this.last = now;
      this.draw();
      if (this.t >= this.duration) this.pause();
      else this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  pause(): void {
    this.playing = false;
    this.playButton.textContent = this.t >= this.duration ? "Play again" : "Play";
    cancelAnimationFrame(this.frame);
  }

  stop(): void {
    this.pause();
  }

  /** Jumps to a moment (tests, and the scrubber). */
  seek(t: number): void {
    this.t = Math.max(0, Math.min(this.duration, t));
    this.draw();
  }

  private draw(): void {
    this.scrub.value = String(Math.round(this.t));
    this.clock.textContent = `${(this.t / 1000).toFixed(1)} s / ${(this.duration / 1000).toFixed(1)} s`;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const { box, answer } = this;
    const k = this.canvas.width / box.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#1d2433";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
    if (this.picture.complete && this.picture.naturalWidth) ctx.drawImage(this.picture, 0, 0, answer.width, answer.height);
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1 / k;
    ctx.strokeRect(0, 0, answer.width, answer.height);
    const rec = answer.replay.replay;
    // The buttons as they sat under the picture.
    for (const [rect, label] of [
      [rec?.undo, "Undo"],
      [rec?.done, "Done"],
    ] as const) {
      if (!rect) continue;
      ctx.fillStyle = label === "Done" ? "rgba(70,130,230,0.55)" : "rgba(255,255,255,0.18)";
      ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
      ctx.fillStyle = "#fff";
      ctx.font = `600 ${Math.max(10, rect[3] * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2);
    }
    if (this.targetsBox.checked) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(255,230,90,0.95)";
      for (const spot of answer.replay.spots) {
        ctx.beginPath();
        ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // The path so far: faint all the way, bright for the last second and a half.
    const shown = this.samples.filter((s) => s.t <= this.t);
    if (shown.length > 1) {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      for (let i = 1; i < shown.length; i++) {
        const age = this.t - shown[i]!.t;
        ctx.strokeStyle = age < 1500 ? `rgba(255,80,200,${0.95 - (age / 1500) * 0.6})` : "rgba(255,80,200,0.3)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(shown[i - 1]!.x, shown[i - 1]!.y);
        ctx.lineTo(shown[i]!.x, shown[i]!.y);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,80,200,0.9)";
      for (const s of shown) ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
    }
    // The taps and presses so far.
    let n = 0;
    for (const p of this.presses) {
      if (p.t > this.t) break;
      const tap = p.code === 1;
      if (tap) n++;
      const fresh = this.t - p.t < 350;
      ctx.beginPath();
      ctx.arc(p.x, p.y, fresh ? 16 : 11, 0, Math.PI * 2);
      ctx.fillStyle = tap ? (onTarget(answer.replay.spots, p.x, p.y) ? "rgba(40,170,90,0.9)" : "rgba(220,50,50,0.9)") : "rgba(255,255,255,0.85)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.fillStyle = tap ? "#fff" : "#1d2433";
      ctx.font = "700 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tap ? String(n) : p.code === 4 ? "✓" : p.code === 3 ? "↶" : "•", p.x, p.y + 0.5);
    }
    // The cursor.
    const at = cursorAt(this.samples, this.presses, this.t);
    if (at) {
      const x = Math.max(box.x + 2, Math.min(box.x + box.w - 2, at.x));
      const y = Math.max(box.y + 2, Math.min(box.y + box.h - 2, at.y));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.4, 1.4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(4.2, 12.3);
      ctx.lineTo(7, 18.5);
      ctx.lineTo(9.6, 17.4);
      ctx.lineTo(6.9, 11.4);
      ctx.lineTo(12, 11.4);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "#000";
      ctx.stroke();
      ctx.restore();
    }
  }
}
