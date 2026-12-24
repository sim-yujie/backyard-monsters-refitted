/**
 * The picture codes chat and messages know (beta 13): what a player types
 * (`:catangry:`) travels and is stored as that plain text, and each reader
 * draws the picture. The game's own list, with the files, is
 * `web/src/game/emoji/neocat.ts`; a web test holds the two together.
 *
 * The server needs them for the word filter (a code is not a word, and must
 * not split one), the length limit, previews (never cut in half) and the
 * Telegram bridge, which cannot draw them and sends the nearest ordinary
 * emoji instead.
 */

/** Neocat's codes (Volpeon, CC BY-NC-SA 4.0) and the ordinary emoji that stands in where no picture can. */
export const NEOCAT_CODES: Readonly<Record<string, string>> = {
  cathappy: "😺",
  catlaugh: "😸",
  catlaughtears: "😹",
  catlaughsweat: "😅",
  catlul: "😹",
  catwink: "😉",
  catcute: "🥰",
  catcool: "😎",
  catsmug: "😏",
  cathyper: "🤩",
  catangel: "😇",
  catdevil: "😈",
  catevil: "😼",
  catsad: "😿",
  catcry: "😿",
  catcryloud: "😭",
  catsob: "😭",
  catpensive: "😔",
  catpleading: "🥺",
  catpout: "😾",
  catangry: "😾",
  catyell: "🤬",
  catglare: "😒",
  catconfused: "😕",
  catthink: "🤔",
  catthinking: "🤔",
  catmagnify: "🔍",
  catfacepalm: "🤦",
  catnervous: "😰",
  catshocked: "🙀",
  catsurprised: "😲",
  catscream: "😱",
  catdizzy: "😵",
  catwoozy: "🥴",
  catgoogly: "🤪",
  catmelt: "🫠",
  catblep: "😛",
  catblush: "😊",
  catowo: "😺",
  catuwu: "😽",
  catheart: "😻",
  cathug: "🤗",
  cathugheart: "🫂",
  catpat: "🫳",
  catboop: "👉",
  catapprove: "👌",
  catthumbsup: "👍",
  catthumbsdown: "👎",
  catreject: "🙅",
  catyes: "✅",
  catno: "❌",
  catthx: "🙏",
  catfloof: "🐈",
  catcomfy: "😌",
  catcomfymug: "☕",
  catsip: "🍵",
  catsleep: "😴",
  catcookie: "🍪",
  catpizza: "🍕",
  catbongodown: "🥁",
  catlaptop: "💻",
  catbox: "📦",
  catpeek: "🫣",
  catastronaut: "🧑‍🚀",
  catsanta: "🎅",
};

/**
 * Pepe's codes (the owner's files) and their stand-ins: the same list as
 * `web/src/game/emoji/pepe.ts`. The dashboard's switch
 * (`services/chat/pepeSwitch.ts`) shows or hides the whole set.
 */
export const PEPE_CODES: Readonly<Record<string, string>> = {
  pepelove: "🥰",
  pepehearts: "😍",
  pepelaugh: "🤭",
  pepeez: "😎",
  pepesad: "😔",
  pepehands: "😭",
  peperain: "☔",
  pepeheartbreak: "💔",
  pepeangry: "😡",
  pepewhy: "😱",
  pepewtf: "🤨",
  pepeew: "🤢",
  pepeblush: "😊",
  pepecute: "🥹",
  pepebored: "🥱",
  pepeevil: "😈",
  pepeplusone: "👍",
  pepetrue: "💯",
  pepeclap: "👏",
  pepedance: "🕺",
  pepeparty: "🎉",
  pepebunny: "🐰",
  pepepopcorn: "🍿",
  pepesip: "🧃",
  pepewatch: "👀",
  peperich: "🤑",
  pepetank: "💥",
  pepepat: "🫳",
  pepesmash: "🔨",
  pepebye: "👋",
};

/** Every known code, without its colons, and its stand-in. */
export const EMOJI_CODES: ReadonlyMap<string, string> = new Map(
  Object.entries({ ...NEOCAT_CODES, ...PEPE_CODES }),
);
