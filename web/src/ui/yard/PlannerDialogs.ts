import type { TrapPlacement } from "@/api/types";
import { costOf, sumCosts } from "@/game/yard/buildingCosts";
import type { Checklist } from "@/game/yard/planner/checklist";
import { MissReason, type LoadMiss } from "@/game/yard/planner/layout";
import { PlaceBlock, type PlaceCheck } from "@/game/yard/planner/plan";
import { heldResources, isShort, shortfallOf, typeName } from "@/game/yard/planner/summary";
import type { Yard } from "@/game/yard/yardModel";
import { Panel } from "@/ui/Panel";
import { costRows } from "./costRows";
import { whyWrap } from "./whyBubble";

/**
 * The planner's small overlays: the pre-Apply checklist, the Apply dialog, the
 * list of what a loaded layout could not place, the trap re-arm confirmation
 * and the banner.
 *
 * The shortcut sheet used to live here too. It is now the second tab of
 * `PlannerHelp`, so the `?` button leads to the pictures a new player needs
 * and to the keys a returning one wants, rather than only to the keys.
 *
 * All of them are transient and none of them owns state, so they are plain
 * builders returning an element the scene docks and drops. The checklist is the
 * one that matters (design §3, F17): every failing row lists the buildings it
 * failed on, and clicking one selects it on the canvas.
 */

export interface ChecklistPanelOptions {
  checklist: Checklist;
  /** Selects the building and frames it. */
  onShow: (id: number) => void;
  /**
   * Opens the inventory drawer, for the row about stored buildings.
   *
   * That row is the one whose items cannot be framed: a stored building is
   * nowhere on the plot, so "show me" has nothing to put the camera on. The
   * remedy is the drawer, so the row carries a button to it instead.
   */
  onOpenInventory?: () => void;
  onClose: () => void;
}

/**
 * The pre-Apply checklist.
 *
 * Blocking rows disable Apply. Warning rows do not: a decoration left in the
 * drawer goes into storage (#128), which is a thing to know before the click
 * and never a reason to refuse the moves. They are drawn with their own mark
 * and their own colour, because a red cross against something that is fine
 * reads as a broken plan.
 */
export const checklistPanel = (options: ChecklistPanelOptions): Panel => {
  const panel = new Panel({
    title: "Before applying",
    className: "map-panel kit win-planner planner-checklist",
    onClose: options.onClose,
  });

  const list = document.createElement("ul");
  list.className = "planner-checklist__rows";

  for (const row of options.checklist.rows) {
    const state = row.ok ? "ok" : row.warning ? "warn" : "bad";
    const item = document.createElement("li");
    item.className = `planner-checklist__row planner-checklist__row--${state}`;

    const heading = document.createElement("p");
    heading.className = "planner-checklist__heading";
    // The mark is a shape as well as a colour, per §4.3, and the third shape
    // is what keeps a warning from reading as a refusal.
    heading.textContent = `${state === "ok" ? "✓" : state === "warn" ? "!" : "✕"} ${row.label}`;
    item.append(heading);

    // A stored building has no place on the canvas to be shown, so its row
    // lists plain text and offers the drawer once, rather than a column of
    // buttons that would each put the camera nowhere.
    const stored = row.key === "placed";

    if (row.items.length > 0) {
      const faults = document.createElement("ul");
      faults.className = "planner-checklist__faults";
      // A stored building cannot be shown, so the same ones are one line with
      // a count, "Block × 12", not twelve lines (owner, 18 Dec 2026).
      if (stored) {
        for (const [label, count] of storedCounts(row.items)) {
          const entry = document.createElement("li");
          entry.className = "planner-checklist__fault";
          entry.textContent = count > 1 ? `${label} × ${count}` : label;
          faults.append(entry);
        }
      }
      for (const fault of stored ? [] : row.items) {
        const entry = document.createElement("li");
        const link = document.createElement("button");
        link.type = "button";
        link.className = "btn btn--ghost planner-checklist__show";
        link.textContent = fault.label;
        link.title = "Select this building";
        link.addEventListener("click", () => options.onShow(fault.id));
        entry.append(link);
        faults.append(entry);
      }
      item.append(faults);
    }

    if (stored && !row.ok && options.onOpenInventory) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "btn btn--ghost planner-checklist__show planner-checklist__show--drawer";
      open.textContent = "Open the drawer";
      open.title = "Show what is stored, so it can be put back";
      open.addEventListener("click", options.onOpenInventory);
      item.append(open);
    }

    list.append(item);
  }

  // The marks say it all; one hint only when the player must act (owner,
  // 18 Dec 2026).
  const verdict = document.createElement("p");
  verdict.className = "planner-checklist__verdict";
  verdict.textContent = options.checklist.ok ? "" : "Fix the ✕ rows to Apply.";
  verdict.hidden = options.checklist.ok;

  panel.setContent(list, verdict);
  return panel;
};

/** The stored row's buildings by name, in first-seen order, with how many. */
const storedCounts = (items: readonly { readonly label: string }[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = item.label.replace(/ (is in the drawer|is removed)$/, "");
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
};

/* ── Confirming something big ─────────────────────────────────────────── */

export interface ConfirmPanelOptions {
  title: string;
  /** What is about to happen, in one sentence the player can act on. */
  message: string;
  /** A second line, for the reassurance that nothing is permanent yet; an element is put in as it is. */
  note?: string | HTMLElement;
  confirmLabel: string;
  /** The way out's words; "Cancel" when not given. */
  cancelLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * A two-button question, for an edit too big to take back by hand.
 *
 * Clearing a 575-building yard is one keystroke to undo and still worth
 * asking about: a player who did not mean it has just watched their yard
 * vanish, and "Ctrl+Z" is not what they will think of first. Everything
 * smaller is left unasked — the point of an undo stack is that ordinary edits
 * need no confirmation.
 *
 * `window.confirm` would have done the job and is what leaving the planner
 * still uses, but it cannot say the second sentence in its own voice and it
 * steals focus from the page, so the one dialog a player meets mid-layout is
 * a panel like the rest.
 */
export const confirmPanel = (options: ConfirmPanelOptions): Panel => {
  const panel = new Panel({
    title: options.title,
    className: "map-panel kit win-planner planner-confirm",
    onClose: options.onClose,
  });

  const message = document.createElement("p");
  message.textContent = options.message;

  const children: HTMLElement[] = [message];
  if (options.note) {
    const note = document.createElement("p");
    note.className = "u-muted";
    note.append(options.note);
    children.push(note);
  }

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "btn btn--primary";
  confirm.textContent = options.confirmLabel;
  confirm.addEventListener("click", options.onConfirm);

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn btn--ghost";
  cancel.textContent = options.cancelLabel ?? "Cancel";
  cancel.addEventListener("click", () => panel.close());

  const actions = document.createElement("div");
  actions.className = "planner-apply__actions";
  actions.append(cancel, confirm);
  children.push(actions);

  panel.setContent(...children);
  return panel;
};

/* ── The unsaved plan (owner, 20 Dec 2026) ─────────────────────────────── */

export interface DraftPanelOptions {
  /** When the plan was kept, as the player reads time: "14:32", "19 Dec at 14:32". */
  when: string;
  onRestore: () => void;
  onDiscard: () => void;
}

/**
 * "You have an unsaved plan from 14:32. Restore it?" when the planner opens
 * on a yard with a draft waiting (`draft.ts`).
 *
 * Two answers and no close button: closing would leave the question open,
 * and the draft is the player's only copy of that work, so it goes only on
 * Discard.
 */
export const draftPanel = (options: DraftPanelOptions): Panel => {
  const panel = new Panel({
    title: "Unsaved plan",
    closable: false,
    className: "map-panel kit win-planner planner-confirm planner-draft",
  });

  const message = document.createElement("p");
  message.className = "planner-draft__message";
  message.textContent = `You have an unsaved plan from ${options.when}. Restore it?`;

  const note = document.createElement("p");
  note.className = "u-muted planner-draft__note";
  note.textContent = "It was kept on this device. Nothing changes in your yard until you press Apply.";

  const discard = document.createElement("button");
  discard.type = "button";
  discard.className = "btn btn--ghost planner-draft__discard";
  discard.textContent = "Discard";
  discard.addEventListener("click", options.onDiscard);

  const restore = document.createElement("button");
  restore.type = "button";
  restore.className = "btn btn--primary planner-draft__restore";
  restore.textContent = "Restore";
  restore.addEventListener("click", options.onRestore);

  const actions = document.createElement("div");
  actions.className = "planner-apply__actions";
  actions.append(discard, restore);

  panel.setContent(message, note, actions);
  return panel;
};

/* ── Apply ────────────────────────────────────────────────────────────── */

export interface ApplyPanelOptions {
  /** How many buildings the layout would move. */
  moved: number;
  /** The slot the plan was loaded from, or null when none is. */
  slotName: string | null;
  /** True when the plan has edits the slot does not carry. */
  dirty: boolean;
  /** Buildings the Apply takes out of the yard (the tribe yard editor's drawer, LOCAL only). */
  removed?: number;
  onConfirm: (choice: { saveFirst: boolean }) => void;
  onClose: () => void;
}

/**
 * The Apply dialog (design §4.5).
 *
 * Apply only moves buildings. It used to start planned upgrades as well;
 * per-building planning was removed on 2026-11-03 (owner: there should be no
 * way to queue upgrades at once), so this is the one-line moves summary and
 * nothing else.
 *
 * A plan that came from a slot and has edits the slot does not carry offers to
 * write itself back first, ticked, because Apply closes the planner (§8, Q4).
 */
export const applyPanel = (options: ApplyPanelOptions): Panel => {
  const panel = new Panel({
    title: "Apply this plan",
    className: "map-panel kit win-planner planner-apply",
    onClose: options.onClose,
  });

  const heading = document.createElement("p");
  heading.className = "planner-apply__heading";
  heading.textContent =
    options.moved === 0
      ? "Nothing will move."
      : `${options.moved} ${options.moved === 1 ? "building" : "buildings"} will move.`;
  const removed = options.removed ?? 0;
  if (removed > 0) heading.textContent += ` ${removed} ${removed === 1 ? "building" : "buildings"} in the drawer will be removed.`;

  const saveBox = checkbox(
    options.slotName ? `Save to “${options.slotName}” first` : "Save this layout first",
    "Write this plan back to its layout slot before applying it.",
  );
  const canSave = options.slotName !== null && options.dirty;
  saveBox.input.checked = canSave;
  saveBox.label.hidden = !canSave;

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "btn btn--primary";
  confirm.textContent = "Apply";
  confirm.addEventListener("click", () => {
    options.onConfirm({ saveFirst: canSave && saveBox.input.checked });
  });

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn btn--ghost";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => panel.close());

  const actions = document.createElement("div");
  actions.className = "planner-apply__actions";
  actions.append(confirm, cancel);

  panel.setContent(heading, saveBox.label, actions);
  return panel;
};

/** A labelled checkbox, returned as the label that wraps it and the input. */
const checkbox = (
  text: string,
  title: string,
): { label: HTMLLabelElement; input: HTMLInputElement } => {
  const label = document.createElement("label");
  label.className = "planner-apply__check";
  label.title = title;

  const input = document.createElement("input");
  input.type = "checkbox";

  const span = document.createElement("span");
  span.textContent = text;

  label.append(input, span);
  return { label, input };
};

/* ── What a load could not place (issue #17) ──────────────────────────── */

/** Why one building did not end up where the layout wanted it, in the player's terms. */
export const describeMiss = (reason: MissReason): string =>
  reason === MissReason.BOUNDS
    ? "outside your yard at its current size"
    : reason === MissReason.NEW
      ? "not in this layout"
      : "its spot is taken";

/** What a load left behind, in the counts the banner spells out. */
export interface LoadProblems {
  /** The layout's name, as it is shown in quotes. */
  readonly name: string;
  /** The expansion the layout was designed for. */
  readonly layoutExpansion: number;
  /** The expansion this account has now. */
  readonly yardExpansion: number;
  /** Buildings the layout does not name (built since) that it put in Stored. */
  readonly cleared: number;
  /** Saved nodes that did not fit and stayed where they stood. */
  readonly didNotFit: number;
  /** Saved nodes that did not fit and went into Stored. */
  readonly didNotFitStored: number;
  /** Saved nodes this yard has no building for. */
  readonly missing: number;
  /** What was loaded, as the sentence names it: a slot's "layout" (the default), or a restored "plan". */
  readonly noun?: "layout" | "plan";
}

/**
 * The banner sentence for a load that could not do everything the layout
 * asked (issue #17, design §8, Q8; "Clear first", owner 6 Dec 2026).
 *
 * Both expansions, not just the layout's: "made for expansion 4, you are at 2"
 * names a cause the player can act on. The clause is left out when the plot is
 * not the reason.
 *
 * Returns null when there is nothing to report, which is what the caller uses
 * to decide whether to raise a banner at all.
 */
export const describeLoadProblems = (problems: LoadProblems): string | null => {
  const parts: string[] = [];
  const { cleared, didNotFit, didNotFitStored, missing } = problems;

  if (cleared > 0) {
    parts.push(`${count(cleared, "building")} built since this ${problems.noun ?? "layout"} ${cleared === 1 ? "is" : "are"} in Stored.`);
  }
  if (didNotFitStored > 0) {
    parts.push(`${count(didNotFitStored, "saved building")} did not fit and ${didNotFitStored === 1 ? "is" : "are"} in Stored.`);
  }
  if (didNotFit > 0) {
    parts.push(`${count(didNotFit, "saved building")} did not fit and stayed where ${didNotFit === 1 ? "it" : "they"} stood.`);
  }
  if (missing > 0) {
    parts.push(`${count(missing, "saved building")} ${missing === 1 ? "is" : "are"} no longer in this yard.`);
  }
  if (parts.length === 0) return null;

  const head =
    problems.layoutExpansion > problems.yardExpansion && didNotFit + didNotFitStored > 0
      ? `“${problems.name}” was made for expansion ${problems.layoutExpansion} and you are at ${problems.yardExpansion}.`
      : `“${problems.name}”:`;
  const tail = cleared + didNotFitStored > 0 ? " Place them before Apply." : "";
  return `${head} ${parts.join(" ")}${tail}`;
};

const plural = (count: number, word: string): string => (count === 1 ? word : `${word}s`);
const count = (n: number, word: string): string => `${n} ${plural(n, word)}`;

export interface DidNotFitPanelOptions {
  misses: readonly LoadMiss[];
  /** The expansion the layout was designed for. */
  layoutExpansion: number;
  /** The expansion this account has now. */
  yardExpansion: number;
  /** Selects the building and frames it. */
  onShow: (id: number) => void;
  onClose: () => void;
}

/**
 * The saved buildings a loaded layout could not put on their spots, one at a
 * time (issue #17).
 *
 * The banner can only carry a count, and a count is not something a player can
 * act on: "seven did not fit" leaves them hunting. Each row here names the
 * building, says why — the plot is smaller than the layout expected, or its
 * spot is taken by something that cannot move — and where it is now: still
 * where it stood, with a "show me" that selects and frames it, or in Stored.
 */
export const didNotFitPanel = (options: DidNotFitPanelOptions): Panel => {
  const panel = new Panel({
    title: "Did not fit",
    className: "map-panel kit win-planner planner-misfits",
    onClose: options.onClose,
  });

  const total = options.misses.length;
  const heading = document.createElement("p");
  heading.className = "planner-misfits__heading";
  heading.textContent =
    options.layoutExpansion > options.yardExpansion
      ? `This layout was made for expansion ${options.layoutExpansion} and you are at ${options.yardExpansion}, so ${count(total, "saved building")} did not fit.`
      : `${count(total, "saved building")} did not fit.`;

  const list = document.createElement("ul");
  list.className = "planner-misfits__rows";

  for (const miss of options.misses) {
    const item = document.createElement("li");
    item.className = "planner-misfits__row";

    const text = document.createElement("span");
    text.textContent = `${typeName(miss.type)} — ${describeMiss(miss.reason)}${miss.stored ? ", in Stored" : ""}`;
    item.append(text);

    // A stored building stands nowhere, so there is nothing to frame.
    if (!miss.stored) {
      const show = document.createElement("button");
      show.type = "button";
      show.className = "btn btn--ghost planner-misfits__show";
      show.textContent = "Show me";
      show.title = "Select this building and put the camera on it";
      show.addEventListener("click", () => options.onShow(miss.id));
      item.append(show);
    }
    list.append(item);
  }

  // One hint, only when there is something to do before Apply.
  const note = document.createElement("p");
  note.className = "planner-misfits__note";
  note.textContent = options.misses.some((miss) => miss.stored) ? "Place the ones in Stored before Apply." : "";
  note.hidden = note.textContent === "";

  panel.setContent(heading, list, note);
  return panel;
};

/* ── Trap re-arm ──────────────────────────────────────────────────────── */

export interface RearmPanelOptions {
  /** Every fired trap the planner knows a position for, de-duplicated. */
  traps: readonly TrapPlacement[];
  yard: Yard;
  /** The plan's own placement check: `Plan.canPlace`. */
  canPlace: (type: number, x: number, y: number) => PlaceCheck;
  /** Puts the camera on a spot so the player can clear it. */
  onShow: (trap: TrapPlacement) => void;
  onConfirm: (traps: TrapPlacement[]) => void;
  onClose: () => void;
}

/**
 * The re-arm confirmation (plan §3.4).
 *
 * Re-arming is a build, not a repair: a trap that fires is deleted from the
 * save, so the server allocates a fresh id and charges the full build cost.
 * The panel says so in money before anything is sent.
 *
 * The local placement check is the reason this is a panel rather than a plain
 * confirm. The route is all-or-nothing (§6, Q4), so one trap now standing under
 * a wall the player moved would refuse the whole batch with nothing to look at.
 * Checking the plan's own grid first turns that into a list with a "show me"
 * against each spot, which is something the player can act on.
 */
export const rearmPanel = (options: RearmPanelOptions): Panel => {
  const panel = new Panel({
    title: "Re-arm traps",
    className: "map-panel kit win-planner planner-rearm",
    onClose: options.onClose,
  });

  const blocked = options.traps
    .map((trap) => ({ trap, check: options.canPlace(trap.t, trap.x, trap.y) }))
    .filter((entry) => entry.check.reason !== null);

  const steps = options.traps
    .map((trap) => costOf(trap.t, 0, options.yard.kind))
    .filter((step): step is NonNullable<typeof step> => step !== null);
  const cost = sumCosts(steps);
  const held = heldResources(options.yard.resources);
  const shortfall = shortfallOf(cost, held);

  const counts = new Map<number, number>();
  for (const trap of options.traps) counts.set(trap.t, (counts.get(trap.t) ?? 0) + 1);

  const heading = document.createElement("p");
  heading.className = "planner-rearm__heading";
  heading.textContent =
    options.traps.length === 0
      ? "No fired traps are waiting."
      : [...counts.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([type, count]) => `${typeName(type, options.yard.kind)} × ${count}`)
          .join(", ");

  const costList = document.createElement("dl");
  costList.className = "cell-facts planner-rearm__costs";
  costList.replaceChildren(...costRows(cost, held, shortfall));

  // The cost is on the plate; the why is the heading's tooltip, not a
  // paragraph (owner, 18 Dec 2026: too wordy).
  heading.title = "Each one is built fresh at its old spot, at the full build cost.";

  const problems = document.createElement("ul");
  problems.className = "planner-rearm__blocked";
  problems.hidden = blocked.length === 0;

  for (const { trap, check } of blocked) {
    const item = document.createElement("li");

    const text = document.createElement("span");
    text.textContent = `${typeName(trap.t, options.yard.kind)} at ${trap.x}, ${trap.y} — ${
      check.reason === PlaceBlock.BOUNDS
        ? "outside your yard at its current size"
        : "something is standing there"
    }`;

    const show = document.createElement("button");
    show.type = "button";
    show.className = "btn btn--ghost planner-rearm__show";
    show.textContent = "Show me";
    show.title = "Put the camera on this spot";
    show.addEventListener("click", () => options.onShow(trap));

    item.append(text, show);
    problems.append(item);
  }

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "btn btn--primary";
  confirm.textContent = "Confirm";
  confirm.disabled = options.traps.length === 0 || blocked.length > 0 || isShort(shortfall);
  confirm.title = confirm.disabled
    ? options.traps.length === 0
      ? "Nothing to put back."
      : blocked.length > 0
        ? "Clear the blocked spots first."
        : "You cannot afford this yet."
    : `Build ${options.traps.length} ${options.traps.length === 1 ? "trap" : "traps"}.`;
  if (!confirm.disabled) {
    confirm.addEventListener("click", () => options.onConfirm([...options.traps]));
  }

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn btn--ghost";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => panel.close());

  const actions = document.createElement("div");
  actions.className = "planner-rearm__actions";
  // A greyed Confirm says why on a tap (whyBubble.ts).
  actions.append(whyWrap(confirm), cancel);

  panel.setContent(heading, costList, problems, actions);
  return panel;
};

/** One button on the banner, beside the dismiss cross. */
export interface BannerAction {
  label: string;
  run: () => void;
}

export interface BannerOptions {
  message: string;
  level?: "info" | "warning" | "error";
  /**
   * Buttons, in the order they are drawn.
   *
   * More than one because a preview that also left something behind has two
   * things to offer at once — "show me what did not fit" and "close the
   * preview" — and dropping either of them strands the player (issue #17).
   */
  actions?: readonly BannerAction[];
  onDismiss: () => void;
}

/**
 * The strip that reports what a load could not place (design §8, Q8).
 *
 * It names the count and the expansion level the layout was designed for, and
 * it never offers to place anything automatically — Q4 forbids it, because a
 * building left where it is can be sitting on the cells the layout wants.
 */
export const banner = (options: BannerOptions): HTMLElement => {
  const element = document.createElement("div");
  element.className = `planner-banner planner-banner--${options.level ?? "warning"}`;
  element.setAttribute("role", "status");

  const text = document.createElement("span");
  text.textContent = options.message;
  element.append(text);

  for (const entry of options.actions ?? []) {
    const action = document.createElement("button");
    action.type = "button";
    action.className = "btn btn--ghost";
    action.textContent = entry.label;
    action.addEventListener("click", entry.run);
    element.append(action);
  }

  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "btn btn--ghost btn--icon";
  dismiss.setAttribute("aria-label", "Dismiss");
  dismiss.textContent = "×";
  dismiss.addEventListener("click", options.onDismiss);
  element.append(dismiss);

  return element;
};
