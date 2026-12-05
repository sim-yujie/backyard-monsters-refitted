import { onWeatherChoice, setWeatherChoice, WEATHER_CHOICES, weatherChoice, type WeatherChoice } from "@/game/yard/ambient/weather";
import {
  LOOK_CHOICES,
  lookChoice,
  onLookChoice,
  onTimeChoice,
  setLookChoice,
  setTimeChoice,
  TIME_CHOICES,
  timePick,
  type TimeChoice,
} from "@/game/yard/ambient/yardChoice";
import { DEFAULT_TAKE_ID } from "@/game/yard/ambient/takes";

/**
 * DEV-ONLY look picker for the living yard (owner, 5 Dec 2026: "put all in
 * game for me to choose first"). A small "Look" chip on the own Modern main
 * yard; a press opens three rows of buttons, the same picks as the Settings
 * rows (it sets them: `yardChoice.ts`, `weather.ts`): the Look (Plain, A, B,
 * D), the Time (Real, Dawn, Day, Dusk, Night, Fast) and the Weather (Auto or
 * one of the eight). Every press shows at once, with no reload, and this
 * browser remembers it, as Settings does.
 *
 * Imported only behind a literal `import.meta.env.DEV` check (`YardScene`),
 * so a production build has none of it, its words or its styles.
 */

type Key = "look" | "time" | "weather";

interface Choice {
  readonly value: string;
  readonly label: string;
}

const LOOKS: readonly Choice[] = LOOK_CHOICES.map((one) => ({ value: one.id, label: one.id === "placeholder" ? "Plain" : one.id.toUpperCase() }));

const TIME_WORDS: Readonly<Record<TimeChoice, string>> = { real: "Real", dawn: "Dawn", day: "Day", dusk: "Dusk", night: "Night", fast: "Fast" };
const TIMES: readonly Choice[] = TIME_CHOICES.map((value) => ({ value, label: TIME_WORDS[value] }));

const WEATHER_WORDS: Readonly<Record<WeatherChoice, string>> = {
  auto: "Auto",
  clear: "Clear",
  sunny: "Sunny",
  cloudy: "Cloud",
  windy: "Windy",
  drizzle: "Drizzle",
  rain: "Rain",
  snow: "Snow",
  snowstorm: "Storm",
};
const WEATHERS: readonly Choice[] = WEATHER_CHOICES.map((value) => ({ value, label: WEATHER_WORDS[value] }));

/** The picks now, as the buttons' values. */
const picks = (): Record<Key, string> => ({
  look: lookChoice() ?? DEFAULT_TAKE_ID,
  time: timePick().choice,
  weather: weatherChoice(),
});

const choose = (key: Key, value: string): void => {
  if (key === "look") setLookChoice(value);
  else if (key === "time") setTimeChoice(value as TimeChoice);
  else setWeatherChoice(value as WeatherChoice);
};

const STYLE_ID = "yard-look-picker-style";
const STYLE = `
.yard-look-picker {
  position: absolute;
  left: max(8px, env(safe-area-inset-left, 0px));
  top: 38%;
  z-index: var(--z-hud, 20);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: calc(100% - 16px);
  pointer-events: auto;
  font: 600 12px/1.2 system-ui, sans-serif;
  color: #f4f1e8;
}
.yard-look-picker__chip {
  padding: 6px 10px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 999px;
  background: rgba(20, 24, 32, 0.82);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.yard-look-picker__panel {
  display: grid;
  gap: 6px;
  padding: 8px;
  border-radius: 10px;
  background: rgba(20, 24, 32, 0.88);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}
.yard-look-picker__panel[hidden] { display: none; }
.yard-look-picker__row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.yard-look-picker__name { width: 4.6em; opacity: 0.7; }
.yard-look-picker__option {
  min-width: 2.4em;
  padding: 4px 7px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.yard-look-picker__option[aria-pressed="true"] {
  border-color: #f6c453;
  background: #f6c453;
  color: #1b1b1b;
}
`;

const addStyle = (): void => {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE;
  document.head.append(style);
};

export class YardLookPicker {
  readonly element: HTMLElement;
  private readonly chip: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly buttons: { key: Key; value: string; button: HTMLButtonElement }[] = [];
  private readonly stops: (() => void)[];

  constructor(private readonly host: HTMLElement) {
    addStyle();
    this.element = document.createElement("div");
    this.element.className = "yard-look-picker";
    this.element.dataset["dev"] = "yard-look-picker";
    this.chip = document.createElement("button");
    this.chip.type = "button";
    this.chip.className = "yard-look-picker__chip";
    this.chip.title = "Dev only: the living yard's look, clock and weather";
    this.chip.addEventListener("click", () => this.toggle());
    this.panel = document.createElement("div");
    this.panel.className = "yard-look-picker__panel";
    this.panel.hidden = true;
    this.panel.append(this.row("look", "Look", LOOKS), this.row("time", "Time", TIMES), this.row("weather", "Weather", WEATHERS));
    this.element.append(this.chip, this.panel);
    this.stops = [onLookChoice(() => this.render()), onTimeChoice(() => this.render()), onWeatherChoice(() => this.render())];
    this.render();
  }

  mount(): void {
    if (!this.element.isConnected) this.host.append(this.element);
  }

  get open(): boolean {
    return !this.panel.hidden;
  }

  toggle(open = this.panel.hidden): void {
    this.panel.hidden = !open;
    this.chip.setAttribute("aria-expanded", String(open));
  }

  destroy(): void {
    for (const stop of this.stops) stop();
    this.element.remove();
  }

  private row(key: Key, name: string, choices: readonly Choice[]): HTMLElement {
    const row = document.createElement("div");
    row.className = "yard-look-picker__row";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", name);
    const words = document.createElement("span");
    words.className = "yard-look-picker__name";
    words.textContent = name;
    row.append(words);
    for (const choice of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "yard-look-picker__option";
      button.textContent = choice.label;
      button.dataset["value"] = choice.value;
      button.addEventListener("click", () => choose(key, choice.value));
      this.buttons.push({ key, value: choice.value, button });
      row.append(button);
    }
    return row;
  }

  private render(): void {
    const now = picks();
    for (const { key, value, button } of this.buttons) button.setAttribute("aria-pressed", String(now[key] === value));
    const label = (choices: readonly Choice[], value: string): string => choices.find((one) => one.value === value)?.label ?? value;
    this.chip.textContent = `Look ${label(LOOKS, now.look)} · ${label(TIMES, now.time)} · ${label(WEATHERS, now.weather)}`;
  }
}
