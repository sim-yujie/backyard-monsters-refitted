import { B, M, Q, S, mirrorX, mirrorY, turn, type Idea } from "../board.js";

export const keep: Idea = {
  name: "keep",
  says: "A keep inside a fortress: two walls before the Under Hall on every side.",
  designs: [
    {
      name: "diamond",
      idea: "A diamond keep inside a square fortress.",
      answer: "Two walls stand before the Under Hall on every side. Come in through the store room, the corner with no guns, or dig and fly past both.",
      from: 7,
      draw: (p) => {
        const r = 18;
        const d = 17;
        const corner = p.pick(0, 2);
        p.ring(-r, -r, r, r);
        p.repeat(turn, 4, (i) => {
          for (let x = 0; x < d; x++) p.wall([x, d - x], [x, d - x - 1]);
          // A square of guns round the Under Hall. One gun on each side alone would draw a cross inside the walls.
          p.post(0, i % 2 ? S : M, [2.25, 6.25], [-2.25, 6.25]);
          p.post(2, i % 2 ? M : S, [5.75, 5.75]);
          p.trap([3, 9], [-3, 9], [2, 13], [-2, 13]);
          const room = (i + corner) % 4;
          if (room === 0) {
            p.compound([13.25, 13.25]);
            p.post(3, B, [6.75, 15.25], [15.25, 6.75]);
          } else if (room === 2) {
            p.prize([15.25, 15.25], [11, 15.25], [15.25, 11]);
            p.trap([7, 15], [15, 7], [12, 11], [11, 12], [8, 16], [16, 8]);
          } else {
            p.post(1, B, [15.25, 15.25]);
            p.post(3, Q, [11, 15.25], [15.25, 11]);
            p.post(6, B, [6.75, 15.25], [15.25, 6.75]);
          }
          p.town(0, [-r, r + 1.5], [r, r + 1.5], [0, 1]);
        });
      },
    },
    {
      name: "moat",
      idea: "A keep inside a wall, its gates on opposite sides, guns all round the ring between.",
      answer: "Walking in means going round the ring under fire. Break or fly through both walls on one side instead.",
      from: 3,
      draw: (p) => {
        const t = p.size;
        const rows = t >= 2 ? 2 : 1;
        const lane = rows === 2 ? 11 : 7;
        const x = 10 + lane;
        const y = 5 + lane;
        const horn = t >= 2 ? p.pick(0, 4) : 0;
        // Two Compounds: in the ring, one on each side, and guns beside the Under Hall.
        const outside = p.guards > 1 && rows === 2;
        if (outside) {
          p.compound([-15.5, 0]);
          p.compound([15.5, 0]);
        } else {
          p.hall = [-4.75, 0];
          p.compound([4.75, 0]);
        }
        p.ring(-10, -5, 10, 5);
        p.ring(-x, -y, x, y);
        p.gate([-1, -5], [1, -5]);
        p.gate([-2, y], [2, y]);
        p.repeat(mirrorX, 2, () => {
          p.repeat(mirrorY, 2, (k) => {
            if (horn) {
              // The corners stick out, a gun in each.
              p.gate([x - 3, y], [x, y]);
              p.gate([x, y - 3], [x, y]);
              p.wall([x, y - 4], [x + horn, y - 4], [x + horn, y + horn], [x - 4, y + horn], [x - 4, y]);
              p.post(3, B, [x + 1, y + 1]);
            }
            p.post(0, S, [13.5, 8.5]);
            p.post(1, B, [4.5, 8.5]);
            p.post(2, k ? M : Q, [9, 8.5]);
            if (rows === 2) {
              p.post(3, S, [18.25, 13.25]);
              p.post(4, Q, [13.5, 13.25]);
              p.post(5, M, [9, 13.25]);
              p.post(6, B, [18.25, 8.5]);
              p.post(7, B, [4.5, 13.25]);
              if (outside) p.post(1, k ? S : M, [6.75, 2.25]);
              else p.post(8, S, [13.5, 4], [18.25, 4]);
              p.trap([11, 11], [6, 11], [16, 11]);
            } else p.trap([11, 7], [11, 10], [7, 10]);
            p.trap([2, y - 2], [1, y - 4]);
          });
          p.town(1, [x + 1.5, -y + 4 + (horn ? 2 : -4)], [x + 1.5, y - 4 - (horn ? 2 : -4)], [1, 0]);
        });
        const side = x - (horn ? 6 : 0);
        p.town(0, [-side, -y - 1.5], [side, -y - 1.5], [0, -1]);
        if (t >= 3) p.repeat(mirrorX, 2, () => p.town(2, [4, y + 1.5], [side, y + 1.5], [0, 1]));
      },
    },
  ],
};
