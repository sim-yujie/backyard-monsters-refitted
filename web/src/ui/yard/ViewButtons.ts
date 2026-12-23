import { onSoundSwitches, setSoundSwitch, soundSwitches, type SoundSwitches } from "@/game/sound/soundSwitches";
import { fullscreenAvailable, isFullscreen, toggleFullscreen } from "@/ui/fullscreen";
import { artUrl } from "@/artUrl";

/**
 * The view buttons (owner, 20 Dec 2026, desk hudfb1): Zoom in, Zoom out, Sound
 * and Full screen, as the old Flash game had them on screen, small round
 * buttons by the own yard's right-hand column. Off until the player turns them
 * on in Settings, as each also has its own way: the wheel or two fingers, and
 * the account menu. `HudArranger` places them; the choice is kept in this
 * browser, like the HUD size.
 */

/** Where this browser keeps the switch: "on"; unset is off. */
export const VIEW_BUTTONS_KEY = "bymr.viewButtons";

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const viewButtonsOn = (store: Storage | null = storage()): boolean => {
  try {
    return store?.getItem(VIEW_BUTTONS_KEY) === "on";
  } catch {
    return false;
  }
};

const listeners = new Set<(on: boolean) => void>();

/** Calls `listener` when the player turns the buttons on or off; returns the undo. */
export const onViewButtons = (listener: (on: boolean) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Saves the switch and shows it at once in an open yard. True if it was saved for the next visit. */
export const setViewButtons = (on: boolean, store: Storage | null = storage()): boolean => {
  for (const listener of [...listeners]) listener(on);
  try {
    if (on) store?.setItem(VIEW_BUTTONS_KEY, "on");
    else store?.removeItem(VIEW_BUTTONS_KEY);
    return store !== null;
  } catch {
    return false;
  }
};

/** The painted buttons (owner, 23 Dec 2026), the dock's disc without its yellow band: `web/public/ui/view/<name>.webp`. */
export const VIEW_ART = ["zoom-in", "zoom-out", "sound", "sound-off", "fullscreen", "fullscreen-off"] as const;
export type ViewArtName = (typeof VIEW_ART)[number];

export const viewArtPath = (name: ViewArtName): string => `/ui/view/${name}.webp`; // art path, not fetched (draw asks for it)

export interface ViewButtonsOptions {
  /** One step in (1) or out (-1), as the + and - keys. */
  readonly onZoom: (direction: 1 | -1) => void;
}

/** Nothing known yet counts as on: the press then turns it off. */
const audible = (switches: SoundSwitches | null): boolean => switches === null || switches.music || switches.effects;

export class ViewButtons {
  readonly element: HTMLElement;

  private readonly sound: HTMLButtonElement;
  private readonly full: HTMLButtonElement;
  private readonly stopSound: () => void;
  /** What the last press turned off, for the next one to turn on again. */
  private muted: readonly ("music" | "effects")[] = ["music", "effects"];

  constructor(options: ViewButtonsOptions) {
    this.element = document.createElement("div");
    this.element.className = "view-buttons";
    this.element.setAttribute("role", "group");
    this.element.setAttribute("aria-label", "View");
    this.sound = this.button("sound", () => void this.toggleSound());
    this.full = this.button("fullscreen", () => void toggleFullscreen());
    this.full.hidden = !fullscreenAvailable();
    const into = this.button("zoom-in", () => options.onZoom(1));
    const out = this.button("zoom-out", () => options.onZoom(-1));
    this.draw(into, "zoom-in", "Zoom in");
    this.draw(out, "zoom-out", "Zoom out");
    this.element.append(into, out, this.sound, this.full);
    this.stopSound = onSoundSwitches(this.drawSound);
    document.addEventListener("fullscreenchange", this.drawFull);
    this.drawSound();
    this.drawFull();
  }

  destroy(): void {
    this.stopSound();
    document.removeEventListener("fullscreenchange", this.drawFull);
    this.element.remove();
  }

  private button(name: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "view-buttons__button";
    button.dataset["view"] = name;
    button.addEventListener("click", onClick);
    return button;
  }

  private draw(button: HTMLButtonElement, art: ViewArtName, label: string): void {
    if (button.dataset["art"] !== art) {
      button.dataset["art"] = art;
      button.style.setProperty("--view-art", `url("${artUrl(viewArtPath(art))}")`);
    }
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  private readonly drawSound = (): void => {
    const on = audible(soundSwitches());
    this.draw(this.sound, on ? "sound" : "sound-off", on ? "Turn the sound off" : "Turn the sound on");
  };

  private readonly drawFull = (): void => {
    const on = isFullscreen();
    this.draw(this.full, on ? "fullscreen-off" : "fullscreen", on ? "Leave full screen" : "Full screen");
  };

  /** Music and effects together: off, and on again as they were. */
  private async toggleSound(): Promise<void> {
    const now = soundSwitches();
    const on = !audible(now);
    const which = (["music", "effects"] as const).filter((name) => (on ? this.muted.includes(name) : now === null || now[name]));
    if (!on) this.muted = which;
    try {
      for (const name of which) await setSoundSwitch(name, on);
    } catch {
      // Not saved: the switches went back by themselves, and the button with them.
    }
  }
}
