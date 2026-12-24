import type { EmojiSet } from "./emojiNodes";

/**
 * The Pepe set (owner's files, beta 13). To add one: put the file's name and
 * its code in `tools/emoji/pepe.py` and run it (GIFs keep moving), then list
 * the code here and in `server/src/config/ChatEmojiConfig.ts`. The switch is
 * on the dashboard's Chat page. Chat and messages only: never on rewards, the
 * shop or anything that promotes the game.
 */
export const PEPE: EmojiSet = {
  id: "pepe",
  label: "Pepe",
  folder: "pepe",
  codes: {
    pepelove: "heart love hug adore",
    pepehearts: "in love hearts crush",
    pepelaugh: "haha lol giggle",
    pepeez: "easy cool sunglasses win",
    pepesad: "sad down unhappy",
    pepehands: "cry tears hands sob",
    peperain: "rain umbrella gloomy",
    pepeheartbreak: "broken heart sad",
    pepeangry: "mad rage shout",
    pepewhy: "why no despair horror",
    pepewtf: "what confused huh",
    pepeew: "yuck gross disgust",
    pepeblush: "shy cute",
    pepecute: "happy blob",
    pepebored: "tired waiting",
    pepeevil: "scheming plan villain",
    pepeplusone: "agree yes plus one",
    pepetrue: "true right agree fact",
    pepeclap: "bravo applause well done",
    pepedance: "dancing groove happy",
    pepeparty: "dancing rainbow party",
    pepebunny: "easter rabbit ears",
    pepepopcorn: "watching drama eat",
    pepesip: "drink juice",
    pepewatch: "binoculars look spy see",
    peperich: "money cash rich",
    pepetank: "war attack army",
    pepepat: "pet pat good",
    pepesmash: "hit bonk fight",
    pepebye: "leave goodbye wave",
  },
  // Each also has `<code>-still.webp`.
  moving: new Set([
    "pepelaugh",
    "peperain",
    "pepeblush",
    "pepeclap",
    "pepedance",
    "pepeparty",
    "pepebunny",
    "pepepopcorn",
    "pepewatch",
    "peperich",
    "pepetank",
    "pepepat",
    "pepesmash",
    "pepebye",
  ]),
};
