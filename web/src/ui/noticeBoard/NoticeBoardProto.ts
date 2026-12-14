import { classicLook } from "@/game/classicLook";
import { championPortrait, monsterPortrait, showPortrait, type Portrait } from "@/game/portraits";
import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { resourceIcon, type ResourceKey } from "@/ui/resourceIcon";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { artUrl } from "../../artUrl";
import "./noticeBoard.css";

/**
 * PROTOTYPE ONLY (branch proto/notice-board, 14 Dec 2026): the Notice Board
 * that will replace the login pop-ups, in three looks for the owner to pick
 * from. Fake data, no server calls, no claims. Opened only with `?nb=a|b|c`
 * (`game/yard/plugins/noticeBoardProto.ts`); never shown to players.
 *
 * - A "cork": a framed cork board, paper posters with push pins, wooden
 *   hanging signs for tabs.
 * - B "yard": a plank board standing in the yard on two posts under a little
 *   roof, painted wooden plaques nailed on, arrow signs on the post for tabs.
 * - C "frame": a close, framed board showing one big poster at a time, with
 *   the tab's other posters as small cards along the ledge.
 */

export type BoardLook = "a" | "b" | "c";
export type BoardTab = "today" | "events" | "news";

export interface BoardOptions {
  readonly look: BoardLook;
  readonly tab?: BoardTab;
  /** The new-player Today: day 1, starter checklist under the claims. */
  readonly newPlayer?: boolean;
  readonly container: HTMLElement;
  readonly onClose?: () => void;
}

const pub = (file: string): string => `${import.meta.env.BASE_URL}${file}`;
const art = (file: string): string => pub(`noticeboard/${file}`);

const picture = (src: Portrait | string, className: string): HTMLImageElement => {
  const image = el("img", className);
  image.alt = "";
  image.decoding = "async";
  if (typeof src === "string") image.src = src;
  else showPortrait(image, src);
  return image;
};

const icon = (name: GameIconName, size: 16 | 24 | 32 = 24): HTMLImageElement =>
  gameIcon(name, { size, decorative: true, className: "nb-icon" });

const res = (key: ResourceKey, amount: string, tone: "" | "lost" | "gain" = ""): HTMLElement => {
  const chip = el("span", `nb-res${tone ? ` nb-res--${tone}` : ""}`);
  chip.append(resourceIcon(key, { decorative: true, tooltip: false }), el("span", "nb-res__n", amount));
  return chip;
};

const button = (label: string, kind: "primary" | "ghost" = "primary", extra?: HTMLElement): HTMLButtonElement => {
  const b = el("button", `btn btn--${kind} nb-btn`);
  b.type = "button";
  if (extra) b.append(extra);
  b.append(el("span", "nb-btn__word", label));
  return b;
};

const bar = (value: number, max: number): HTMLElement => {
  const track = el("span", "nb-bar");
  const fill = el("span", "nb-bar__fill");
  fill.style.width = `${Math.round((value / max) * 100)}%`;
  track.append(fill);
  return track;
};

const newMark = (): HTMLElement => {
  const mark = el("span", "nb-new", "NEW");
  mark.setAttribute("aria-label", "New");
  return mark;
};

/** One poster: a kind for its look, a size for the desktop grid, and its content. */
interface Poster {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly thumb: HTMLElement;
  readonly size?: "wide" | "tall" | "big";
  readonly isNew?: boolean;
  readonly painted?: boolean;
  build(): HTMLElement;
}

const head = (title: string, sub?: string): HTMLElement => {
  const h = el("header", "nb-poster__head");
  h.append(el("h3", "nb-poster__title", title));
  if (sub) h.append(el("p", "nb-poster__sub", sub));
  return h;
};

const thumbOf = (node: HTMLElement): HTMLElement => {
  const t = el("span", "nb-thumb__art");
  t.append(node);
  return t;
};

// ── Today ────────────────────────────────────────────────────────────────

const SHINY_DAYS = [2, 2, 3, 3, 5, 5, 10];

const claimPoster = (today: number): Poster => ({
  id: "claim",
  kind: "claim",
  title: "Daily Shiny",
  size: "wide",
  isNew: true,
  thumb: thumbOf(resourceIcon("shiny", { decorative: true })),
  build: () => {
    const p = el("div", "nb-poster__body");
    const days = el("ol", "nb-days");
    SHINY_DAYS.forEach((shiny, i) => {
      const day = i + 1;
      const state = day < today ? "claimed" : day === today ? "today" : "later";
      const coin = el("li", `nb-day nb-day--${state}${day === 7 ? " nb-day--last" : ""}`);
      coin.append(el("span", "nb-day__n", `Day ${day}`));
      const prize = el("span", "nb-day__prize");
      prize.append(resourceIcon("shiny", { decorative: true }), el("span", "nb-day__shiny", String(shiny)));
      coin.append(prize);
      if (state === "claimed") coin.append(el("span", "nb-day__tick", "✓"));
      days.append(coin);
    });
    const claim = button(`Claim ${SHINY_DAYS[today - 1]}`, "primary", resourceIcon("shiny", { decorative: true }));
    claim.classList.add("nb-btn--big");
    p.append(head("Daily Shiny", `Day ${today} of 7`), days, claim);
    return p;
  },
});

interface FakeQuest {
  readonly picture: Portrait | string;
  readonly name: string;
  readonly have: number;
  readonly need: number;
  readonly reward: number;
}

const questsPoster = (quests: readonly FakeQuest[]): Poster => ({
  id: "quests",
  kind: "quests",
  title: "Daily quests",
  size: "tall",
  thumb: thumbOf(icon("goals", 32)),
  build: () => {
    const p = el("div", "nb-poster__body");
    const list = el("ul", "nb-quests");
    for (const q of quests) {
      const row = el("li", `nb-quest${q.have >= q.need ? " nb-quest--done" : ""}`);
      const pic = el("span", "nb-quest__pic");
      pic.append(picture(q.picture, "nb-quest__img"));
      const words = el("span", "nb-quest__words");
      const progress = el("span", "nb-quest__progress");
      progress.append(bar(Math.min(q.have, q.need), q.need), el("span", "nb-quest__count", `${q.have}/${q.need}`));
      words.append(el("span", "nb-quest__name", q.name), progress);
      const reward = q.have >= q.need ? button("Claim", "primary", resourceIcon("shiny", { decorative: true })) : res("shiny", `+${q.reward}`);
      reward.classList.add("nb-quest__reward");
      row.append(pic, words, reward);
      list.append(row);
    }
    const bonus = el("div", "nb-quests__bonus");
    const chest = picture(artUrl("/assets/popups/loot.png"), "nb-quests__chest");
    bonus.append(chest, el("span", "nb-quests__bonus-words", "All 3"), res("shiny", "+5"));
    const all = button("All quests", "ghost");
    all.classList.add("nb-quests__all");
    p.append(head("Daily quests", "1 of 3 done"), list, bonus, all);
    return p;
  },
});

const awayPoster = (): Poster => ({
  id: "away",
  kind: "away",
  title: "While you were away",
  thumb: thumbOf(icon("swords", 32)),
  build: () => {
    const p = el("div", "nb-poster__body");
    const list = el("ul", "nb-away");
    const attack = (critter: string, name: string, damage: number, loot: [ResourceKey, string][]): HTMLElement => {
      const row = el("li", "nb-away__row nb-away__row--attack");
      const who = el("span", "nb-away__who");
      who.append(picture(pub(`avatars/${critter}-64.webp`), "nb-away__avatar"), icon("swords", 16));
      const what = el("span", "nb-away__what");
      what.append(el("span", "nb-away__name", name));
      const lost = el("span", "nb-away__loot");
      for (const [key, amount] of loot) lost.append(res(key, `−${amount}`, "lost"));
      what.append(lost);
      const dmg = el("span", "nb-away__damage");
      dmg.append(icon("yarddamage", 16), el("span", "", `${damage}%`));
      row.append(who, what, dmg);
      return row;
    };
    list.append(
      attack("frog", "Grumblefist", 34, [["r1", "4.2k"], ["r2", "3.1k"]]),
      attack("mole", "MiraTheBold", 12, [["r3", "1.8k"]]),
    );
    const built = el("li", "nb-away__row nb-away__row--built");
    const pic = el("span", "nb-away__who");
    pic.append(picture(buildPictureUrl(1), "nb-away__building"));
    const what = el("span", "nb-away__what");
    const lv = el("span", "nb-away__lv");
    lv.append(icon("levelup", 16), el("span", "", "Level 4"));
    what.append(el("span", "nb-away__name", "Twig Snapper"), lv);
    built.append(pic, what, el("span", "nb-away__tick", "✓"));
    list.append(built);
    p.append(head("While you were away", "8 hours"), list);
    return p;
  },
});

const unlockPoster = (): Poster => ({
  id: "korath",
  kind: "unlock",
  title: "Korath unlocked!",
  isNew: true,
  thumb: thumbOf(picture(championPortrait("G4", 3, "icon"), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body");
    const stage = el("div", "nb-unlock__stage");
    stage.append(el("span", "nb-unlock__rays"), picture(championPortrait("G4", 3, "card"), "nb-unlock__img"));
    const go = button("Go to the Cage");
    p.append(stage, head("Korath unlocked!", "A new champion"), go);
    return p;
  },
});

const starterPoster = (): Poster => ({
  id: "starter",
  kind: "starter",
  title: "Getting started",
  size: "wide",
  thumb: thumbOf(icon("goals", 32)),
  build: () => {
    const p = el("div", "nb-poster__body");
    const list = el("ul", "nb-starter");
    const item = (pic: string, name: string, done: boolean, iconName?: GameIconName): HTMLElement => {
      const row = el("li", `nb-starter__row${done ? " nb-starter__row--done" : ""}`);
      const box = el("span", "nb-starter__pic");
      box.append(iconName ? icon(iconName, 32) : picture(pic, "nb-starter__img"));
      row.append(box, el("span", "nb-starter__name", name), el("span", "nb-starter__check", done ? "✓" : ""));
      return row;
    };
    list.append(
      item(buildPictureUrl(14), "Town Hall 2", true),
      item(buildPictureUrl(13), "Build a Hatchery", false),
      item(artUrl("/assets/popups/tribe_kozu.v2.png"), "Flatten a tribe", false),
      item("", "Join the Discord", false, "friends"),
    );
    const prize = el("div", "nb-quests__bonus");
    prize.append(picture(artUrl("/assets/popups/loot.png"), "nb-quests__chest"), el("span", "nb-quests__bonus-words", "All 4"), res("shiny", "+10"));
    p.append(head("Getting started", "1 of 4"), list, prize);
    return p;
  },
});

// ── Events ───────────────────────────────────────────────────────────────

const brukPoster = (): Poster => ({
  id: "bruk",
  kind: "bruk",
  title: "Brukkarg War",
  size: "big",
  isNew: true,
  painted: true,
  thumb: thumbOf(picture(brukkargPicture(), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body nb-painted");
    const img = picture(art(`poster-brukkarg-${classicLook() ? "classic" : "modern"}.webp`), "nb-painted__img");
    const title = el("h3", "nb-painted__title");
    title.append(el("span", "nb-painted__line1", "Brukkarg"), el("span", "nb-painted__line2", "War"));
    const foot = el("div", "nb-painted__foot");
    const waves = el("div", "nb-bruk__waves");
    waves.append(icon("swords", 16), el("span", "nb-bruk__wave", "Wave 7/25"), bar(7, 25));
    const yards = el("div", "nb-bruk__yards");
    for (let i = 0; i < 5; i += 1) {
      const y = el("span", `nb-bruk__yard${i === 0 ? " nb-bruk__yard--open" : ""}`);
      yards.append(y);
    }
    const time = el("span", "nb-time");
    time.append(icon("time", 16), el("span", "", "6d 4h"));
    const row = el("div", "nb-painted__row");
    row.append(yards, time);
    foot.append(waves, row, button("Fight the next wave"));
    p.append(img, title, foot);
    return p;
  },
});

const weekendPoster = (): Poster => ({
  id: "weekend",
  kind: "weekend",
  title: "Builders' Weekend",
  isNew: true,
  thumb: thumbOf(icon("levelup", 32)),
  build: () => {
    const p = el("div", "nb-poster__body");
    const stamp = el("div", "nb-weekend__stamp");
    stamp.append(picture(artUrl("/assets/popups/build.v2.png"), "nb-weekend__img"), el("span", "nb-weekend__pct", "−30%"));
    const what = el("p", "nb-weekend__what");
    what.append(icon("time", 16), el("span", "", "Upgrade time"));
    const time = el("span", "nb-time");
    time.append(icon("time", 16), el("span", "", "Ends in 1d 6h"));
    p.append(head("Builders' Weekend"), stamp, what, time);
    return p;
  },
});

const rookiePoster = (): Poster => ({
  id: "rookie",
  kind: "rookie",
  title: "Rookie Pass",
  thumb: thumbOf(picture(monsterPortrait("C2", "icon"), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body");
    const track = el("ol", "nb-pass");
    const steps: [string, HTMLElement][] = [
      ["done", res("shiny", "5")],
      ["done", res("r1", "10k")],
      ["ready", picture(monsterPortrait("C2", "icon"), "nb-pass__img")],
      ["later", res("shiny", "10")],
      ["later", picture(monsterPortrait("C5", "icon"), "nb-pass__img")],
      ["later", picture(artUrl("/assets/popups/loot.png"), "nb-pass__img")],
    ];
    steps.forEach(([state, node], i) => {
      const s = el("li", `nb-pass__step nb-pass__step--${state}`);
      s.append(el("span", "nb-pass__n", String(i + 1)), node);
      track.append(s);
    });
    const progress = el("div", "nb-pass__progress");
    progress.append(bar(3, 6), el("span", "nb-quest__count", "3/6"));
    p.append(head("Rookie Pass", "Free for your first 14 days"), track, progress, button("Claim"));
    return p;
  },
});

const comingPoster = (): Poster => ({
  id: "coming",
  kind: "coming",
  title: "Coming up",
  size: "wide",
  thumb: thumbOf(picture(pub("events/monster-madness-logo.png"), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body");
    const banner = picture(pub("events/monster-madness-banner.jpg"), "nb-coming__img");
    const time = el("span", "nb-time");
    time.append(icon("time", 16), el("span", "", "Starts in 3d 4h"));
    p.append(head("Coming up", "Monster Madness"), banner, time, el("span", "nb-coming__stamp", "Soon"));
    return p;
  },
});

// ── News ─────────────────────────────────────────────────────────────────

const whatsNewPoster = (): Poster => ({
  id: "whatsnew",
  kind: "whatsnew",
  title: "What's new · 11.7",
  size: "big",
  isNew: true,
  thumb: thumbOf(picture(pub("whats-new/beta11-moloch.webp"), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body");
    const mast = el("div", "nb-paper__mast");
    mast.append(el("span", "nb-paper__name", "The Backyard Bugle"), el("span", "nb-paper__issue", "Beta 11.7"));
    const lead = el("figure", "nb-paper__lead");
    lead.append(picture(pub("whats-new/beta11-moloch.webp"), "nb-paper__photo"), el("figcaption", "nb-paper__headline", "Moloch raids the Inferno"));
    const more = el("div", "nb-paper__more");
    for (const [file, words] of [
      ["beta11-yard", "Your yard comes alive"],
      ["beta11-daydream", "Daydream"],
      ["beta11-map", "Map Room 2 filters"],
    ] as const) {
      const f = el("figure", "nb-paper__small");
      f.append(picture(pub(`whats-new/${file}.webp`), "nb-paper__photo"), el("figcaption", "nb-paper__caption", words));
      more.append(f);
    }
    p.append(mast, lead, more, button("Read all 7", "ghost"));
    return p;
  },
});

const giftPoster = (): Poster => ({
  id: "gift",
  kind: "gift",
  title: "A gift from the team",
  isNew: true,
  thumb: thumbOf(icon("gift", 32)),
  build: () => {
    const p = el("div", "nb-poster__body");
    const giftBox = el("div", "nb-gift__box");
    giftBox.append(icon("gift", 32), res("shiny", "25"));
    p.append(
      head("Sorry for the hiccup!", "From the BYMR team"),
      el("p", "nb-gift__text", "The server was down for an hour on Friday. Here is a little thank-you for waiting."),
      giftBox,
      button("Claim gift"),
      el("span", "nb-gift__seal"),
    );
    return p;
  },
});

const olderPoster = (): Poster => ({
  id: "older",
  kind: "older",
  title: "Beta 11",
  thumb: thumbOf(picture(pub("whats-new/beta11-alliance.webp"), "nb-thumb__img")),
  build: () => {
    const p = el("div", "nb-poster__body");
    p.append(head("Beta 11", "12 Dec"), picture(pub("whats-new/beta11-repair.webp"), "nb-older__img"), el("p", "nb-older__line", "Call the repairman!"));
    return p;
  },
});

// ── The board ─────────────────────────────────────────────────────────────

const TABS: readonly { readonly id: BoardTab; readonly label: string; readonly icon: GameIconName }[] = [
  { id: "today", label: "Today", icon: "goals" },
  { id: "events", label: "Events", icon: "event" },
  { id: "news", label: "News", icon: "mail" },
];

const postersFor = (tab: BoardTab, newPlayer: boolean): Poster[] => {
  if (tab === "events") return [brukPoster(), weekendPoster(), rookiePoster(), comingPoster()];
  if (tab === "news") return [whatsNewPoster(), giftPoster(), olderPoster()];
  const quests: FakeQuest[] = newPlayer
    ? [
        { picture: monsterPortrait("C1", "icon"), name: "Hatch 5 Pokeys", have: 5, need: 5, reward: 1 },
        { picture: artUrl("/assets/popups/gatherer.v2.png"), name: "Upgrade a Twig Snapper", have: 0, need: 1, reward: 1 },
        { picture: artUrl("/assets/popups/goldmushroom.png"), name: "Pick 3 mushrooms", have: 1, need: 3, reward: 1 },
      ]
    : [
        { picture: monsterPortrait("C2", "icon"), name: "Hatch 10 Octo-Oozes", have: 10, need: 10, reward: 2 },
        { picture: { src: artUrl("/assets/popups/tribe_kozu.v2.png"), fallback: null }, name: "Flatten a Kozu tribe", have: 0, need: 1, reward: 2 },
        { picture: artUrl("/assets/popups/helpinghand.png"), name: "Help 5 friends", have: 3, need: 5, reward: 1 },
      ];
  if (newPlayer) return [claimPoster(1), questsPoster(quests), starterPoster()];
  return [claimPoster(3), questsPoster(quests), awayPoster(), unlockPoster()];
};

const NEW_TABS: Readonly<Record<BoardTab, number>> = { today: 2, events: 2, news: 2 };

export class NoticeBoardProto {
  readonly element: HTMLElement;
  private readonly options: BoardOptions;
  private tab: BoardTab;
  private readonly track: HTMLElement;
  private readonly dots: HTMLElement;
  private readonly thumbs: HTMLElement;
  private readonly tabButtons = new Map<BoardTab, HTMLButtonElement>();
  private posters: Poster[] = [];

  constructor(options: BoardOptions) {
    this.options = options;
    this.tab = options.tab ?? "today";
    const look = options.look;
    const root = el("div", `nb nb--${look} nb--${classicLook() ? "classic" : "modern"}${isPhoneLayout() ? " nb--phone" : ""}`);
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Notice Board");
    root.style.setProperty("--nb-cork", `url("${art(`cork-${classicLook() ? "classic" : "modern"}.webp`)}")`);
    root.style.setProperty("--nb-frame", `url("${art(`frame-${classicLook() ? "classic" : "modern"}.webp`)}")`);
    root.style.setProperty("--nb-planks", `url("${art(`planks-${classicLook() ? "classic" : "modern"}.webp`)}")`);
    root.style.setProperty("--nb-paper", `url("${art(`paper-${classicLook() ? "classic" : "modern"}.webp`)}")`);
    root.style.setProperty("--nb-felt", `url("${art(`felt-${classicLook() ? "classic" : "modern"}.webp`)}")`);
    this.element = root;

    const scrim = el("div", "nb__scrim");
    scrim.addEventListener("click", () => this.close());
    const board = el("div", "nb__board");
    if (look === "b") board.append(el("div", "nb__roof"), el("div", "nb__post nb__post--l"), el("div", "nb__post nb__post--r"));

    const tabs = el("div", "nb__tabs");
    tabs.setAttribute("role", "tablist");
    for (const t of TABS) {
      const b = el("button", "nb__tab");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.append(gameIcon(t.icon, { size: 24, decorative: true, className: "nb__tab-icon" }), el("span", "nb__tab-word", t.label));
      const count = NEW_TABS[t.id];
      if (count > 0) b.append(el("span", "nb__tab-new", String(count)));
      b.addEventListener("click", () => this.show(t.id));
      this.tabButtons.set(t.id, b);
      tabs.append(b);
    }
    const close = el("button", "nb__close");
    close.type = "button";
    close.setAttribute("aria-label", "Close the Notice Board");
    close.textContent = "✕";
    close.addEventListener("click", () => this.close());

    const title = el("div", "nb__title");
    title.append(el("span", "nb__title-word", "Notice Board"));

    const surface = el("div", "nb__surface");
    this.track = el("div", "nb__track");
    this.dots = el("div", "nb__dots");
    this.thumbs = el("div", "nb__thumbs");
    const prev = el("button", "nb__arrow nb__arrow--prev", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "Previous poster");
    prev.addEventListener("click", () => this.step(-1));
    const next = el("button", "nb__arrow nb__arrow--next", "›");
    next.type = "button";
    next.setAttribute("aria-label", "Next poster");
    next.addEventListener("click", () => this.step(1));
    surface.append(this.track, prev, next);
    this.track.addEventListener("scroll", () => this.markDot(), { passive: true });

    board.append(title, tabs, close, surface, this.dots, this.thumbs);
    root.append(scrim, board);
    this.show(this.tab);
    options.container.append(root);
    requestAnimationFrame(() => root.classList.add("nb--in"));
  }

  show(tab: BoardTab): void {
    this.tab = tab;
    for (const [id, b] of this.tabButtons) {
      b.setAttribute("aria-selected", String(id === tab));
      b.classList.toggle("nb__tab--on", id === tab);
    }
    this.element.dataset["tab"] = tab;
    this.posters = postersFor(tab, this.options.newPlayer === true);
    this.track.replaceChildren(
      ...this.posters.map((poster, i) => {
        const slot = el("div", `nb__slot nb__slot--${poster.id}${poster.size ? ` nb__slot--${poster.size}` : ""}`);
        const card = el("article", `nb-poster nb-poster--${poster.kind}${poster.painted ? " nb-poster--painted" : ""}`);
        card.style.setProperty("--nb-tilt", `${[-1.6, 1.2, -0.8, 1.8, -1.2][i % 5]}deg`);
        card.append(el("span", "nb-pin nb-pin--l"), el("span", "nb-pin nb-pin--r"), poster.build());
        if (poster.isNew) card.append(newMark());
        slot.append(card);
        return slot;
      }),
    );
    this.dots.replaceChildren(...this.posters.map(() => el("span", "nb__dot")));
    this.thumbs.replaceChildren(
      ...this.posters.map((poster, i) => {
        const t = el("button", "nb-thumb");
        t.type = "button";
        t.append(poster.thumb.cloneNode(true), el("span", "nb-thumb__word", poster.title));
        if (poster.isNew) t.append(el("span", "nb-thumb__new"));
        t.addEventListener("click", () => this.goTo(i));
        return t;
      }),
    );
    this.track.scrollLeft = 0;
    this.markDot();
  }

  /** Where the track is, 0 for the first poster. */
  private index(): number {
    const w = this.track.clientWidth || 1;
    const slot = this.track.firstElementChild as HTMLElement | null;
    const step = slot ? slot.offsetWidth + parseFloat(getComputedStyle(this.track).columnGap || "0") : w;
    return Math.round(this.track.scrollLeft / (step || w));
  }

  private markDot(): void {
    const at = this.index();
    [...this.dots.children].forEach((d, i) => d.classList.toggle("nb__dot--on", i === at));
    [...this.thumbs.children].forEach((d, i) => d.classList.toggle("nb-thumb--on", i === at));
    [...this.track.children].forEach((d, i) => d.classList.toggle("nb__slot--on", i === at));
  }

  goTo(i: number): void {
    const slot = this.track.children[i] as HTMLElement | undefined;
    if (!slot) return;
    this.track.scrollTo({ left: slot.offsetLeft - this.track.offsetLeft - (this.track.clientWidth - slot.offsetWidth) / 2, behavior: "smooth" });
  }

  step(by: number): void {
    this.goTo(Math.max(0, Math.min(this.posters.length - 1, this.index() + by)));
  }

  /** For the pictures: the track stopped part way between two posters, as a finger drags it. */
  midSwipe(fraction: number): void {
    this.track.classList.add("nb__track--free");
    const slot = this.track.firstElementChild as HTMLElement | null;
    const step = slot ? slot.offsetWidth + parseFloat(getComputedStyle(this.track).columnGap || "0") : this.track.clientWidth;
    this.track.scrollLeft = step * fraction;
    this.markDot();
  }

  close(): void {
    this.element.remove();
    this.options.onClose?.();
  }
}

export const openNoticeBoard = (options: BoardOptions): NoticeBoardProto => new NoticeBoardProto(options);
