import { writeAmount, type AmountChange } from "./amountChange";
import { artUrl } from "@/artUrl";

/**
 * The painted icons that stand in for words on screen (owner, 28 Oct: "icons
 * ok"): a red heart for health, a red claw for damage, a winged shoe for
 * speed, and so on, drawn with a number beside them instead of a sentence.
 *
 * ## The art
 *
 * Painted with Codex in the style of the resource piles and the status
 * stickers (branch `art/game-icons`, `art-samples/icons/`), and made into
 * `public/ui/icons/<name>-<side>.webp` by `tools/game-icons/make.py`: one
 * square WebP per side in {@link GAME_ICON_SIDES}, each resized from the
 * painting and sharpened for its own size. An icon shown at 24 px fetches
 * the 24 px file on an ordinary screen and the 48 px one on a sharp screen
 * (`srcset`); nothing is fetched until an icon is drawn.
 *
 * These are pictures, not the line icons of `icons.ts`, which stay for the
 * yard's round buttons. Never draw a new line icon where a word is cut: the
 * owner wants them painted. A missing picture is new art, not new code.
 *
 * ## The word is still there
 *
 * Like `resourceIcon.ts`, every icon is `role="img"` with its word as the
 * `aria-label` and the `title`, so a screen reader still says "Health 480"
 * and a mouse can hover the picture to learn what it means.
 */

/**
 * Every icon and the word it stands for. The owner's picks (27 Oct) where
 * two were painted: damage is the red claw (`damage`, not `fist`), yard
 * damage is the broken brick wall (`yarddamage2`). Monsters lost, last army
 * and per hour keep their words for now; their pictures are here for later.
 *
 * The Map Room's ground (`art-samples/mr2-ground/icons`, waiting on the
 * owner's pick): tower range is the cannon tower with range rings (`range`;
 * `range2` is the cannonball and target), income the mixed resource pile,
 * height the hill with a flag. None carries an arrow, as its number can be a
 * gain or a loss.
 *
 * Map Room 2's neighbour defence bonus (`art-samples/mr2-bonus5/icon`): the
 * teal shield with linked cells and two up arrows (`neighbours`); `neighbours2`
 * is the hex shield with friends either side, the other option.
 *
 * Map Room 2's "Tilted map" button (`ui/maproom/TiltToggle.ts`,
 * `art-samples/mr2-markers/icon`): a grass slab with hex tiles, a tree and a
 * flag, seen at an angle (`maptilt`) while the map is tilted and from above
 * (`mapflat`) while it is flat.
 *
 * "Support the game" (`ui/support/SupportPanel.ts`, `art-samples/support-heart`):
 * a red heart held in green monster hands (`support`), so it is not read as
 * Health's plain heart; `support2` is the heart with a gold coin, the other option.
 *
 * The Yard Planner's buttons (`art-samples/planner-icons`, owner 4 Nov: "I
 * don't like simple icons. This is a game after all"): blue curved arrows for
 * undo and redo, a green monster hand tapping for select (`select2` is a gold
 * mouse pointer), a hazard-striped frame with a pointer for box select
 * (`box2` is gold corner brackets round stone blocks), a gold magnifier for
 * find, a stone wall with the level up arrow for upgrade walls, and a set bear
 * trap inside a yellow reload arrow for re-arm traps (`rearm2` is a spiked
 * mine in the same arrow).
 *
 * The profile window's stats (`ui/profile/ProfileDialog.ts`,
 * `art-samples/profile-icons`, painted 7 Nov in place of line icons): the
 * domed Town Hall with its horn antenna (`townhall`), a gold crown for empire
 * points (`empire`), two smiling monster heads for friends (`friends`) and the
 * crimson alliance shield with its gold stripe (`alliance`).
 *
 * Pinning a friend to the top of the list (beta 7, `ui/friends/FriendsTab.ts`):
 * `pin`, a glossy red push-pin with a steel needle (painted by Codex, 9 Nov:
 * the stand-in copy of the gold crown read as a crown, tester 9 Nov).
 *
 * The Alliance window's Goals tab (owner, 15 Nov 2026; Codex, how in
 * `art-samples/goals-tab-icon/make_nonp.py`): a red and white archery
 * target with a gold-fletched arrow in the bullseye, `goals` in the Modern
 * look and `goalsclassic` in the Classic (Flash) one, softer and dustier; the
 * window picks by the Classic/Modern switch.
 *
 * Champion habits (owner's pick B, 19 Nov 2026; `ui/yard/championModes.ts`,
 * Codex, how in `art-samples/habit-icons/make.py`): `habitactive` a gold
 * seal with a green check (an Active habit, and "Learned"), `habitunproven`
 * a plain grey seal with a dashed rim and a bar (Unproven), `habitfaded` the
 * gold seal cracked and faded with a down arrow ("Faded"); each with a
 * `classic` twin in the Classic look.
 * World chat's player strip (`ui/chat/ChatBox.ts`, owner 8 Nov: icons rather than
 * words): `addfriend` is the two monster heads (`friends`) with a green plus disc on
 * their corner (9 Nov, `tools/game-icons/friends_icons.py`, so Add no longer looks
 * like the friend count). `mute` and `report` are STAND-INS until they are painted:
 * `mute` the blue Protection shield (wants a speaker with a cross) and `report` the
 * white flag of Retreat (wants a red warning flag). Replace their `*.webp` files to
 * change them.
 *
 * Event coins (beta 7, `game/eventCoins.ts`, `art-samples/event-coin`,
 * repainted by Codex 8 Nov to look nothing like Shiny's gold coins): the
 * purple and teal gem, the owner's pick of three (option B, 8 Nov).
 *
 * The Events page (`ui/events/EventsPanel.ts`, `art-samples/events-icons`, painted
 * 8 Nov in place of line icons): a gold stopwatch with speed streaks for a speed-up
 * (`speedup`), a flaming cog with a lightning bolt for Production Overdrive
 * (`overdrive`), a crossed wrench and hammer for another store boost such as
 * Sharper Tools (`tools`), and the festive calendar with a gold star and rosette on
 * the Events button (`event`), which suits every event, not just Halloween.
 *
 * The Friends window's "no gift sent today" mark and the Friends button's gift
 * badge (`ui/friends/FriendsWindow.ts`, owner 9 Nov: painted icons, no emoji):
 * `gift` is Flash's own red gift box with its yellow ribbon (`icon_gifts`,
 * `client/images/612.png`), its round brown frame taken off, made by
 * `tools/game-icons/friends_icons.py` (9 Nov); it stands in until a painted one
 * at the size of the others is made; replace its `*.webp` files to change it.
 * The Friends window's friend requests: `mail`, a cream envelope with a red
 * wax seal (painted by Codex, 9 Nov: Flash's gold `icon_mail` read as a gem at
 * 22 px, tester 9 Nov).
 *
 * World chat's button (`chat`, painted by Codex 16 Dec 2026, `shots/chat-icon` on
 * branch feat/chat-rework): a puffy round cream speech bubble with a thick dark
 * outline, a tail at the bottom-left and three dark dots; one icon for both looks.
 *
 * The Yard Planner's "Yard picture" button (owner 12 Nov: a photo icon,
 * `art-samples/camera-icon`, painted by Codex): `camera`, a chunky red camera
 * with a big blue lens and a yellow flash bulb; `camera2`, the other option, a
 * teal instant camera with a photo of a yard coming out of its top.
 *
 * The leaderboard's outpost count (beta 8 outpost race,
 * `ui/leaderboard/LeaderboardDialog.ts`; astra's design advice, 19 Nov 2026,
 * `art-samples/outpost-icon`): a broad fork-tailed amber flag with a dark red
 * underside on a wooden stake with a riveted steel foot (`outpost`), and the
 * same flag in the Classic look, softer and warmer with a thin brown outline
 * and no white rim (`outpostclassic`). A flag because the dock's outposts
 * button already shows one; amber, never white, so it is not the `retreat`
 * flag, and no dome, so it is not the Town Hall.
 *
 * Prev and Next on a friend's yard (beta 8, `ui/friends/FriendHopButtons.ts`,
 * owner 18 Nov: painted, not line arrows; `art-samples/friend-hop-arrows`):
 * a fat glossy golden arrow pointing left (`friendprev`) and right
 * (`friendnext`), and the same pair in the Classic look, softer with a thin
 * brown outline and no white rim (`friendprevclassic`, `friendnextclassic`).
 * Gold reads on both the slate Modern disc and the brown Classic one. These
 * four also ship 96 and 128 px files for the 45 px dock picture on a 3x phone.
 *
 * The Trade tab's "−10% on the way" (owner, 20 Nov 2026, pick D over the
 * gravestone): the Flash "Mogul" banknote (`assets/popups/mogul.v2.png`) made
 * into an icon, brighter with a white rim (`tradetax`), and softer with a thin
 * brown outline in the Classic look (`tradetaxclassic`).
 */
export const GAME_ICONS = {
  health: "Health",
  damage: "Damage",
  speed: "Speed",
  housing: "Housing space",
  time: "Time",
  yarddamage: "Yard damage",
  yarddamage2: "Yard damage",
  lost: "Monsters lost",
  lost2: "Monsters lost",
  storagefull: "Storage full",
  retreat: "Retreat",
  lastarmy: "Last army",
  lastarmy2: "Last army",
  resourcebomb: "Resource bomb",
  levelup: "Level up",
  shield: "Protection",
  production: "Per hour",
  production2: "Per hour",
  swords: "Attack",
  fist: "Damage",
  range: "Tower range",
  range2: "Tower range",
  income: "Income",
  height: "Height",
  neighbours: "Neighbour defence bonus",
  neighbours2: "Neighbour defence bonus",
  maptilt: "Tilted map",
  mapflat: "Flat map",
  support: "Support the game",
  support2: "Support the game",
  undo: "Undo",
  redo: "Redo",
  select: "Select",
  select2: "Select",
  box: "Box select",
  box2: "Box select",
  find: "Find",
  wallupgrade: "Upgrade walls",
  rearm: "Re-arm traps",
  rearm2: "Re-arm traps",
  townhall: "Town Hall",
  empire: "Empire points",
  friends: "Friends",
  alliance: "Alliance",
  pin: "Pin to top",
  addfriend: "Add friend",
  mute: "Mute",
  report: "Report",
  eventcoin: "Glimmers",
  speedup: "Speed-up",
  overdrive: "Production Overdrive",
  tools: "Store boost",
  event: "Events",
  gift: "Gift",
  mail: "Friend requests",
  chat: "Chat",
  camera: "Yard picture",
  camera2: "Yard picture",
  goals: "Goals",
  goalsclassic: "Goals",
  habitactive: "Active",
  habitactiveclassic: "Active",
  habitunproven: "Unproven",
  habitunprovenclassic: "Unproven",
  habitfaded: "Faded",
  habitfadedclassic: "Faded",
  outpost: "Outposts",
  outpostclassic: "Outposts",
  friendprev: "Previous friend",
  friendnext: "Next friend",
  friendprevclassic: "Previous friend",
  friendnextclassic: "Next friend",
  tradetax: "Lost on the way",
  tradetaxclassic: "Lost on the way",
} as const satisfies Record<string, string>;

export type GameIconName = keyof typeof GAME_ICONS;

/** Every icon's name, in {@link GAME_ICONS}' order. */
export const GAME_ICON_NAMES = Object.keys(GAME_ICONS) as GameIconName[];

/** The sizes an icon is shown at, in CSS pixels. */
export type GameIconSize = 16 | 24 | 32;

/** The files shipped for each icon: the three sizes, and twice 24 and 32 for sharp screens. */
export const GAME_ICON_SIDES = [16, 24, 32, 48, 64] as const;

/** Where one size of an icon is served from. */
export const gameIconUrl = (name: GameIconName, side: (typeof GAME_ICON_SIDES)[number]): string =>
  artUrl(`${import.meta.env.BASE_URL}ui/icons/${name}-${side}.webp`);

/** Every file of an icon, for the browser to pick the sharpest it needs. */
export const gameIconSrcset = (name: GameIconName): string =>
  GAME_ICON_SIDES.map((side) => `${gameIconUrl(name, side)} ${side}w`).join(", ");

/**
 * `size` is 24 px unless given. `label` replaces the word, for an icon that
 * means something narrower here ("Upgrade time" rather than "Time").
 * `decorative` drops the word from the accessibility tree and the tooltip,
 * for a control that already says it in its own label; `tooltip: false`
 * keeps the word for a screen reader but leaves hover to an ancestor whose
 * own `title` says more.
 */
export interface GameIconOptions {
  readonly size?: GameIconSize;
  readonly label?: string;
  readonly decorative?: boolean;
  readonly tooltip?: boolean;
  readonly className?: string;
}

/** One painted icon, `size` px square. */
export const gameIcon = (name: GameIconName, options: GameIconOptions = {}): HTMLImageElement => {
  const size = options.size ?? 24;
  const img = document.createElement("img");
  img.className = options.className ? `game-icon game-icon--${name} ${options.className}` : `game-icon game-icon--${name}`;
  img.dataset["icon"] = name;
  img.width = size;
  img.height = size;
  img.src = gameIconUrl(name, size);
  img.srcset = gameIconSrcset(name);
  img.sizes = `${size}px`;
  img.decoding = "async";
  img.draggable = false;
  if (options.decorative) {
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
  } else {
    const word = options.label ?? GAME_ICONS[name];
    img.alt = word;
    img.setAttribute("role", "img");
    img.setAttribute("aria-label", word);
    if (options.tooltip !== false) img.title = word;
  }
  return img;
};

export interface IconAmountOptions extends GameIconOptions {
  /** Spell a number short ("15.0M") instead of in full ("15,000,000"). */
  readonly compact?: boolean;
  /** Draw it as a `.chip`: the rounded label of a level or a count. */
  readonly chip?: boolean;
  /**
   * Something that happened, not a price or a level: "+300" in green for a
   * gain, "−300" in red for a loss, said as "300 gained" / "300 lost"
   * (`amountChange.ts`).
   */
  readonly change?: AmountChange;
}

/**
 * "icon 480": a painted icon and a number, kept together on one line; the
 * `resourceAmount` (resourceIcon.ts) of everything that is not a resource.
 * The icon is 16 px unless `size` says otherwise.
 *
 * A number is spelled in full unless `compact` asks otherwise. A string is
 * taken as already spelled, for "400 → 480", "35%" or "0/3". `change` signs
 * and colours it as a gain or a loss.
 */
export const iconAmount = (
  name: GameIconName,
  amount: number | string,
  options: IconAmountOptions = {},
): HTMLElement => {
  const wrapper = document.createElement("span");
  wrapper.className = ["icon-amount", options.chip ? "chip" : "", options.className ?? ""].filter(Boolean).join(" ");
  wrapper.dataset["icon"] = name;
  const icon = gameIcon(name, {
    size: options.size ?? 16,
    ...(options.label === undefined ? {} : { label: options.label }),
    ...(options.decorative === undefined ? {} : { decorative: options.decorative }),
    ...(options.tooltip === undefined ? {} : { tooltip: options.tooltip }),
  });
  wrapper.append(icon);
  writeAmount(wrapper, "icon-amount", amount, options);
  return wrapper;
};

/** {@link iconAmount} as a chip: "[heart 480]". */
export const iconChip = (
  name: GameIconName,
  amount: number | string,
  options: Omit<IconAmountOptions, "chip"> = {},
): HTMLElement => iconAmount(name, amount, { ...options, chip: true });
