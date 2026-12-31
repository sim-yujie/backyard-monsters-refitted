import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const thinSide: Idea = {
  name: "thin-side",
  says: "A fortress, thick on three sides and thin on the fourth.",
  designs: [
    {
      name: "breach",
      idea: "A fortress with one thin side.",
      answer: "Three sides are thick walls and close guns. Walk round and come in through the thin side, straight at the Under Hall.",
      draw: (p) => {
        const t = p.size;
        const cols = t >= 3 ? 3 : t ? 2 : 1;
        const w = Math.ceil(6.25 + 4.25 * (cols - 1) + 2.5);
        const back = t >= 2 ? -16 : -11;
        const front = 11;
        const thick = t >= 2 ? 2 : 1;
        const corner = p.pick(true, false);
        // Two Compounds: in a row behind the Under Hall, all the way to the strong side.
        const two = p.guards > 1 && t >= 2;
        p.compound([0, two ? -2 : -4.75]);
        if (two) p.compound([0, -10.75]);
        p.hall = [0, two ? 6.5 : 4.75];
        for (let k = 0; k < thick; k++) p.wall([w + k, front], [w + k, back - k], [-w - k, back - k], [-w - k, front]);
        p.repeat(mirrorX, 2, () => {
          if (t) p.wall([w, front], [4, front]);
          for (let c = 0; c < cols; c++)
            for (let r = 0; r < 5; r++) {
              const y = -8.5 + r * 4.25;
              const x = 6.25 + 4.25 * c;
              if (c === cols - 1) p.post(r % 2 ? 1 : 3, r % 2 ? B : Q, [x, y]);
              else p.post(c * 2 + (r % 2 ? 2 : 0), r % 2 ? M : S, [x, y]);
            }
          if (t >= 2) {
            for (let k = two ? 1 : 0; k < cols; k++) p.post(4, k % 2 ? B : Q, [2.25 + 4.25 * k, -13]);
          }
          // Heavy corners on the strong side.
          if (corner && t >= 2) p.wall([w + 2, back + 3], [w + 4, back + 3], [w + 4, back - 4], [w - 3, back - 4], [w - 3, back - 2]);
          p.trap([1, front], [3, front + 1], [2, front + 3], [5, front + 2], [w, front + 2]);
          if (t >= 2) p.trap([w - 2, front + 3], [7, front + 4], [4, front + 5], [w + 1, front + 4]);
          p.town(0, [w + thick + 0.5, corner && t >= 2 ? back + 5 : back + 1], [w + thick + 0.5, front], [1, 0]);
        });
        const side = corner && t >= 2 ? w - 4 : w;
        p.town(1, [-side, back - thick - 0.5], [side, back - thick - 0.5], [0, -1]);
      },
    },
  ],
};
