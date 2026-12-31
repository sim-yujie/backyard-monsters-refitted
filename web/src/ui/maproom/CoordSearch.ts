import { WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { inWorld } from "@/game/maproom/zones";
import { el } from "@/ui/maproom1/icons";

/**
 * "Go to" at the top of the Find panel (owner, 31 Dec 2026): X and Y boxes
 * and Go. The numbers are the ones on the cards, in chat and on bookmarks.
 * It only says where to go: the map jumps there as a bookmark does, so land
 * the player cannot see stays hidden, and nothing here says what is on it.
 */

/** Two numbers in one text: "123, 456", "123 456", "123x456", "(123,456)"; null for anything else. */
export const parseCoordPair = (text: string): { x: string; y: string } | null => {
  // A minus right before a number is a sign, not a separator: no such place.
  if (/(^|[\s,(])-\d/.test(text)) return null;
  const pair = /^\D*(\d+)\D+(\d+)\D*$/.exec(text);
  return pair ? { x: pair[1]!, y: pair[2]! } : null;
};

/** Where the two boxes point, or a short message saying what is wrong. */
export const readCoords = (x: string, y: string): { cell: { x: number; y: number } } | { problem: string } => {
  const [col, row] = [x.trim(), y.trim()];
  if (col === "" || row === "") return { problem: "Type both X and Y." };
  const cell = { x: Number(col), y: Number(row) };
  if (!/^\d+$/.test(col) || !/^\d+$/.test(row) || !inWorld(cell.x, cell.y)) {
    return {
      problem:
        WORLD_WIDTH === WORLD_HEIGHT
          ? `X and Y go from 0 to ${WORLD_WIDTH - 1}.`
          : `X goes from 0 to ${WORLD_WIDTH - 1}, Y from 0 to ${WORLD_HEIGHT - 1}.`,
    };
  }
  return { cell };
};

export class CoordSearch {
  readonly element: HTMLFormElement;

  private readonly x = box("X");
  private readonly y = box("Y");
  private readonly problem = el("p", "map-goto__problem");

  constructor(onGo: (x: number, y: number) => void) {
    this.element = document.createElement("form");
    this.element.className = "map-goto";
    this.element.noValidate = true;
    this.element.setAttribute("aria-label", "Go to X and Y");

    const go = document.createElement("button");
    go.type = "submit";
    go.className = "btn";
    go.textContent = "Go";
    this.problem.setAttribute("role", "alert");
    this.problem.hidden = true;

    const row = el("div", "map-row");
    row.append(labelled("X", this.x), labelled("Y", this.y), go);
    this.element.append(row, this.problem);

    for (const input of [this.x, this.y]) {
      input.addEventListener("focus", () => input.select());
      input.addEventListener("paste", (event) => {
        if (this.fill(event.clipboardData?.getData("text") ?? "")) event.preventDefault();
      });
      input.addEventListener("input", (event) => {
        this.say(null);
        // A phone keyboard's own paste can arrive as input alone; typing never splits half way.
        if ((event as InputEvent).inputType !== "insertText") this.fill(input.value);
      });
    }

    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      // Both numbers typed into one box.
      if (this.y.value.trim() === "") this.fill(this.x.value);
      else if (this.x.value.trim() === "") this.fill(this.y.value);
      const read = readCoords(this.x.value, this.y.value);
      if ("problem" in read) {
        this.say(read.problem);
        return;
      }
      this.say(null);
      // Puts a phone's keyboard away, so the map shows.
      this.x.blur();
      this.y.blur();
      onGo(read.cell.x, read.cell.y);
    });
  }

  /** Fills both boxes from a pair; false when `text` is not one. */
  private fill(text: string): boolean {
    const pair = parseCoordPair(text);
    if (!pair) return false;
    this.x.value = pair.x;
    this.y.value = pair.y;
    this.say(null);
    return true;
  }

  private say(problem: string | null): void {
    this.problem.textContent = problem ?? "";
    this.problem.hidden = problem === null;
    // Which box to put right.
    for (const input of [this.x, this.y])
      input.setAttribute("aria-invalid", String(problem !== null && "problem" in readCoords(input.value, "0")));
  }
}

const box = (name: string): HTMLInputElement => {
  const input = document.createElement("input");
  // Not type="number": it throws away a pasted "123, 456". inputMode still brings up the number keyboard.
  input.type = "text";
  input.inputMode = "numeric";
  input.enterKeyHint = "go";
  input.autocomplete = "off";
  input.className = "map-coord-input";
  input.setAttribute("aria-label", name);
  return input;
};

const labelled = (name: string, input: HTMLInputElement): HTMLLabelElement => {
  const label = document.createElement("label");
  label.className = "map-goto__field";
  label.append(el("span", "map-goto__name", name), input);
  return label;
};
