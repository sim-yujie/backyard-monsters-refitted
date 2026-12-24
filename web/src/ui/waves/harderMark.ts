import { HARDER_MARK, harderUntil } from "@/game/waves/brukkargLines";
import { el } from "@/ui/dom";
import { icon } from "@/ui/icons";
import "@/ui/styles/waves.css";

/**
 * The quiet mark beside the next wave's Start while the waves are harder (the
 * player trash talked Brukkarg): "Harder", or with the next wave's number
 * "Harder until wave 10".
 */
export const harderMark = (next?: number): HTMLElement => {
  const mark = el("span", "wave-harder");
  mark.title = "You trash talked Brukkarg: his monsters are stronger until he talks again";
  mark.append(icon("warning", 16, "wave-harder__sign"), el("span", "", next === undefined ? HARDER_MARK : harderUntil(next)));
  return mark;
};
