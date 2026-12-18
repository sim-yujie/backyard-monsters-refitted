import { ApiError, NetworkError } from "@/api/http";
import {
  listReceived,
  pasteBlueprint,
  removeReceived,
  shareBlueprint,
  type Blueprint,
} from "@/api/blueprints";
import type { PlannerSession } from "@/game/yard/planner/PlannerSession";
import {
  loadRefPrefs,
  madeForBiggerYard,
  saveRefPrefs,
  shareNodes,
  clampFade,
  type RefPrefs,
} from "@/game/yard/planner/blueprintRef";
import type { ReferenceBlueprint } from "@/game/yard/planner/BlueprintLayer";
import { BlueprintsPanel } from "@/ui/yard/BlueprintsPanel";

/**
 * Shared blueprints in the planner (beta 12, owner 18 Dec 2026): the
 * Blueprints window, its five calls, and the see-through reference layer it
 * puts in the Blueprint view.
 *
 * Kept apart from `YardPlanner` as the layout slots are
 * (`YardPlannerLayouts`). The window is made on demand; the layer outlives
 * it while the planner is open, and the planner takes it away on leaving.
 * What the player last chose (the blueprint shown, On/Off and the fade) is
 * remembered on this device per yard kind, so the next visit to the planner
 * brings the same blueprint back.
 */

/** What the controller draws on: the renderer's two reference calls. */
export interface ReferenceDrawer {
  setBlueprintReference(blueprint: ReferenceBlueprint | null): void;
  setBlueprintReferenceLook(look: { readonly visible: boolean; readonly alpha: number }): void;
}

export interface BlueprintsControllerOptions {
  session: PlannerSession;
  /** Where the window docks. */
  dock: HTMLElement;
  renderer: ReferenceDrawer;
  /** The yard kind: blueprints exist in the main yard and the Inferno only. */
  kind: "main" | "inferno";
  /** The plot's expansions, for "Made for a bigger yard". */
  expansion: number;
  /** The Inferno yard's `baseid`, undefined on the main yard. */
  baseid?: string;
  /** Switches the planner to the flat Blueprint view, where the layer shows. */
  showBlueprintView: () => void;
  notify: (message: string, level: "info" | "error") => void;
  /** Copies words to the clipboard; the browser's by default. */
  copy?: (text: string) => Promise<void>;
}

export class YardPlannerBlueprints {
  private readonly options: BlueprintsControllerOptions;
  private panel: BlueprintsPanel | null = null;
  private received: Blueprint[] = [];
  private prefs: RefPrefs;
  private shown: Blueprint | null = null;
  private destroyed = false;

  constructor(options: BlueprintsControllerOptions) {
    this.options = options;
    this.prefs = loadRefPrefs(options.kind);
    this.applyLook();
  }

  /** Brings back the blueprint the player last had shown, if any. */
  async restore(): Promise<void> {
    if (!this.prefs.active) return;
    try {
      this.received = await listReceived(this.options.baseid);
    } catch {
      return;
    }
    if (this.destroyed) return;
    this.show(this.received.find((blueprint) => blueprint.code === this.prefs.active) ?? null);
  }

  /** The window while it is up, so a phone can bring it back to the front. */
  get panelElement(): HTMLElement | null {
    return this.panel?.element ?? null;
  }

  /** The blueprint drawn as the layer, or null. */
  get shownBlueprint(): Blueprint | null {
    return this.shown;
  }

  close(): void {
    this.panel?.close();
    this.panel = null;
  }

  /** Takes the layer away and closes the window: the planner is leaving. */
  destroy(): void {
    this.destroyed = true;
    this.close();
    this.options.renderer.setBlueprintReference(null);
  }

  /** Opens the window, or closes it if it is up. */
  async toggle(): Promise<void> {
    if (this.panel) {
      this.close();
      return;
    }
    const panel = new BlueprintsPanel({
      onPaste: (code) => void this.paste(code),
      onPick: (code) => this.pick(code),
      onRemove: (code) => void this.remove(code),
      onLayerVisible: (visible) => this.setPrefs({ visible }),
      onFade: (fade) => this.setPrefs({ fade: clampFade(fade) }),
      onShare: (name, traps) => void this.share(name, traps),
      onCopy: (code) => void this.copy(code),
      onClose: () => {
        this.panel = null;
      },
    }).mount(this.options.dock);
    this.panel = panel;
    this.render();
    panel.setListStatus("Loading…");
    try {
      const received = await listReceived(this.options.baseid);
      if (this.panel !== panel) return;
      this.received = received;
      // A blueprint shown before but gone from the list (removed on another device) goes too.
      if (this.shown && !received.some((blueprint) => blueprint.code === this.shown?.code)) this.show(null);
      this.render();
    } catch (caught) {
      if (this.panel === panel) panel.setListStatus(describe(caught, "Could not read your blueprints."));
    }
  }

  private async paste(code: string): Promise<void> {
    const panel = this.panel;
    panel?.setBusy(true);
    panel?.setPasteNote(null);
    try {
      const answer = await pasteBlueprint(code, this.options.baseid);
      this.received = answer.received;
      const pasted = answer.blueprint ?? answer.received[0] ?? null;
      panel?.clearCode();
      this.show(pasted);
      if (pasted) this.options.showBlueprintView();
    } catch (caught) {
      panel?.setPasteNote(describe(caught, "Could not open that code."));
    } finally {
      panel?.setBusy(false);
      this.render();
    }
  }

  private pick(code: string): void {
    const blueprint = this.received.find((one) => one.code === code);
    if (!blueprint) return;
    this.show(blueprint);
    this.render();
    this.options.showBlueprintView();
  }

  private async remove(code: string): Promise<void> {
    const panel = this.panel;
    panel?.setBusy(true);
    try {
      this.received = await removeReceived(code, this.options.baseid);
      if (this.shown?.code === code) this.show(null);
    } catch (caught) {
      this.options.notify(describe(caught, "Could not remove that blueprint."), "error");
    } finally {
      panel?.setBusy(false);
      this.render();
    }
  }

  /**
   * Freezes what the planner shows right now into a code: each placed
   * building's type and place (the drawer's are not on the plot), traps only
   * when ticked. Levels and building ids never leave the game.
   */
  private async share(name: string, traps: boolean): Promise<void> {
    const panel = this.panel;
    panel?.setBusy(true);
    panel?.setShareNote(null);
    try {
      const nodes = shareNodes(this.options.session.payload().nodes, traps);
      if (nodes.length === 0) {
        panel?.setShareNote("There is nothing on the plot to share.");
        return;
      }
      const made = await shareBlueprint({ name, traps, nodes }, this.options.baseid);
      panel?.setShared(made.code);
    } catch (caught) {
      panel?.setShareNote(describe(caught, "Could not make a code."));
    } finally {
      panel?.setBusy(false);
    }
  }

  private async copy(code: string): Promise<void> {
    const write =
      this.options.copy ??
      ((text: string) =>
        navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error("No clipboard")));
    try {
      await write(code);
      this.panel?.showCopied();
    } catch {
      this.options.notify(`Could not copy. Your code is ${code}.`, "info");
    }
  }

  private show(blueprint: Blueprint | null): void {
    this.shown = blueprint;
    this.options.renderer.setBlueprintReference(blueprint);
    this.setPrefs({ active: blueprint?.code ?? null });
  }

  private setPrefs(change: Partial<RefPrefs>): void {
    this.prefs = { ...this.prefs, ...change };
    saveRefPrefs(this.options.kind, this.prefs);
    this.applyLook();
    this.renderLayer();
  }

  private applyLook(): void {
    this.options.renderer.setBlueprintReferenceLook({ visible: this.prefs.visible, alpha: this.prefs.fade / 100 });
  }

  private render(): void {
    this.panel?.setReceived(this.received, this.shown?.code ?? null);
    this.renderLayer();
  }

  private renderLayer(): void {
    const shown = this.shown;
    this.panel?.setLayer(
      shown
        ? { visible: this.prefs.visible, fade: this.prefs.fade, bigger: madeForBiggerYard(shown, this.options.expansion) }
        : null,
    );
  }
}

const describe = (caught: unknown, fallback: string): string => {
  if (caught instanceof NetworkError) return "Could not reach the server.";
  if (caught instanceof ApiError) return caught.message || fallback;
  return fallback;
};
