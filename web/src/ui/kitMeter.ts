import { formatAmount } from "@/ui/format";
import "@/ui/styles/kit-meter.css";

/**
 * A progress bar with its numbers ON it, "3 / 5" (owner, 17-18 Dec 2026:
 * "progress bars instead of sentences with numbers", window roll-out batch
 * 3). The same dark well and stroked numbers as a building card's health bar
 * (`yard/healthBar.ts`), filled gold for progress; green once it is full.
 * Goals, Achievements and the like share it.
 */
export interface KitMeterOptions {
  /** What it measures, for a screen reader ("Goal progress"). */
  readonly label: string;
  /** The words on the bar instead of "3 / 5". */
  readonly words?: string;
  /** Extra class on the meter. */
  readonly className?: string;
}

export const kitMeter = (value: number, target: number, options: KitMeterOptions): HTMLElement => {
  const max = Math.max(0, target);
  const now = Math.max(0, Math.min(value, max));
  const fraction = max > 0 ? now / max : 1;
  const bar = document.createElement("div");
  bar.className = options.className ? `kit-meter ${options.className}` : "kit-meter";
  if (fraction >= 1) bar.classList.add("kit-meter--full");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", options.label);
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", String(max));
  bar.setAttribute("aria-valuenow", String(now));
  const words = options.words ?? `${formatAmount(now)} / ${formatAmount(max)}`;
  bar.setAttribute("aria-valuetext", words);
  const fill = document.createElement("span");
  fill.className = "kit-meter__fill";
  fill.style.width = `${fraction * 100}%`;
  const text = document.createElement("span");
  text.className = "kit-meter__words";
  text.textContent = words;
  bar.append(fill, text);
  return bar;
};
