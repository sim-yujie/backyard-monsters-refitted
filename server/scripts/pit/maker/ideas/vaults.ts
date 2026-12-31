import { B, M, Q, S, type Idea, type Board, type Point } from "../board.js";

/** Rooms ten blocks apart, walls shared. `#` guns, `H` Under Hall, `C` Compound, `o` treasure, `T` town. */
const rooms = (p: Board, plan: readonly string[]) => {
  const tall = plan.length;
  const wide = plan[0]!.length;
  plan.forEach((line, j) =>
    [...line].forEach((kind, i) => {
      if (kind === ".") return;
      const x = (i - (wide - 1) / 2) * 10;
      const y = (j - (tall - 1) / 2) * 10;
      p.ring(x - 5, y - 5, x + 5, y + 5);
      const at = (dx: number, dy: number): Point => [x + dx, y + dy];
      if (kind === "H") p.hall = at(0, 0);
      else if (kind === "C") p.compound(at(0, 0));
      else if (kind === "o") p.prize(at(-2, -2), at(2, 2), at(2, -2), at(-2, 2));
      else if (kind === "T") p.big(at(0, 0));
      else {
        const even = (i + j) % 2 === 0;
        p.post(0, even ? S : M, at(-2, -2), at(2, 2));
        p.post(2, even ? Q : B, at(2, -2), at(-2, 2));
      }
    }),
  );
  const w = wide * 5;
  const h = tall * 5;
  return { w, h };
};

export const vaults: Idea = {
  name: "vaults",
  says: "A block of locked rooms, wall to wall.",
  designs: [
    {
      name: "rooms",
      idea: "The Under Hall, its guards and its guns sit in locked rooms.",
      answer: "Every room is its own fort. Send diggers from room to room, or break one wall at a time.",
      draw: (p) => {
        const plans: readonly (readonly (readonly string[])[])[] = [
          [["#HC"], ["CH#"]],
          [[".#.", "CHo", ".#."], ["#C#", "#H#"]],
          [["#o#", "CH#", "#o#"], ["##.", "CHo", ".##"], ["#.#", "CHC", "#.#"]],
          [["###", "CHC", "###"], [".###.", "#CHC#", ".#T#."]],
          [["###", "CHC", "###"], [".###.", "#CHC#", ".#o#."]],
        ];
        const { w, h } = rooms(p, p.pick(...plans[p.size]!));
        const odd = p.floor % 2 === 0;
        for (const s of [1, -1]) {
          p.post(3, S, [s * (w + 3), 2.25], [s * (w + 3), -2.25]);
          p.post(4, odd ? B : Q, [s * (w + 3), 6.75], [s * (w + 3), -6.75]);
          for (let x = -w + 1; x < w; x += 6) p.trap([x, s * (h + 1)]);
          p.trap([s * (w + 1), h], [s * (w + 1), -h]);
          p.town(0, [-w, s * (h + 2.25)], [w, s * (h + 2.25)], [0, s]);
          p.town(1, [s * (w + 5.75), -h], [s * (w + 5.75), h], [s, 0]);
        }
      },
    },
    {
      name: "honeycomb",
      idea: "Ten locked rooms, packed like a honeycomb.",
      answer: "No wall runs straight through, so every room you break leads to two more. Dig or fly to the Under Hall in the middle of the back row.",
      from: 16,
      draw: (p) => {
        const flip = p.pick(true, false);
        const room = (x: number, y: number, k: number) => {
          p.ring(x - 5, y - 5, x + 5, y + 5);
          if (k < 0) return;
          p.post(k % 3, (k + Number(flip)) % 2 ? S : M, [x - 2, y - 2], [x + 2, y + 2]);
          p.post(2 + (k % 3), (k + Number(flip)) % 2 ? Q : B, [x + 2, y - 2], [x - 2, y + 2]);
        };
        p.hall = [0, -10];
        room(0, -10, -1);
        room(0, 10, 0);
        for (const s of [1, -1]) {
          room(s * 15, 0, -1);
          p.compound([s * 15, 0]);
          room(s * 5, 0, s > 0 ? 1 : 2);
          room(s * 10, 10, s > 0 ? 3 : 4);
          room(s * 10, -10, s > 0 ? 4 : 5);
          p.post(6, S, [s * 23, 2.25], [s * 23, -2.25]);
          for (let y = -14; y <= 14; y += 4) p.trap([s * (Math.abs(y) > 5 ? 18 : 22), y]);
          for (let x = 1; x < 16; x += 4) p.trap([s * x, 17]);
          p.town(1, [s * 26, -12], [s * 26, 12], [s, 0]);
        }
        p.town(0, [-16, -16.5], [16, -16.5], [0, -1]);
        p.town(2, [-16, 18.5], [16, 18.5], [0, 1]);
      },
    },
  ],
};
