import { SHOP_ITEMS, shopOffer } from "@/game/yard/shop";
import type { SpeedupItem } from "@/api/types";
import type { YardStore, YardUiBinding } from "@/game/yard/YardStore";
import { freeWorkers } from "@/game/yard/workers";
import { artUrl } from "@/artUrl";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { jobOffer } from "./buildingActions";
import { ShinyButton } from "./ShinyButton";

/**
 * The "all workers are busy" box (`client/scripts/POPUPS.as` `DisplayWorker`):
 * pressing Build, Upgrade or Fortify with no free worker offers to buy
 * another worker (the Shop's Extra Worker) or to spend Shiny to finish the
 * soonest job (the building panel's Finish, same item and price), instead of
 * only greying the button.
 */

/** The worker art, as the top bar's worker count (`Hud.ts`): the orange builder with the hammer and the hard hat. */
const WORKER_ART = artUrl("/assets/archived/worker.v1.png");

/**
 * The crew: one worker for each the player has, each with a clock on him
 * (busy), in place of the sentence (window roll-out batch 8, owner 18 Dec
 * 2026: "replace text with graphic where possible"); the sentence stays as
 * the row's words for a screen reader.
 */
const crew = (total: number): HTMLElement => {
  const row = document.createElement("p");
  row.className = "workers-busy__crew";
  row.setAttribute("role", "img");
  row.setAttribute("aria-label", workersBusyText(total));
  for (let index = 0; index < Math.max(1, total); index += 1) {
    const worker = document.createElement("span");
    worker.className = "workers-busy__worker";
    const art = document.createElement("img");
    art.className = "workers-busy__art";
    art.src = WORKER_ART;
    art.alt = "";
    art.decoding = "async";
    worker.append(art, gameIcon("time", { size: 24, decorative: true, className: "workers-busy__clock" }));
    row.append(worker);
  }
  return row;
};

/** The Extra Worker's store code (see `SHOP_ITEMS`). */
const WORKER_ITEM = "BEW";

/** What the box can offer right now. */
export interface WorkersBusyModel {
  /** Another worker, with the Shiny it costs; null when none is on sale (an outpost, the fifth bought). */
  readonly buyWorker: { readonly price: number; readonly blocked: string | null } | null;
  /** Finishing the job that ends soonest; null when no running job can be sped up. */
  readonly finish: {
    readonly buildingId: number;
    readonly item: SpeedupItem;
    /** Shiny; 0 for the free finish of the last five minutes. */
    readonly price: number;
    readonly blocked: string | null;
  } | null;
}

/** Reads what the box offers from the store. */
export const workersBusyModel = (store: YardStore): WorkersBusyModel => {
  const item = SHOP_ITEMS.find((one) => one.item === WORKER_ITEM);
  let buyWorker: WorkersBusyModel["buyWorker"] = null;
  if (item && (store.kind !== "outpost" || item.outposts)) {
    const { state } = shopOffer(item, store);
    if (state.kind === "buy") buyWorker = { price: state.price, blocked: state.blocked };
  }

  let finish: WorkersBusyModel["finish"] = null;
  const jobs = store
    .jobs()
    .filter((job) => job.holdsWorker && job.endsAt !== null && job.buildingId !== null);
  for (const job of jobs) {
    const building = store.building(job.buildingId!);
    const offer = building ? jobOffer(building, store)?.finish : null;
    if (!offer) continue;
    const blocked =
      offer.blocked === "credits"
        ? "Not enough Shiny."
        : offer.blocked === "paused"
          ? "Paused until the building is repaired."
          : offer.blocked === "tooShort"
            ? "Nothing left to finish."
            : null;
    finish = { buildingId: job.buildingId!, item: offer.item, price: offer.price, blocked };
    break;
  }
  return { buyWorker, finish };
};

/** What the box says above the choices. */
export const workersBusyText = (total: number): string =>
  total === 1
    ? "Your worker is busy. Get another worker, or spend Shiny to finish the job now."
    : `All ${total} of your workers are busy. Get another worker, or spend Shiny to finish the soonest job now.`;

/**
 * Opens the box over the yard. `onFreed` runs once a worker is free again (a
 * worker bought, a job finished from the box, or a job ending on its own while
 * the box is up), so the action that was refused can go ahead; the box closes
 * first. `onDismissed` runs instead when the player closes the box with every
 * worker still busy.
 */
export const openWorkersBusyBox = (
  binding: YardUiBinding,
  onFreed?: () => void,
  onDismissed?: () => void,
  model: WorkersBusyModel = workersBusyModel(binding.store),
): Popup => {
  const { store } = binding;
  let freed = false;
  let stopWatching: (() => void) | null = null;
  const popup = new Popup({
    title: "All workers busy",
    // `kit win-workers`: the junkyard kit (kit.css, kit-popups.css; window roll-out batch 8).
    className: "workers-busy kit win-workers",
    onClose: () => {
      stopWatching?.();
      if (!freed) onDismissed?.();
    },
  });
  // Once only, however the worker came free.
  const free = (): void => {
    if (freed) return;
    freed = true;
    popup.close();
    onFreed?.();
  };

  const text = crew(store.workers.total);
  const status = document.createElement("p");
  status.className = "workers-busy__status";
  status.setAttribute("role", "status");
  const row = document.createElement("div");
  row.className = "map-row map-row--wrap workers-busy__buttons";
  popup.body.append(text, row, status);

  const buttons: HTMLElement[] = [];
  const run = async (action: () => Promise<{ ok: true } | { ok: false; refusal: { message?: string } }>): Promise<void> => {
    const result = await action();
    if (result.ok) free();
    else status.textContent = result.refusal.message || "That did not work.";
  };

  if (model.buyWorker) {
    const button = new ShinyButton({
      label: "Buy a worker",
      spell: formatAmount,
      onSpend: () => void run(() => store.buy(WORKER_ITEM)),
    });
    button.setPrice(model.buyWorker.price);
    button.setBlocked(model.buyWorker.blocked);
    buttons.push(button.element);
  }
  if (model.finish) {
    const { buildingId, item, price, blocked } = model.finish;
    if (item === "SP1") {
      const free = document.createElement("button");
      free.type = "button";
      free.className = "btn btn--primary";
      free.textContent = "Finish soonest job free";
      free.disabled = blocked !== null;
      free.addEventListener("click", () => void run(() => store.speedUp(buildingId, item)));
      buttons.push(free);
    } else {
      const button = new ShinyButton({
        label: "Finish soonest job",
        spell: formatAmount,
        onSpend: () => void run(() => store.speedUp(buildingId, item)),
      });
      button.setPrice(price);
      button.setBlocked(blocked);
      buttons.push(button.element);
    }
  }
  row.append(...buttons);

  if (!model.buyWorker && !model.finish) {
    status.textContent = "Wait for a job to finish, or free a worker by cancelling one.";
  }

  popup.mount(binding.modal ?? document.body);
  stopWatching = store.subscribe(() => {
    if (freeWorkers(store) > 0) free();
  });
  return popup;
};

/**
 * The box as a question: resolves true once a worker is free, false if the
 * player closes it first. A new building from the Build menu waits on it at
 * the spot the player picked, then is built there (#345).
 */
export const askForWorker = (binding: YardUiBinding): Promise<boolean> =>
  new Promise((resolve) => {
    openWorkersBusyBox(binding, () => resolve(true), () => resolve(false));
  });
