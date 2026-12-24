import { fetchEventYards, type EventYards } from "@/api/eventYards";
import type { EventView } from "@/api/events";
import {
  eventYardTarget,
  setEventYardStarter,
  startEventYardAttack,
  takeEventYardLanded,
  type EventYardTarget,
} from "@/game/eventYards/eventYardAttack";
import { EVENT_EXTRAS } from "@/ui/events/EventsPanel";
import { el } from "@/ui/dom";
import { clearedRun, openYardPrizePopup, ownYards, scoreLine, wantsPrizePopup, yardCardBody } from "@/ui/eventYards/yardEventUi";
import { requestClearPick } from "@/game/events/clearPicks";
import { waveCardPart } from "@/ui/waves/waveEventCard";
import { openBrukwarBoard } from "@/ui/eventYards/BrukwarBoardDialog";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for the Brukkarg attack events (beta 10: Creature Carnage
 * and Brukkarg War's yards; server `services/events/yards/`):
 *
 * - The Events card's part (kind `yards`): the yard track, the next yard,
 *   its prize and Attack, filled from `GET /bm/events/yards` once drawn.
 * - Attack opens the attack scene on the yard, from the main yard's housing.
 * - Back home after an attack that won the trophy, the prize pop-up
 *   (Glimmers show on the end panel alone); after the one that cleared
 *   Brukkarg War (its 5th yard), the clear's pick pop-up, which the Events
 *   button opens once its list has the clear (`game/events/clearPicks.ts`).
 *
 * Main yard only, as the Events page.
 *
 * The dashboard's event control starts them (server `waves/waveEvents.ts`):
 * their card stays kind `yards`, with id `carnage-…`/`brukwar-…`. Brukkarg
 * War also has waves, whose part (the wave track and "Start wave N",
 * `ui/waves/waveEventCard.ts`) sits above its yards, as every 5 waves won
 * open the next yard.
 */

/** The yards for an event card, fetched once per card draw. */
export const yardsExtra = (
  event: Pick<EventView, "id">,
  load: () => Promise<{ now: number; event: EventYards | null }> = fetchEventYards,
  scoreSlot: HTMLElement | null = null,
): HTMLElement => {
  const slot = el("div", "yard-card-slot");
  void load()
    .then(({ now, event: yards }) => {
      if (!yards || yards.runId !== event.id) return;
      const onBoard = yards.event === "brukwar" ? () => void openBrukwarBoard({ container: modalLayer() }) : undefined;
      // Brukkarg War's score sits above both tracks when there is room for it there (astra r0, direction A).
      if (scoreSlot && typeof yards.score === "number") scoreSlot.replaceChildren(scoreLine(yards.score, onBoard, yards.beaten));
      slot.replaceChildren(
        yardCardBody({
          scoreInBody: !scoreSlot,
          yards,
          now,
          onAttack: (yard) =>
            startEventYardAttack(yard.baseid, { event: yards.event, index: yard.index, total: ownYards(yards).length }),
          ...(onBoard ? { onBoard } : {}),
        }),
      );
    })
    .catch(() => undefined);
  return slot;
};

/** The yard card's part: the wave part first when the event has waves on the feed, then the yards. */
export const yardCardExtra = (event: Pick<EventView, "id">, waves: (event: Pick<EventView, "id">) => HTMLElement = waveCardPart): HTMLElement => {
  const score = el("div", "yard-score-slot");
  const yards = yardsExtra(event, fetchEventYards, score);
  const wave = waves(event);
  const parts = el("div", "yard-card-parts");
  parts.append(score, ...(wave.childElementCount === 0 ? [] : [wave]), yards);
  return parts;
};

EVENT_EXTRAS.set("yards", (event) => yardCardExtra(event));

export const eventYardsPlugin: YardPlugin = (mounts) => {
  if (mounts.store.kind !== "main") return;
  const starter = (baseid: string, yard: EventYardTarget): string | null => {
    const { target, blocker } = eventYardTarget(mounts.store.save, baseid, yard);
    if (!target) return blocker;
    mounts.scene.openAttack(target);
    return null;
  };
  setEventYardStarter(starter);

  const landed = takeEventYardLanded();
  let popup: { close(): void } | null = null;
  if (landed && wantsPrizePopup(landed)) {
    popup = openYardPrizePopup(mounts.overlay.modal, landed, { onBuild: (type) => mounts.scene.openBuildMenu(type) });
  }
  if (landed && clearedRun(landed)) requestClearPick();

  return () => {
    popup?.close();
    setEventYardStarter(null);
  };
};

YARD_PLUGINS.push(eventYardsPlugin);
