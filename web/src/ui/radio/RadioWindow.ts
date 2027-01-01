import { discordLinkApi, type DiscordCode, type DiscordLinkApi } from "@/api/discordLink";
import { radioApi, RADIO_KIND_IDS, type RadioApi, type RadioChange, type RadioKind, type RadioView } from "@/api/radio";
import type { DiscordReturn } from "@/app/discordReturn";
import { DISCORD_URL } from "@/config";
import { discordGoalDone, discordLink, readDiscordLinked, setDiscordLink } from "@/game/discord/discordLink";
import { keepRadioConnect, RADIO_TOWER_TYPE } from "@/game/radio/radioTower";
import { isTouchDevice } from "@/game/touchDevice";
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import { DISCORD_TEXT } from "@/ui/discord/DiscordLinkDialog";
import { CODE_TEXT, openCodeWay, type CodeWay } from "@/ui/discord/codeWay";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { scrollFade } from "@/ui/scrollFade";
import "@/ui/styles/notification-settings.css";
import "./radio.css";

/**
 * The Radio Tower's window (docs/design/radio-tower.md; owner, 28 Dec 2026):
 * connect Discord, then one big switch, which alerts, how many a day and the
 * quiet hours. Every change is saved as it is made, and put back when the
 * server does not take it.
 */

export const RADIO_TEXT = {
  title: "Radio Tower",
  loading: "Tuning in…",
  offer: "Get alerts on Discord while you are away from the game.",
  offerWhat: "Attacks, new messages, finished buildings and more. You choose.",
  offerHow: "You join our Discord server and get a test message. The game sees your Discord name, never your email or messages.",
  offerCode: "You get a code to enter in our Discord server, then a test message. The game sees your Discord name, never your email or messages.",
  connect: "Get Discord Alerts",
  opening: "Opening Discord…",
  connecting: "Connecting…",
  switchedOff: "The Radio Tower is switched off right now. Your choices are kept.",
  alerts: "Discord alerts",
  to: (name: string): string => `To ${name}`,
  offNow: "Off. Switch it on to choose your alerts.",
  today: (sent: number, daily: number): string => `${Math.min(sent, daily)} of ${daily} today`,
  sending: "Sending a test message…",
  arrived: "Test message sent. Look in your Discord messages.",
  lost: "The test message did not arrive. Try again.",
  test: "Send a test message",
  paused: "Paused",
  pausedTitle: "Alerts are paused",
  blocked: "Discord does not let our bot write to you. In Discord, open our server's Privacy Settings and allow direct messages. If you blocked the bot, unblock it. Then send a test message.",
  left: "You left our Discord server, so our bot cannot write to you. Join again, then send a test message.",
  join: "Join Our Discord",
  which: "Tell me about",
  daily: "Most messages a day",
  kept: (kept: number): string => `The last ${kept} are kept for attacks.`,
  quiet: "Quiet hours",
  quietOff: "Hold every message during hours you pick, attacks too.",
  quietHint: "Everything waits until they end, attacks too.",
  from: "From",
  until: "Until",
  zone: (tz: string): string => `${(tz.split("/").at(-1) ?? tz).replace(/_/g, " ")} time.`,
  failed: "Could not save that. Try again.",
  loadFailed: "Could not reach the tower. Try again.",
  again: "Try again",
  on: "On",
  off: "Off",
} as const;

export const RADIO_KIND_TEXT: Readonly<Record<RadioKind, { readonly label: string; readonly icon: GameIconName }>> = {
  attacks: { label: "Attacks and outposts", icon: "swords" },
  mail: { label: "Private messages", icon: "mail" },
  buildings: { label: "Buildings finished", icon: "levelup" },
  friends: { label: "Friends and gifts", icon: "friends" },
  monsters: { label: "Monsters and champion", icon: "lastarmy2" },
  protection: { label: "Protection running out", icon: "shield" },
  events: { label: "Events", icon: "event" },
};

export interface RadioWindowOptions {
  readonly container: HTMLElement;
  /** Coming back from Discord's page: hand it in, then switch the alerts on. */
  readonly back?: DiscordReturn;
  /** Shown as it is, without asking the server (the layout check's previews). */
  readonly view?: RadioView;
  /** With `view`: the code way of connecting, offered (true) or with its code shown. */
  readonly code?: true | DiscordCode;
  readonly api?: RadioApi;
  readonly link?: DiscordLinkApi;
  readonly go?: (url: string) => void;
  readonly timeZone?: string;
}

/** How often the window asks whether the test message arrived. */
const ASK_MS = 2_000;

const words = (error: unknown, otherwise: string): string => (error instanceof Error && error.message ? error.message : otherwise);
const clockText = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
/** Minutes of "23:00", or null for an emptied field. */
export const minuteOf = (text: string): number | null => {
  const [, hour, minute] = /^(\d{2}):(\d{2})/.exec(text) ?? [];
  return hour === undefined ? null : Number(hour) * 60 + Number(minute);
};

const button = (label: string, className: string, press: () => void): HTMLButtonElement => {
  const one = el("button", `btn ${className}`, label);
  one.type = "button";
  one.addEventListener("click", press);
  return one;
};

const switchButton = (label: string, on: boolean, press: () => void): HTMLButtonElement => {
  const one = el("button", "notif-switch");
  one.type = "button";
  one.setAttribute("role", "switch");
  one.setAttribute("aria-checked", String(on));
  one.setAttribute("aria-label", label);
  const state = el("span", "notif-switch__state", on ? RADIO_TEXT.on : RADIO_TEXT.off);
  const track = el("span", "notif-switch__track");
  state.setAttribute("aria-hidden", "true");
  track.setAttribute("aria-hidden", "true");
  one.append(state, track);
  one.addEventListener("click", press);
  return one;
};

const zoneHere = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

let open: Popup | null = null;

/** Opens the window (one at a time). */
export const openRadioWindow = (options: RadioWindowOptions): Popup => {
  open?.close();
  const api = options.api ?? radioApi;
  const link = options.link ?? discordLinkApi;
  const go = options.go ?? ((url: string) => window.location.assign(url));
  const tz = options.timeZone ?? zoneHere();
  let view: RadioView | null = options.view ?? null;
  /** In place of everything else: a wait, or a failure with its "Try again". */
  let busy: string | null = view ? null : RADIO_TEXT.loading;
  let failure: { readonly words: string; readonly again: () => void } | null = null;
  /** Under the big switch: the last save that failed. */
  let problem: string | null = null;
  /** The test message asked for in this window has arrived. */
  let arrived = false;
  let away = false;
  /** Came back from Discord's page without being connected. */
  let notYet = false;
  let codeWay: CodeWay | null = null;
  let closed = false;
  let asking: ReturnType<typeof setTimeout> | null = null;
  /** Saves go one after another, so the last answer is the last choice. */
  let saving: Promise<void> = Promise.resolve();
  let waiting = 0;

  const popup = new Popup({
    title: RADIO_TEXT.title,
    className: "radio-window kit win-settings",
    onClose: () => {
      closed = true;
      codeWay?.stop();
      stopFade();
      if (asking) clearTimeout(asking);
      window.removeEventListener("pageshow", returned);
      document.removeEventListener("visibilitychange", returned);
      if (open === popup) open = null;
    },
  });
  open = popup;
  const stopFade = scrollFade(popup.body);

  const take = (next: RadioView): void => {
    if (view?.test === "sending" && next.test === "arrived") arrived = true;
    if (next.test === "sending") arrived = false;
    view = next;
    if (asking) clearTimeout(asking);
    asking = null;
    if (next.test === "sending" && !options.view && !closed) asking = setTimeout(() => void ask(), ASK_MS);
  };
  const ask = async (): Promise<void> => {
    try {
      const next = await api.read();
      // A choice still being saved is newer than this answer.
      if (waiting === 0) take(next);
      else asking = setTimeout(() => void ask(), ASK_MS);
    } catch {
      if (!closed) asking = setTimeout(() => void ask(), ASK_MS * 3);
    }
    draw();
  };

  const load = async (): Promise<void> => {
    busy = RADIO_TEXT.loading;
    failure = null;
    draw();
    try {
      take(await api.read());
    } catch (error) {
      failure = { words: words(error, RADIO_TEXT.loadFailed), again: () => void load() };
    }
    busy = null;
    draw();
  };

  /** Shows `next` at once and saves `change`; the server's answer is what stays. */
  const save = (next: RadioView, change: RadioChange): void => {
    const before = view;
    problem = null;
    view = next;
    draw();
    if (options.view) return;
    waiting += 1;
    saving = saving.then(async () => {
      try {
        const answer = await api.change({ ...change, tz });
        waiting -= 1;
        if (waiting === 0) take(answer);
      } catch (error) {
        waiting -= 1;
        problem = words(error, RADIO_TEXT.failed);
        if (waiting === 0) view = await api.read().catch(() => before);
      }
      draw();
    });
  };

  const sendTest = async (): Promise<void> => {
    if (!view || view.test === "sending") return;
    problem = null;
    take({ ...view, test: "sending" });
    draw();
    if (options.view) return;
    try {
      take(await api.test(tz));
    } catch (error) {
      problem = words(error, RADIO_TEXT.failed);
      if (view) take({ ...view, test: "none" });
    }
    draw();
  };

  const connect = async (): Promise<void> => {
    if (busy) return;
    busy = RADIO_TEXT.opening;
    failure = null;
    draw();
    try {
      const url = await link.start();
      if (closed) return;
      keepRadioConnect(url);
      away = true;
      go(url);
    } catch (error) {
      busy = null;
      failure = { words: words(error, DISCORD_TEXT.failed), again: () => void load() };
      draw();
    }
  };

  /** Connected: they came for alerts, so these go on, with their test message. */
  const alertsOn = async (): Promise<void> => take(await api.change({ on: true, tz }));

  const showCode = (first: DiscordCode): void => {
    codeWay = openCodeWay({
      api: link,
      first,
      linked: () => void doneByCode(),
      failed: (error) => {
        codeWay = null;
        failure = { words: words(error, DISCORD_TEXT.failed), again: () => void load() };
        draw();
      },
      still: options.view !== undefined,
    });
  };
  const getCode = async (): Promise<void> => {
    if (busy) return;
    busy = CODE_TEXT.making;
    draw();
    try {
      const code = await link.code();
      if (closed) return;
      showCode(code);
    } catch (error) {
      failure = { words: words(error, DISCORD_TEXT.failed), again: () => void load() };
    }
    busy = null;
    draw();
  };
  const doneByCode = async (): Promise<void> => {
    codeWay = null;
    busy = RADIO_TEXT.connecting;
    draw();
    try {
      await alertsOn();
    } catch (error) {
      failure = { words: words(error, RADIO_TEXT.failed), again: () => void load() };
    }
    busy = null;
    draw();
  };

  /** Back without the answer: Back was pressed, or the Discord app finished it in another window. */
  const returned = (): void => {
    if (!away || document.visibilityState !== "visible") return;
    away = false;
    void readDiscordLinked()
      .then((now) => {
        notYet = now === null;
        draw();
      })
      .catch(() => undefined);
    void load();
  };
  window.addEventListener("pageshow", returned);
  document.addEventListener("visibilitychange", returned);

  const finish = async (back: DiscordReturn): Promise<void> => {
    if (back.kind !== "approved") {
      busy = null;
      failure = { words: back.kind === "cancelled" ? DISCORD_TEXT.cancelled : DISCORD_TEXT.failed, again: () => void load() };
      draw();
      return;
    }
    busy = RADIO_TEXT.connecting;
    draw();
    try {
      const { waiting: shiny, discordLink } = await link.finish({ code: back.code, state: back.state });
      setDiscordLink(discordLink);
      if (shiny > 0) discordGoalDone();
      await alertsOn();
    } catch (error) {
      failure = { words: words(error, DISCORD_TEXT.failed), again: () => void load() };
    }
    busy = null;
    draw();
  };

  const say = (className: string, text: string): HTMLElement => el("p", className, text);

  const offer = (): HTMLElement => {
    const withCode = Boolean(options.view ? options.code : discordLink()?.code);
    const first = withCode && isTouchDevice();
    const box = el("div", `radio-offer${withCode ? " radio-offer--two" : ""}`);
    // The tower as the yard draws it in the player's look.
    const picture = el("img", "radio-offer__picture");
    picture.alt = "";
    picture.src = resolveArt(RADIO_TOWER_TYPE, 1, ArtState.DEFAULT)?.top.url ?? "";
    const text = el("div", "radio-offer__words");
    if (notYet) text.append(say("code-way__status", CODE_TEXT.notYet));
    text.append(say("radio-offer__why", RADIO_TEXT.offer), say("radio-offer__what", RADIO_TEXT.offerWhat), say("radio-small", first ? RADIO_TEXT.offerCode : RADIO_TEXT.offerHow));
    const buttons = [button(RADIO_TEXT.connect, `${first ? "btn--ghost" : "btn--primary"} radio-offer__connect`, () => void connect())];
    if (withCode) {
      const code = button(CODE_TEXT.button, "btn--primary radio-offer__code", () => void getCode());
      if (!first) code.className = "discord-link__text radio-offer__code";
      buttons.push(code);
    }
    const row = el("div", "radio-offer__buttons");
    row.append(...(first ? buttons.reverse() : buttons));
    if (first) buttons[1]?.before(say("discord-link__or", CODE_TEXT.or));
    box.append(picture, text, row);
    return box;
  };

  const plain = (text: string, again?: () => void): HTMLElement => {
    const box = el("div", "radio-plain");
    box.append(say("radio-plain__words", text));
    if (again) box.append(button(RADIO_TEXT.again, "btn--primary radio-plain__again", again));
    return box;
  };

  const testButton = (className: string): HTMLButtonElement => button(RADIO_TEXT.test, `${className} radio-test`, () => void sendTest());

  /** The big switch, where alerts go, and what became of the test message. */
  const mainRow = (now: RadioView): HTMLElement => {
    const box = el("section", `radio-main${now.on && !now.paused ? "" : " radio-main--off"}`);
    const line = !now.on
      ? RADIO_TEXT.offNow
      : now.paused
        ? RADIO_TEXT.paused
        : RADIO_TEXT.today(now.sentToday, now.daily);
    const text = el("div", "radio-main__words");
    const about = el("div", "radio-main__about");
    if (now.on) {
      const to = el("span", "radio-main__to", RADIO_TEXT.to(now.discord ?? ""));
      to.title = now.discord ?? "";
      about.append(to);
    }
    about.append(el("span", `radio-main__count${now.on && now.paused ? " radio-main__count--paused" : ""}`, line));
    text.append(el("span", "radio-main__label", RADIO_TEXT.alerts));
    const status = now.test === "sending" ? RADIO_TEXT.sending : now.on && now.test === "lost" && !now.paused ? RADIO_TEXT.lost : now.on && arrived ? RADIO_TEXT.arrived : "";
    if (status) {
      const said = el("span", "radio-main__status", status);
      said.setAttribute("role", "status");
      about.append(said);
    }
    if (problem) {
      const said = el("span", "radio-main__problem", problem);
      said.setAttribute("role", "alert");
      about.append(said);
    }
    box.append(text, switchButton(RADIO_TEXT.alerts, now.on, () => save({ ...now, on: !now.on, ...(!now.on && now.test !== "arrived" && { test: "sending" as const }) }, { on: !now.on })), about);
    return box;
  };

  /** Discord cannot reach the player: why, what to do, and the button that starts it again. */
  const pausedPlate = (why: "blocked" | "left", sending: boolean): HTMLElement => {
    const box = el("section", "radio-paused");
    box.setAttribute("role", "alert");
    const text = el("div", "radio-paused__words");
    text.append(el("strong", "radio-paused__title", RADIO_TEXT.pausedTitle), say("radio-paused__why", RADIO_TEXT[why]));
    const buttons = el("div", "radio-paused__buttons");
    if (why === "left") {
      const join = el("a", "btn btn--ghost radio-paused__join", RADIO_TEXT.join);
      join.href = DISCORD_URL;
      join.target = "_blank";
      join.rel = "noopener noreferrer";
      buttons.append(join);
    }
    const send = testButton("btn--primary");
    send.disabled = sending;
    buttons.append(send);
    box.append(text, buttons);
    return box;
  };

  const kindsList = (now: RadioView): HTMLElement => {
    const list = el("div", "radio-kinds notif-settings__list");
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", RADIO_TEXT.which);
    for (const id of RADIO_KIND_IDS) {
      const { label, icon } = RADIO_KIND_TEXT[id];
      const on = now.kinds[id];
      const row = el("div", `notif-settings__row radio-kind${on ? "" : " notif-settings__row--off"}`);
      row.dataset["kind"] = id;
      row.append(
        gameIcon(icon, { size: 32, decorative: true, className: "notif-settings__icon" }),
        el("span", "notif-settings__label radio-kind__label", label),
        switchButton(label, on, () => save({ ...now, kinds: { ...now.kinds, [id]: !on } }, { kinds: { [id]: !on } })),
      );
      list.append(row);
    }
    return list;
  };

  const dailyBox = (now: RadioView): HTMLElement => {
    const box = el("section", "radio-daily");
    const seg = el("div", "radio-daily__choices");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", RADIO_TEXT.daily);
    for (const choice of now.dailyChoices) {
      const one = button(String(choice), "radio-daily__choice", () => choice !== now.daily && save({ ...now, daily: choice }, { daily: choice }));
      one.setAttribute("role", "radio");
      one.setAttribute("aria-checked", String(choice === now.daily));
      seg.append(one);
    }
    box.append(el("h3", "radio-heading", RADIO_TEXT.daily), seg);
    const kept = now.kept[now.daily];
    if (kept && now.kinds.attacks) box.append(say("radio-small", RADIO_TEXT.kept(kept)));
    return box;
  };

  const quietBox = (now: RadioView): HTMLElement => {
    const { quiet } = now;
    const box = el("section", "radio-quiet");
    const head = el("div", "radio-quiet__head");
    head.append(el("h3", "radio-heading", RADIO_TEXT.quiet), switchButton(RADIO_TEXT.quiet, quiet.on, () => save({ ...now, quiet: { ...quiet, on: !quiet.on } }, { quiet: { ...quiet, on: !quiet.on } })));
    box.append(head);
    if (!quiet.on) {
      box.append(say("radio-small", RADIO_TEXT.quietOff));
      return box;
    }
    const times = el("div", "radio-quiet__times");
    for (const side of ["from", "to"] as const) {
      const field = el("label", "radio-quiet__field", side === "from" ? RADIO_TEXT.from : RADIO_TEXT.until);
      const input = el("input", "field__input radio-quiet__time");
      input.type = "time";
      input.value = clockText(quiet[side]);
      input.addEventListener("change", () => {
        const minute = minuteOf(input.value);
        if (minute === null) input.value = clockText(quiet[side]);
        else if (minute !== quiet[side]) save({ ...now, quiet: { ...quiet, [side]: minute } }, { quiet: { ...quiet, [side]: minute } });
      });
      const well = el("span", "radio-quiet__well");
      well.append(input);
      field.append(well);
      times.append(field);
    }
    box.append(times, say("radio-small", `${RADIO_TEXT.zone(tz)} ${RADIO_TEXT.quietHint}`));
    return box;
  };

  const settings = (now: RadioView): HTMLElement => {
    const box = el("div", "radio-set");
    const choices = el("div", `radio-set__choices${now.on ? "" : " radio-set__choices--locked"}`);
    const which = el("section", "radio-which");
    which.append(el("h3", "radio-heading", RADIO_TEXT.which), kindsList(now));
    const side = el("div", "radio-set__side");
    side.append(dailyBox(now), quietBox(now));
    if (now.on && !now.paused && now.test !== "sending") side.append(testButton(now.test === "lost" ? "btn--primary" : "btn--ghost"));
    choices.append(which, side);
    // Off: the choices are kept and shown, but nothing can be set (owner, 28 Dec 2026).
    if (!now.on) {
      choices.setAttribute("aria-disabled", "true");
      for (const one of choices.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")) one.disabled = true;
    }
    box.append(mainRow(now));
    if (now.on && now.paused) box.append(pausedPlate(now.paused, now.test === "sending"));
    box.append(choices);
    return box;
  };

  /** What had the keyboard, so a redraw gives it back. */
  const focusKey = (): string | null => {
    const at = document.activeElement;
    return at instanceof HTMLElement && popup.element.contains(at) ? (at.getAttribute("aria-label") ?? at.textContent) : null;
  };

  const draw = (): void => {
    if (closed) return;
    const key = focusKey();
    const scroll = popup.element.querySelector(".panel__body")?.scrollTop ?? 0;
    const body = busy
      ? plain(busy)
      : failure
        ? plain(failure.words, failure.again)
        : !view
          ? plain(RADIO_TEXT.loadFailed, () => void load())
          : !view.available
            ? plain(RADIO_TEXT.switchedOff)
            : view.discord === null
              ? (codeWay?.element ?? offer())
              : settings(view);
    popup.element.classList.toggle("radio-window--code", body.matches(".code-way, .radio-offer--two"));
    popup.element.classList.toggle("radio-window--wide", body.classList.contains("radio-set"));
    popup.setContent(body);
    const scroller = popup.element.querySelector(".panel__body");
    if (scroller) scroller.scrollTop = scroll;
    if (!popup.backdrop.isConnected || key === null) return;
    const again = [...popup.element.querySelectorAll<HTMLElement>("button, input, a")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === key);
    if (again) again.focus({ preventScroll: true });
    else popup.focusFirst();
  };

  if (typeof options.code === "object") showCode(options.code);
  draw();
  popup.mount(options.container);
  if (options.back) void finish(options.back);
  else if (!options.view) void load();
  return popup;
};
