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
  ],
};
