import type { PlanSummary } from "@/api/autoAttack";
import { formatAmount } from "@/ui/format";
import { kitMeter } from "@/ui/kitMeter";
import "@/ui/styles/champion-health-bar.css";

/**
 * A champion's health on its Repeat plan tile (owner, 24 Dec 2026: "display
 * the HP of champions in the panel before attacking"): a small bar with the
 * percent on it, green over half, gold over a fifth, then red. The exact
 * figures are in the tile's tooltip and read out.
 */
type Champion = PlanSummary["champions"][number];

/** Whole percent: a hurt champion never reads 100%, a living one never 0%. */
export const championHealthPercent = ({ hp, max }: Pick<Champion, "hp" | "max">): number | null => {
  if (hp === undefined || !max || max <= 0) return null;
  if (hp <= 0) return 0;
  if (hp >= max) return 100;
  return Math.min(99, Math.max(1, Math.round((hp / max) * 100)));
};

/** "21,000 / 60,000 health". */
export const championHealthWords = ({ hp, max }: Pick<Champion, "hp" | "max">): string =>
  `${formatAmount(hp ?? 0)} / ${formatAmount(max ?? 0)} health`;

/** The bar, or null when the server sent no health. */
export const championHealthBar = (champion: Pick<Champion, "hp" | "max">): HTMLElement | null => {
  const percent = championHealthPercent(champion);
  if (percent === null) return null;
  const band = percent > 50 ? "high" : percent > 20 ? "mid" : "low";
  const bar = kitMeter(percent, 100, {
    label: "Health",
    words: `${percent}%`,
    className: `champion-health champion-health--${band}`,
  });
  bar.setAttribute("aria-valuetext", championHealthWords(champion));
  return bar;
};
