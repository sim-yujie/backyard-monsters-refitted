import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import type { SafeModeCap } from "@/game/safeMode";

/**
 * Safe mode's one notice (`game/safeMode.ts`): the game did not load twice in
 * a row, so it started one Quality level lower. Shown once, on the page load
 * where it stepped down. Built as the "Slow internet?" suggestion is, in the
 * same classes; like it, only OK or the X closes it, not a tap outside.
 */

export const SAFE_MODE_TEXT = {
  title: "Quality changed",
  /** One short line; the new level is the tag under it (owner, 18 Dec 2026: "too wordy"). */
  body: "Loading failed twice.",
  tag: (level: string): string => `Quality: ${level}`,
  level: { medium: "Medium", low: "Low" },
  ok: "OK",
} as const;

export interface SafeModeDialogOptions {
  /** Where the popup mounts: the modal layer. */
  readonly container: HTMLElement;
  /** The level the game stepped down to. */
  readonly level: SafeModeCap;
}

export const openSafeModeNotice = (options: SafeModeDialogOptions): Popup => {
  const popup = new Popup({ title: SAFE_MODE_TEXT.title, className: "slow-internet-popup safe-mode-popup kit win-popup", closeOnBackdrop: false });
  const body = document.createElement("div");
  body.className = "slow-internet safe-mode";
  const words = document.createElement("p");
  words.textContent = SAFE_MODE_TEXT.body;
  const tag = document.createElement("span");
  tag.className = "quality-tag";
  tag.append(gameIcon("tools", { size: 24, decorative: true }), SAFE_MODE_TEXT.tag(SAFE_MODE_TEXT.level[options.level]));
  const foot = document.createElement("div");
  foot.className = "slow-internet__foot";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn btn--primary";
  ok.textContent = SAFE_MODE_TEXT.ok;
  ok.addEventListener("click", () => popup.close());
  foot.append(ok);
  body.append(words, tag, foot);
  popup.setContent(body).mount(options.container);
  return popup;
};
