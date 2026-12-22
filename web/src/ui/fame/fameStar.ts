import { formatAmount } from "@/ui/format";
import { el } from "@/ui/dom";
import "./fame.css";

const SVG = "http://www.w3.org/2000/svg";

/** Fame's gold star, drawn like the winner titles' crown (`ui/card/playerCard.ts`); its size is the text's. */
export const fameStar = (className = ""): SVGSVGElement => {
  const picture = document.createElementNS(SVG, "svg");
  picture.setAttribute("class", `fame-star ${className}`.trim());
  picture.setAttribute("viewBox", "0 0 24 24");
  picture.setAttribute("aria-hidden", "true");
  for (const [name, d] of [
    ["fame-star__body", "M12 1.8l3.1 6.5 7.1 1-5.2 4.9 1.3 7.1L12 17.9l-6.3 3.4L7 14.2 1.8 9.3l7.1-1z"],
    ["fame-star__shine", "M12 5.4l1.9 4 1.3.6L12 11 8.3 10.2l1.8-.8z"],
  ] as const) {
    const shape = document.createElementNS(SVG, "path");
    shape.setAttribute("class", name);
    shape.setAttribute("d", d);
    picture.append(shape);
  }
  return picture;
};

/** The star and a number, "★ 27", spoken as "Fame 27". */
export const fameCount = (count: number, className: string): HTMLElement => {
  const tag = el("span", className);
  tag.title = "Fame";
  tag.setAttribute("role", "img");
  tag.setAttribute("aria-label", `Fame ${formatAmount(count)}`);
  tag.append(fameStar(), el("span", `${className}-value`, formatAmount(count)));
  return tag;
};
