import { ApiError, NetworkError } from "@/api/http";
import type { Layout, LayoutPayload, LayoutsResponse } from "@/api/types";
import { deleteLayout, listLayouts, saveLayout } from "@/api/yardplanner";
import type { PlannerSession } from "@/game/yard/planner/PlannerSession";
import { usableLayoutSlots } from "@/game/yard/planner/access";
import { LayoutsPanel } from "@/ui/yard/LayoutsPanel";

export interface LayoutSlotStorage {
  list(): Promise<LayoutsResponse>;
  save(slot: number, name: string, payload: LayoutPayload): Promise<Layout>;
  remove(slot: number): Promise<void>;
}

/**
 * The layout slots and the three calls that serve them.
 *
 * Opening the panel, listing, saving, deleting and Ctrl+S all live here, apart
 * from `YardPlanner` so that neither file has to hold both the checklist rules
 * and the slot plumbing. The panel is created on demand and destroyed with the
 * planner, so a closed panel costs nothing and a reopened one always shows what
 * the server has now rather than what it had when the planner opened.
 *
 * Loading a layout is *not* here: it changes the plan and needs the banner, so
 * it belongs with the rest of the planner's editing. This only hands the chosen
 * layout back through `onLoad` and `onPreview`.
 */

export interface LayoutsControllerOptions {
  session: PlannerSession;
  /** Where the panel docks. */
  dock: HTMLElement;
  /**
   * A read-only planner (design §8, Q5) has no slots at all: the panel never
   * opens and Ctrl+S is left to the browser, because saving a layout writes to
   * the signed-in player's own slots and this yard is not theirs to plan.
   */
  readOnly?: boolean;
  /**
   * The Inferno yard the planner is over, sent with every slot call so the
   * server reads and writes the Inferno yard's own slots, never the main
   * yard's (owner decision 2026-10-29). An outpost's would be refused
   * (`notInOutpost`), so an outpost's planner is read-only here. Undefined on
   * the main yard.
   */
  baseid?: string;
  storage?: LayoutSlotStorage;
  onLoad: (layout: Layout) => void;
  onPreview: (layout: Layout) => void;
  /** Compare the plan with a slot (#9). Absent, the rows have no Compare. */
  onCompare?: (layout: Layout) => void;
  notify: (message: string, level: "info" | "error") => void;
  /**
   * Why the slots past the first and Compare are locked in this yard, or
   * null (owner, beta 8; `access.ts`, `plannerToolBlock`).
   */
  locked?: string | null;
  /** A locked slot or Compare was pressed: says why. */
  onLocked?: () => void;
}

export class YardPlannerLayouts {
  private readonly options: LayoutsControllerOptions;
  private readonly storage: LayoutSlotStorage;
  private panel: LayoutsPanel | null = null;

  constructor(options: LayoutsControllerOptions) {
    this.options = options;
    this.storage = options.storage ?? {
      list: () => listLayouts(options.baseid),
      save: (slot, name, payload) => saveLayout(slot, name, payload, options.baseid),
      remove: (slot) => deleteLayout(slot, options.baseid),
    };
    if (!options.readOnly) window.addEventListener("keydown", this.onKeyDown, true);
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKeyDown, true);
    this.panel?.close();
    this.panel = null;
  }

  /** The panel while it is up, so a phone can bring it back to the front (#45). */
  get panelElement(): HTMLElement | null {
    return this.panel?.element ?? null;
  }

  /** Closes the panel if it is up. */
  close(): void {
    this.panel?.close();
    this.panel = null;
  }

  /** Opens the panel, or closes it if it is already up. */
  async toggle(): Promise<void> {
    if (this.options.readOnly) return;
    if (this.panel) {
      this.panel.close();
      this.panel = null;
      return;
    }

    const panel = new LayoutsPanel({
      onLoad: (layout) => this.options.onLoad(layout),
      onPreview: (layout) => this.options.onPreview(layout),
      ...(this.options.onCompare ? { onCompare: this.options.onCompare } : {}),
      onSave: (slot, name) => void this.save(slot, name),
      onDelete: (slot) => void this.remove(slot),
      onLocked: () => this.options.onLocked?.(),
      onClose: () => {
        this.panel = null;
      },
    }).mount(this.options.dock);
    this.panel = panel;
    panel.setCurrentSlot(this.options.session.state().slot);

    await this.refresh();
  }

  /** Re-reads the slots after any change to them. */
  async refresh(): Promise<void> {
    const panel = this.panel;
    if (!panel) return;
    try {
      const response = await this.storage.list();
      // The panel may have been closed while the request was in flight.
      if (this.panel !== panel) return;
      const locked = this.options.locked ?? null;
      // The server's count is the word on it; an older server sends none.
      const usable = Math.min(response.usable ?? response.slots, usableLayoutSlots(locked, response.slots));
      panel.show(
        response.layouts,
        response.slots,
        response.layouts.length === 0
          ? "No saved layouts yet. Arrange your yard, then press Save."
          : undefined,
        { usable, locked },
      );
      panel.setCurrentSlot(this.options.session.state().slot);
    } catch (caught) {
      panel.showError(describe(caught, "Could not list your layouts."));
    }
  }

  /** Tells the panel which slot the plan now belongs to. */
  setCurrentSlot(slot: number | null): void {
    this.panel?.setCurrentSlot(slot);
  }

  /**
   * Writes the plan to a slot from outside the panel.
   *
   * The Apply dialog offers "save to '<slot>' first" and has to *wait* for it
   * before the layout is applied (`docs/design/planner-upgrades.md` §5.5): the
   * upgrades Apply cannot start stay in the saved layout and nowhere else, and
   * Apply then closes the planner. So this resolves when the write has landed,
   * unlike the fire-and-forget paths the panel and Ctrl+S use.
   */
  async saveTo(slot: number, name: string): Promise<void> {
    await this.save(slot, name);
  }

  /**
   * Writes the plan to a slot, drawer and all.
   *
   * A half-finished plan saves as it stands (owner decision 2026-10-05,
   * reversing Q14 (c)): buildings still in the drawer go in the layout's
   * `stored` list and loading the slot puts them back there. Apply is not
   * affected — it stays blocked while the drawer holds a building (§8, Q4).
   */
  private async save(slot: number, name: string): Promise<void> {
    this.panel?.setBusy(true);
    try {
      const layout = await this.storage.save(
        slot,
        name,
        this.options.session.payload(),
      );
      this.options.session.markSaved(layout.slot, layout.name);
      // The slot list updates; only a save with buildings still in storage
      // says so (owner, 13 Nov 2026).
      const stored = this.options.session.state().unplacedCount;
      if (stored > 0) {
        this.options.notify(
          `Saved to slot ${layout.slot + 1}, with ${stored} ${stored === 1 ? "building" : "buildings"} still in storage.`,
          "info",
        );
      }
    } catch (caught) {
      this.options.notify(describe(caught, "Could not save the layout."), "error");
    } finally {
      this.panel?.setBusy(false);
      await this.refresh();
    }
  }

  private async remove(slot: number): Promise<void> {
    this.panel?.setBusy(true);
    try {
      await this.storage.remove(slot);
    } catch (caught) {
      this.options.notify(describe(caught, "Could not delete the layout."), "error");
    } finally {
      this.panel?.setBusy(false);
      await this.refresh();
    }
  }

  /**
   * Ctrl+S: save to the slot the plan came from.
   *
   * With no slot loaded there is nothing to overwrite and no name to use, so
   * this opens the panel rather than inventing either. Guessing a free slot
   * would leave the player with layouts they did not mean to make.
   */
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    event.stopPropagation();

    const state = this.options.session.state();
    if (state.slot !== null) {
      void this.save(state.slot, state.slotName || `Slot ${state.slot + 1}`);
      return;
    }
    // The slots open (or stay open): each row has its name field and its own
    // Save, so the open panel is the answer (owner, 13 Nov 2026: no "Pick a
    // slot" notice).
    if (!this.panel) void this.toggle();
  };
}

const describe = (caught: unknown, fallback: string): string => {
  if (caught instanceof NetworkError) return "Could not reach the server.";
  if (caught instanceof ApiError) return caught.message || fallback;
  if (caught instanceof Error && caught.message) return caught.message;
  return fallback;
};
