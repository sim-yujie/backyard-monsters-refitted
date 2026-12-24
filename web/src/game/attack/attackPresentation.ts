import type { AttackSessionState } from "./AttackSession";

/**
 * What the screen is still showing of an attack the engine has already
 * settled (issue #148).
 *
 * A resource bomb is one event to the engine, applied whole on the tick it is
 * fired, while the battle layer rains it down over a few seconds and lets the
 * buildings lose their health particle by particle (#87). Two things read the
 * battle and should follow the screen rather than the engine: the HUD's
 * damage readout, which would otherwise jump before the particles land, and
 * the end panel, which would otherwise cover a winning bomb before it falls.
 *
 * The battle layer reports here; the scene and the end plugin read. Nothing
 * here reaches the session, the checkpoint or the save: the engine's result
 * is the same either way, only when and how it is shown moves.
 */
export class AttackPresentation {
  private readonly holds = new Set<() => boolean>();
  private damageView: ((state: AttackSessionState) => number) | null = null;
  private readonly settlers = new Set<() => void>();
  private readonly finishes = new Set<() => boolean>();
  private crumbler: ((id: number) => void) | null = null;

  /**
   * Registers something still playing out while `playing` answers true. The
   * end panel waits for every hold to clear. Returns the release.
   */
  hold(playing: () => boolean): () => void {
    this.holds.add(playing);
    return () => {
      this.holds.delete(playing);
    };
  }

  /** Whether anything on screen is still catching up with the engine. */
  playing(): boolean {
    for (const playing of this.holds) if (playing()) return true;
    return false;
  }

  /**
   * Registers the last blow's slow motion while `playing` answers true
   * (feat/attack-juice-demo). The Baiter's report, which opens at once rather
   * than after the walk-off, waits for this alone. Returns the release.
   */
  holdFinish(playing: () => boolean): () => void {
    this.finishes.add(playing);
    return () => {
      this.finishes.delete(playing);
    };
  }

  /** Whether the blow that ended the attack is still playing in slow motion. */
  finishing(): boolean {
    for (const playing of this.finishes) if (playing()) return true;
    return false;
  }

  /**
   * Hands in the damage the screen shows for a session state. Returns the
   * release; the session's own figure is used when none is set.
   */
  showDamageWith(view: (state: AttackSessionState) => number): () => void {
    this.damageView = view;
    return () => {
      if (this.damageView === view) this.damageView = null;
    };
  }

  /**
   * Registers what puts the battle's picture to rest once it is over (the
   * battle layer's {@link AttackBattleLayer.settle}). Returns the release.
   */
  settleWith(settle: () => void): () => void {
    this.settlers.add(settle);
    return () => {
      this.settlers.delete(settle);
    };
  }

  /**
   * Puts the battle's picture to rest: no creeps, every gun idle, nothing in
   * the air (#308). The Baiter's report asks for it as it opens, so a finished
   * test does not stand frozen behind it; a real attack's end screen does not.
   */
  settle(): void {
    for (const settle of this.settlers) settle();
  }

  /**
   * Registers what draws a building going down in dust (the battle layer's
   * {@link AttackBattleLayer.crumble}). Returns the release.
   */
  crumbleWith(crumble: (id: number) => void): () => void {
    this.crumbler = crumble;
    return () => {
      if (this.crumbler === crumble) this.crumbler = null;
    };
  }

  /** Dust, smoke and the fall's sound at a building: the Trojan Horse or the present falling apart (`trapEnding.ts`). */
  crumble(id: number): void {
    this.crumbler?.(id);
  }

  /**
   * The damage percentage to show: what the screen has visibly applied, never
   * more than the engine's figure, and never below 0: an untouched yard's
   * `100 - 100 / max * total` can come out a hair under 0, which read as
   * "-1% damage" before the first hit.
   */
  damageShown(state: AttackSessionState): number {
    const view = this.damageView;
    const shown = view ? Math.min(state.damagePercent, view(state)) : state.damagePercent;
    return Math.max(0, shown);
  }
}
