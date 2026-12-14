import type { AwayAttack, AwayBuild, UnlockView } from "@/api/noticeBoard";
import type { EventReward } from "@/api/events";
import type { QuestView, QuestsView } from "@/api/quests";
import { avatarOf } from "@/game/avatars";
import { boardLink, starterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import type { StarterChecklistStatus } from "@/api/events";
import { CHECKLIST_TITLE, starterChecklistCard } from "@/ui/events/starterChecklist";
import { korathStep, korathStepText, type KorathStep } from "@/game/inferno/korathNotice";
import { pictureFor, playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { championPortrait } from "@/game/portraits";
import { loginDays, questPicture, questTitle, utcDayOf } from "@/game/quests/questsModel";
import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { CHAMPION_CAGE_TYPE, CHAMPION_CHAMBER_TYPE } from "@/game/yard/championModel";
import { typeName } from "@/game/yard/planner/summary";
import { el } from "@/ui/dom";
import { formatCompact } from "@/ui/format";
import { resourceIcon } from "@/ui/resourceIcon";
import { artUrl } from "../../artUrl";
import { registerBoardTab, type BoardContext, type BoardTab, type PosterSpec } from "./contract";
import {
  posterBody,
  posterButton,
  posterHead,
  posterIcon,
  posterPicture,
  progressBar,
  refusalLine,
  resourceChip,
  tick,
} from "./poster";

/**
 * The board's Today tab (owner, 14 Dec 2026), top to bottom: the daily Shiny
 * claim (2, 2, 3, 3, 5, 5, 10), today's three daily quests with Claim and
 * "All quests", the starter checklist's slot (new players), "While you were
 * away", and an unlock poster for each unlock not yet seen (Korath first).
 * Pictures before words: coins for the days, the quest's own picture, the
 * attacker's critter and the building's picture, Korath himself.
 *
 * It takes over the daily login card's pop-up and "Korath unlocked".
 */

/** The claim being sent, as `ctx.claiming()` names it. */
export const LOGIN_CLAIM = "login";
export const questClaimKey = (slot: number): string => `daily:${slot}`;
export const BONUS_CLAIM = "bonus:daily";

/** The last refusal a Today poster got, by claim key, until the next claim. */
const refusals = new Map<string, string>();

const claim = async (ctx: BoardContext, key: string, send: () => Promise<string | null>): Promise<void> => {
  refusals.delete(key);
  const refused = await send();
  if (refused) refusals.set(key, refused);
  ctx.changed();
};

/* ── 1. Daily Shiny ───────────────────────────────────────────────────── */

const claimPoster = (quests: QuestsView, day: string): PosterSpec => ({
  id: "claim",
  kind: "claim",
  title: "Daily Shiny",
  size: "wide",
  newKey: quests.login.claimedToday ? null : `login:${day}`,
  build: (ctx) => {
    const body = posterBody();
    const { login } = quests;
    const days = el("ol", "nb-days");
    for (const one of loginDays(login)) {
      const state = one.state === "next" ? "later" : one.state;
      const coin = el("li", `nb-day nb-day--${state}${one.day === login.shiny.length ? " nb-day--last" : ""}`);
      coin.append(el("span", "nb-day__n", `Day ${one.day}`));
      const prize = el("span", "nb-day__prize");
      prize.append(resourceIcon("shiny", { decorative: true }), el("span", "nb-day__shiny", String(one.shiny)));
      coin.append(prize);
      if (one.state === "claimed") coin.append(el("span", "nb-day__tick", "✓"));
      coin.setAttribute("aria-label", `Day ${one.day}: ${one.shiny} Shiny${one.state === "claimed" ? ", claimed" : ""}`);
      days.append(coin);
    }
    const sub = login.claimedToday ? `Day ${login.onCard} of 7` : `Day ${login.day} of 7`;
    body.append(posterHead("Daily Shiny", sub), days);
    if (login.claimedToday) {
      const done = el("p", "nb-claim__done");
      done.append(tick(), el("span", "", "Come back tomorrow"));
      body.append(done);
    } else {
      const amount = login.shiny[login.day - 1] ?? 0;
      const sending = ctx.claiming() === LOGIN_CLAIM;
      const button = posterButton(
        sending ? "Claiming…" : `Claim ${amount}`,
        () => void claim(ctx, LOGIN_CLAIM, () => ctx.claimLogin()),
        "primary",
        resourceIcon("shiny", { decorative: true }),
      );
      button.classList.add("nb-btn--big", "nb-claim__button");
      button.disabled = ctx.claiming() !== null;
      body.append(button);
    }
    const refused = refusals.get(LOGIN_CLAIM);
    if (refused) body.append(refusalLine(refused));
    return body;
  },
});

/* ── 2. Daily quests ──────────────────────────────────────────────────── */

/** A quest's reward as a chip: Shiny, a resource, or the gift icon with its count. */
const rewardChip = (rewards: readonly EventReward[]): HTMLElement => {
  const first = rewards[0];
  if (first?.kind === "shiny") return resourceChip("shiny", `+${first.amount}`);
  if (first?.kind === "resources") {
    const entry = Object.entries(first.amounts).find(([, amount]) => typeof amount === "number" && amount > 0);
    if (entry) return resourceChip(entry[0] as "r1", `+${formatCompact(entry[1] as number)}`);
  }
  const chip = el("span", "nb-res");
  chip.append(posterIcon("gift", 16));
  return chip;
};

const questRow = (ctx: BoardContext, quest: QuestView): HTMLElement => {
  const state = quest.claimed ? "claimed" : quest.ready ? "ready" : "open";
  const row = el("li", `nb-quest nb-quest--${state}`);
  const pic = el("span", "nb-quest__pic");
  pic.append(posterPicture(questPicture(quest), "nb-quest__img"));
  const words = el("span", "nb-quest__words");
  const progress = el("span", "nb-quest__progress");
  progress.append(
    progressBar(Math.min(quest.have, quest.need), quest.need),
    el("span", "nb-quest__count", `${Math.min(quest.have, quest.need)}/${quest.need}`),
  );
  words.append(el("span", "nb-quest__name", questTitle(quest)), progress);
  let reward: HTMLElement;
  if (quest.claimed) {
    reward = tick();
  } else if (quest.ready) {
    const key = questClaimKey(quest.slot);
    const button = posterButton(
      ctx.claiming() === key ? "…" : "Claim",
      () => void claim(ctx, key, () => ctx.claimQuest("daily", quest.slot)),
      "primary",
    );
    button.disabled = ctx.claiming() !== null;
    reward = button;
  } else {
    reward = rewardChip(quest.rewards);
  }
  reward.classList.add("nb-quest__reward");
  row.append(pic, words, reward);
  return row;
};

const questsPoster = (quests: QuestsView, day: string): PosterSpec => ({
  id: "quests",
  kind: "quests",
  title: "Daily quests",
  size: "tall",
  newKey: `quests:${day}`,
  build: (ctx) => {
    const body = posterBody();
    const daily = quests.daily;
    const done = daily.quests.filter((quest) => quest.have >= quest.need).length;
    const list = el("ul", "nb-quests");
    for (const quest of daily.quests) list.append(questRow(ctx, quest));
    const bonus = el("div", "nb-quests__bonus");
    bonus.append(
      posterPicture(artUrl("/assets/popups/loot.png"), "nb-quests__chest"),
      el("span", "nb-quests__bonus-words", `All ${daily.quests.length}`),
    );
    if (daily.bonus.claimed) {
      bonus.append(tick());
    } else if (daily.bonus.ready) {
      const button = posterButton(
        ctx.claiming() === BONUS_CLAIM ? "…" : `Claim ${daily.bonus.shiny}`,
        () => void claim(ctx, BONUS_CLAIM, () => ctx.claimBonus("daily")),
        "primary",
        resourceIcon("shiny", { decorative: true }),
      );
      button.disabled = ctx.claiming() !== null;
      bonus.append(button);
    } else {
      bonus.append(resourceChip("shiny", `+${daily.bonus.shiny}`));
    }
    const openQuests = boardLink("questsWindow");
    const all = posterButton(
      "All quests",
      () => {
        ctx.close();
        openQuests?.();
      },
      "ghost",
    );
    all.classList.add("nb-quests__all");
    body.append(posterHead("Daily quests", `${done} of ${daily.quests.length} done`), list);
    for (const key of [...refusals.keys()].filter((one) => one.startsWith("daily:") || one === BONUS_CLAIM)) {
      body.append(refusalLine(refusals.get(key) ?? ""));
    }
    const foot = el("div", "nb-quests__foot");
    foot.append(bonus);
    if (openQuests) foot.append(all);
    body.append(foot);
    return body;
  },
});

/* ── 3. The starter checklist ────────────────────────────────────────── */

/**
 * The new player's starter checklist (`ui/events/starterChecklist.ts`, the
 * Events plugin's feed) under the claims, as a wide poster with NO reward on
 * it (owner: "no rewards"). NEW again whenever a step ticks.
 */
export const starterPoster = (): PosterSpec | null => {
  const feed = starterChecklistFeed();
  const steps = feed?.steps() ?? null;
  if (!feed || !steps) return null;
  const done = steps.filter((step) => step.done).length;
  return {
    id: "starter",
    kind: "starter",
    title: CHECKLIST_TITLE,
    size: "wide",
    newKey: `starter:${done}`,
    build: () => {
      const body = posterBody("nb-starter");
      body.append(
        posterHead(CHECKLIST_TITLE, `${done} of ${steps.length}`),
        starterChecklistCard(steps as StarterChecklistStatus["steps"], { placement: "events", onDiscord: () => feed.discord() }),
      );
      return body;
    },
  };
};

/* ── 4. While you were away ───────────────────────────────────────────── */

/** A stable critter for an attacker whose account is gone (as the Defences list does). */
const nameSeed = (name: string): number => {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return hash;
};

/** "8 hours", "3 days": how long the player was away. */
export const awayFor = (since: number | null, now: number): string | undefined => {
  if (since === null) return undefined;
  const hours = Math.max(0, Math.floor((now - since) / 3600));
  if (hours < 1) return "Under an hour";
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
};

const attackRow = (attack: AwayAttack): HTMLElement => {
  const row = el("li", "nb-away__row nb-away__row--attack");
  const who = el("span", "nb-away__who");
  const image = el("img", "nb-away__avatar");
  image.alt = "";
  image.decoding = "async";
  const userid = typeof attack.attacker.userid === "number" && attack.attacker.userid > 0 ? attack.attacker.userid : 0;
  showPlayerPicture(
    image,
    userid > 0
      ? playerPicture(userid, attack.attacker.pic, attack.attacker.photo, "small")
      : pictureFor(0, avatarOf(attack.attacker.pic, nameSeed(attack.attacker.name)), null, "small"),
  );
  who.append(image, posterIcon("swords", 16));
  const what = el("span", "nb-away__what");
  what.append(el("span", "nb-away__name", attack.attacker.name));
  const lost = el("span", "nb-away__loot");
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const amount = attack.loot[key];
    if (typeof amount === "number" && amount > 0) lost.append(resourceChip(key, `−${formatCompact(amount)}`, "lost"));
  }
  what.append(lost);
  const damage = el("span", "nb-away__damage");
  damage.append(posterIcon("yarddamage", 16), el("span", "", `${Math.round(attack.damageDone)}%`));
  row.setAttribute("aria-label", `${attack.attacker.name} attacked: ${Math.round(attack.damageDone)}% damage`);
  row.append(who, what, damage);
  return row;
};

const buildRow = (ctx: BoardContext, build: AwayBuild): HTMLElement => {
  const row = el("li", "nb-away__row nb-away__row--built");
  const pic = el("span", "nb-away__who");
  pic.append(posterPicture(buildPictureUrl(build.type), "nb-away__building"));
  const what = el("span", "nb-away__what");
  const level = el("span", "nb-away__lv");
  level.append(posterIcon(build.kind === "fortify" ? "shield" : "levelup", 16), el("span", "", `Level ${build.level}`));
  what.append(el("span", "nb-away__name", typeName(build.type)), level);
  row.append(pic, what, tick());
  row.addEventListener("click", () => {
    ctx.close();
    ctx.mounts.scene.focusBuilding(build.id);
  });
  row.classList.add("nb-away__row--link");
  return row;
};

/** At most this many rows on the poster; the rest are counted under them. */
export const AWAY_ROWS = 4;

const awayPoster = (ctx: BoardContext, wide: boolean): PosterSpec | null => {
  const view = ctx.view;
  if (!view) return null;
  const { attacks, builds, since } = view.away;
  const newest = Math.max(0, ...attacks.map((one) => one.landedAt), ...builds.map((one) => one.at));
  return {
    id: "away",
    kind: "away",
    title: "While you were away",
    size: wide ? "wide" : "normal",
    newKey: newest > 0 ? `away:${newest}` : null,
    build: (inner) => {
      const body = posterBody();
      body.append(posterHead("While you were away", awayFor(since, inner.now())));
      if (attacks.length === 0 && builds.length === 0) {
        const quiet = el("div", "nb-away__quiet");
        quiet.append(posterIcon("shield", 32), el("span", "", "All quiet in your yard"));
        body.append(quiet);
        return body;
      }
      const list = el("ul", "nb-away");
      const rows = [...attacks.map((one) => attackRow(one)), ...builds.map((one) => buildRow(inner, one))];
      list.append(...rows.slice(0, AWAY_ROWS));
      body.append(list);
      if (rows.length > AWAY_ROWS) body.append(el("p", "nb-away__more", `+${rows.length - AWAY_ROWS} more`));
      return body;
    },
  };
};

/* ── 5. Unlocks ───────────────────────────────────────────────────────── */

const goKorath = (ctx: BoardContext, step: KorathStep): void => {
  const scene = ctx.mounts.scene;
  ctx.close();
  switch (step.kind) {
    case "buildCage":
      scene.openBuildMenu(CHAMPION_CAGE_TYPE);
      break;
    case "buildChamber":
      scene.openBuildMenu(CHAMPION_CHAMBER_TYPE);
      break;
    case "openCage":
      scene.focusBuilding(step.cage, true);
      break;
    case "openChamber":
      scene.focusBuilding(step.chamber, true);
      break;
    case "cageBuilding":
      break;
  }
};

const unlockPoster = (unlock: UnlockView): PosterSpec => ({
  id: `unlock-${unlock.id}`,
  kind: "unlock",
  title: "Korath unlocked!",
  newKey: `unlock:${unlock.id}`,
  build: (ctx) => {
    const body = posterBody();
    const stage = el("div", "nb-unlock__stage");
    stage.append(el("span", "nb-unlock__rays"), posterPicture(championPortrait("G4", 3, "card"), "nb-unlock__img"));
    const step = korathStep(ctx.mounts.store.save);
    const words = korathStepText(step);
    body.append(stage, posterHead("Korath unlocked!", "A new champion"));
    if (step.kind !== "cageBuilding") body.append(posterButton(words.button, () => goKorath(ctx, step)));
    return body;
  },
});

/* ── The tab ──────────────────────────────────────────────────────────── */

export const todayPosters = (ctx: BoardContext): PosterSpec[] => {
  const quests = ctx.quests;
  const posters: PosterSpec[] = [];
  const day = utcDayOf(ctx.now());
  if (quests) posters.push(claimPoster(quests, day), questsPoster(quests, day));
  const starter = starterPoster();
  if (starter) posters.push(starter);
  const unlocks = ctx.view?.unlocks ?? [];
  // "While you were away" spans two columns when nothing sits beside it. A
  // new player with the checklist up and nothing to report gets no "All quiet"
  // poster: the checklist matters more, and the board keeps to two rows.
  const away = awayPoster(ctx, unlocks.length === 0 && starter === null);
  const quiet = (ctx.view?.away.attacks.length ?? 0) + (ctx.view?.away.builds.length ?? 0) === 0;
  if (away && !(starter !== null && quiet)) posters.push(away);
  for (const unlock of unlocks) posters.push(unlockPoster(unlock));
  return posters;
};

export const todayTab: BoardTab = {
  id: "today",
  label: "Today",
  icon: "goals",
  posters: todayPosters,
  takesOver: ["loginCard", "korath"],
  emptyLine: "Loading today's posters…",
};

/** Forgets the refusals, for tests. */
export const resetTodayTab = (): void => refusals.clear();

export const registerTodayTab = (): void => registerBoardTab(todayTab);
