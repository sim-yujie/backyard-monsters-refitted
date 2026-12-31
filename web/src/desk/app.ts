import "./desk.css";
import { restoreStoredSession } from "@/api/auth";
import { SESSION_STORAGE_KEY } from "@/config";
import { adoptNewerSignIn, failureKind, fetchMe } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { showNotFound } from "../admin/notFound";
import { applyTheme, readTheme } from "../admin/theme";
import { mintTicket, type PlayerPic } from "./calls";
import { AllianceCase } from "./allianceCase";
import { ChatCase } from "./chatCase";
import { countWords, OpenCases } from "./feeds";
import type { Desk, Screen, Topics } from "./frame";
import { IdeaCase } from "./ideaCase";
import { LiveLine, type LiveState, type Topic } from "./live";
import { btn, errorBox, ic, opening, Region, type IconName } from "./parts";
import { MoreScreen } from "./more/menu";
import { makePage } from "./more/index";
import { CasesScreen, NowScreen, PlayersScreen, type Lately } from "./places";
import { PhotoCase } from "./photoCase";
import { PlayerScreen } from "./player";
import { ReportCase } from "./reportCase";
import { caseHash, casesHash, readRoute, sectionOf, type Route, type Section } from "./route";
import { PlayerSearch } from "./search";
import { TicketCase } from "./ticketCase";

/**
 * The owner's dashboard at /desk (docs/design/new-dashboard.md); the older one
 * at /admin stays for one more release. It has no refresh button:
 * the live line says what changed, and what is on screen reads itself again.
 */

const NAV: readonly (readonly [Section, string, string, IconName])[] = [
  ["now", "Now", "#/now", "now"],
  ["cases", "Cases", "#/cases", "cases"],
  ["ideas", "Suggestions", casesHash("ideas"), "idea"],
  ["players", "Players", "#/players", "players"],
  ["more", "More", "#/more", "more"],
];
const LATELY_KEY = "bymr-desk-lately";
/** A blink of the line is not worth a banner. */
const BANNER_AFTER_MS = 3_000;

const LIVE_WORDS: Readonly<Record<LiveState, string>> = { connecting: "Connecting", live: "Connected", lost: "Not connected", off: "Not connected", out: "Signed out" };

const deviceDark = (): MediaQueryList | undefined => window.matchMedia?.("(prefers-color-scheme: dark)");
const isDark = (): boolean => {
  const choice = readTheme();
  return choice === "auto" ? (deviceDark()?.matches ?? false) : choice === "dark";
};
/** The page always says which colours it uses, also when it follows the device: so desk.css holds the dark ones once. Nothing is saved. */
const showTheme = (): void => applyTheme(isDark() ? "dark" : "light", false);

const lately = (): Lately[] => {
  try {
    const list = JSON.parse(sessionStorage.getItem(LATELY_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((one): one is Lately => Number.isInteger(one?.userid) && typeof one?.username === "string") : [];
  } catch {
    return [];
  }
};

export class DeskApp implements Desk {
  readonly open: OpenCases;
  readonly drafts = new Map<string, string>();
  readonly live: LiveLine;
  private screen: Screen | null = null;
  private state: LiveState = "connecting";
  private bannerTimer = 0;
  private banner = false;
  private hiddenChanges: Set<Topic> | null = null;
  private readonly place = h("div", { class: "place" });
  private readonly nav = new Region(h("nav", { class: "nav", attrs: { "aria-label": "Places" } }));
  private readonly conn = new Region(h("div", { attrs: { role: "status" } }));
  private readonly dot = h("span", { class: "livedot off" }, "Connecting");
  private readonly toast = h("div", { attrs: { id: "toast", role: "status", "aria-live": "polite" } });
  private toastTimer = 0;
  private readonly alarm = new Region(h("div", { class: "alarm", attrs: { "aria-live": "assertive" } }));
  private readonly pic = h("dialog", { attrs: { id: "pic", "aria-label": "Picture" } });
  private readonly search = new PlayerSearch("Player or page", true);
  private readonly themeButton = h("button", { class: "iconbtn", attrs: { type: "button" }, onClick: () => this.turnTheme() }, ic("moon", 20));
  /** Critical cases the owner has seen in the list, so a new one stands out. */
  private knownCriticals: Set<string> | null = null;
  private freshCritical: string | null = null;
  private route: Route = { place: "now" };
  private readonly scrolls = new Map<string, number>();
  private hash = "";

  constructor() {
    this.open = new OpenCases(() => this.casesChanged());
    this.live = new LiveLine({ ticket: mintTicket, onChange: (topics) => this.changed(topics), onState: (state) => this.setLive(state) });
  }

  start(): void {
    document.title = "BYMR dashboard";
    document.body.className = "desk";
    document.body.replaceChildren(
      h("a", { class: "skip", attrs: { href: "#place" } }, "Skip to the page"),
      h(
        "header",
        { class: "top" },
        h(
          "div",
          { class: "in" },
          h("a", { class: "brand", attrs: { href: "#/now" } }, h("img", { attrs: { src: "/icon-192.png", alt: "" } }), h("span", {}, "Backyard Monsters")),
          this.nav.element,
          this.search.element,
          this.dot,
          this.themeButton,
        ),
      ),
      this.conn.element,
      this.place,
      this.alarm.element,
      this.toast,
      this.pic,
    );
    document.querySelector(".skip")!.addEventListener("click", (event) => {
      event.preventDefault();
      this.focusPage();
    });
    this.pic.addEventListener("close", () => this.pic.replaceChildren());
    // Beside the picture is outside it: the window has no more to press there.
    this.pic.addEventListener("click", (event) => {
      if (event.target === this.pic) this.pic.close();
    });
    this.wordTheme();
    deviceDark()?.addEventListener?.("change", () => {
      showTheme();
      this.wordTheme();
    });
    window.addEventListener("hashchange", () => this.goTo(true));
    document.addEventListener("keydown", (event) => this.key(event));
    window.addEventListener("online", () => this.live.again());
    window.addEventListener("offline", () => this.live.check());
    document.addEventListener("visibilitychange", () => this.seen());
    window.addEventListener("beforeunload", (event) => {
      if (this.hasDrafts()) event.preventDefault();
    });
    window.addEventListener("storage", (event) => {
      if (event.key !== SESSION_STORAGE_KEY && event.key !== null) return;
      if (restoreStoredSession() === null) return this.signedOut();
      adoptNewerSignIn();
      this.live.again();
    });
    this.goTo(false);
    void this.open.refresh("all");
    this.live.start();
  }

  /* ── What the screens use ── */

  say(words: string): void {
    this.toast.textContent = words;
    this.toast.classList.add("on");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove("on"), 4_200);
  }

  go(hash: string): void {
    location.hash = hash;
  }

  picture(src: string, alt: string): void {
    this.pic.replaceChildren(h("form", { attrs: { method: "dialog" } }, btn("Close", null, { submit: true })), h("div", { class: "pic-scroll" }, h("img", { attrs: { src, alt, title: "Press to see it at full size" }, onClick: (event: Event) => (event.currentTarget as HTMLElement).classList.toggle("full") })));
    if (!this.pic.open) this.pic.showModal();
  }

  opened(userid: number, username: string, picture?: PlayerPic): void {
    // The screen knows its player now: hear that player's own actions too.
    queueMicrotask(() => this.live.look(this.screen?.look?.() ?? 0));
    const list = lately();
    const known = picture ?? list.find((one) => one.userid === userid)?.picture;
    if (list[0]?.userid === userid && list[0].username === username && JSON.stringify(list[0].picture) === JSON.stringify(known)) return;
    try {
      sessionStorage.setItem(LATELY_KEY, JSON.stringify([{ userid, username, ...(known && { picture: known }) }, ...list.filter((one) => one.userid !== userid)].slice(0, 12)));
    } catch {
      // Blocked storage: the list is only a shortcut.
    }
  }

  /* ── Live updates ── */

  private changed(topics: ReadonlySet<Topic>): void {
    // A page nobody looks at reads nothing until it is looked at again.
    if (document.visibilityState === "hidden") {
      this.hiddenChanges = new Set([...(this.hiddenChanges ?? []), ...topics]);
      return;
    }
    this.readAgain(topics);
  }

  private readAgain(topics: Topics): void {
    void this.open.refresh(topics);
    void this.screen?.refresh(topics);
  }

  private seen(): void {
    if (document.visibilityState !== "visible") return;
    this.live.check();
    const missed = this.hiddenChanges;
    this.hiddenChanges = null;
    if (missed) this.readAgain(missed);
    this.screen?.seen?.();
    this.casesChanged();
  }

  private setLive(state: LiveState): void {
    const was = this.state;
    this.state = state;
    this.dot.textContent = LIVE_WORDS[state];
    this.dot.classList.toggle("off", state !== "live");
    window.clearTimeout(this.bannerTimer);
    if (state === "live") {
      if (this.banner) this.say("Connected again. Everything is up to date.");
      this.showBanner(false);
      // Whatever happened while the line was down was not told: read it all.
      this.hiddenChanges = null;
      this.readAgain("all");
    } else if (state === "lost" && !this.banner) this.bannerTimer = window.setTimeout(() => this.showBanner(true), was === "connecting" ? 0 : BANNER_AFTER_MS);
    else this.showBanner(true);
  }

  private showBanner(on: boolean): void {
    this.banner = on;
    this.conn.show(on ? this.state : null, (): Child[] => {
      if (!on) return [];
      const again = btn("Try now", () => this.live.again(), { look: "small", key: "try-now" });
      const words: Child[] =
        this.state === "out"
          ? [h("strong", {}, "You are signed out here."), " The sign-in ended, or the game was opened somewhere else. Open the game in this browser, then press Try now. What you typed is kept."]
          : this.state === "off"
            ? [h("strong", {}, "Not live."), " This server has no live updates, so this page only shows how things were when it was opened."]
            : [h("strong", {}, "Connection lost."), " It tries again by itself. This page may be out of date until then. What you typed is kept."];
      return [h("div", { class: "conn" }, ic("warn", 16), h("span", {}, ...words), again)];
    });
  }

  /** Signed out in this browser: nothing about players stays on the screen. */
  private signedOut(): void {
    this.live.stop();
    this.open.stop();
    this.screen?.leave?.();
    this.drafts.clear();
    try {
      sessionStorage.removeItem(LATELY_KEY);
    } catch {
      // Blocked storage: nothing was kept.
    }
    showNotFound();
  }

  private casesChanged(): void {
    const { release } = this.open;
    if (release) {
      const now = new Map(this.open.criticals().map((row) => [row.key, row.title]));
      const fresh = this.knownCriticals && [...now.keys()].find((key) => !this.knownCriticals!.has(key));
      this.knownCriticals = new Set(now.keys());
      if (fresh) this.freshCritical = fresh;
      if (this.freshCritical && (!now.has(this.freshCritical) || this.route.place === "now" || this.isOpen(this.freshCritical))) this.freshCritical = null;
    }
    this.drawNav({ cases: this.open.ready ? countWords(this.open.waiting) : null, ideas: this.open.ideas.state === "new" ? null : countWords([this.open.ideas]) });
    this.drawAlarm();
    this.screen?.casesChanged?.();
  }

  private isOpen(key: string): boolean {
    return this.route.place === "case" && `${this.route.kind}-${this.route.id}` === key;
  }

  private drawAlarm(): void {
    const key = this.freshCritical;
    this.alarm.show(key, () =>
      key
        ? [
            btn("New critical case. Open it", () => {
              this.freshCritical = null;
              this.drawAlarm();
              this.go(caseHash(key));
            }, { look: "pill crit", icon: "warn", key: "fresh" }),
          ]
        : [],
    );
  }

  private drawNav(counts: Partial<Record<Section, string | null>>): void {
    const at = sectionOf(this.route);
    this.nav.show([at, counts], () =>
      NAV.map(([id, words, href, icon]) => {
        const count = counts[id];
        return h(
          "a",
          { attrs: { href, "data-key": `nav-${id}`, ...(at === id ? { "aria-current": "page" } : {}) } },
          ic(icon, 20),
          h("span", {}, words),
          count && count !== "0" ? h("b", { class: "count" }, count, h("span", { class: "sr" }, " open")) : null,
        );
      }),
    );
  }

  /* ── Places ── */

  private goTo(focus: boolean): void {
    if (this.pic.open) this.pic.close();
    if (this.screen) this.scrolls.set(this.hash, window.scrollY);
    this.hash = location.hash;
    this.route = readRoute(location.hash, location.search);
    this.screen?.leave?.();
    this.search.clear();
    const screen = this.make(this.route);
    this.screen = screen;
    opening();
    this.place.replaceChildren(screen.element);
    window.scrollTo(0, this.route.place === "case" ? 0 : (this.scrolls.get(this.hash) ?? 0));
    document.title = `${screen.title} · BYMR dashboard`;
    this.live.look(screen.look?.() ?? 0);
    this.casesChanged();
    if (focus) this.focusPage();
  }

  /** For a screen reader and the keyboard: the new page starts at its top. */
  private focusPage(): void {
    const main = this.place.querySelector("main");
    main?.setAttribute("tabindex", "-1");
    main?.focus({ preventScroll: true });
  }

  private make(route: Route): Screen {
    switch (route.place) {
      case "now":
        return new NowScreen(this);
      case "cases":
        return new CasesScreen(this, route.show, route.q);
      case "players":
        return new PlayersScreen(lately());
      case "more":
        return route.page ? makePage(this, route.page, route.id, route.params) : new MoreScreen();
      case "player":
        return new PlayerScreen(this, route.id);
      case "case":
        switch (route.kind) {
          case "report":
            return new ReportCase(this, Number(route.id));
          case "ticket":
            return new TicketCase(this, route.id);
          case "chat":
            return new ChatCase(this, Number(route.id));
          case "photo":
            return new PhotoCase(this, Number(route.id));
          case "alliance":
            return new AllianceCase(this, Number(route.id));
          case "idea":
            return new IdeaCase(this, route.id);
        }
    }
  }

  private key(event: KeyboardEvent): void {
    const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
    if (typing || event.ctrlKey || event.metaKey || event.altKey || this.pic.open) return;
    if (event.key === "/") {
      event.preventDefault();
      this.search.input.focus();
    }
    if (event.key === "j" || event.key === "k") (this.screen as { step?: (by: number) => void } | null)?.step?.(event.key === "j" ? 1 : -1);
  }

  private hasDrafts(): boolean {
    return [...this.drafts].some(([key, text]) => !key.endsWith(":copied") && text.trim() !== "");
  }

  private turnTheme(): void {
    applyTheme(isDark() ? "light" : "dark");
    this.wordTheme();
  }

  private wordTheme(): void {
    this.themeButton.replaceChildren(ic(isDark() ? "sun" : "moon", 20));
    this.themeButton.setAttribute("aria-label", isDark() ? "Use light colours" : "Use dark colours");
  }
}

/** Only the owner gets past here: anyone else sees what any unknown address shows. */
export const boot = async (): Promise<DeskApp | null> => {
  showTheme();
  if (!restoreStoredSession()) {
    showNotFound();
    return null;
  }
  try {
    await fetchMe();
  } catch (err) {
    if (failureKind(err) === "signedOut") showNotFound();
    else document.body.replaceChildren(h("main", { class: "col" }, errorBox("The server could not be reached.", () => void boot())));
    return null;
  }
  const app = new DeskApp();
  app.start();
  return app;
};

