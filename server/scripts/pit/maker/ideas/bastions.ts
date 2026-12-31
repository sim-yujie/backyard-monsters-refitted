import { B, M, Q, S, mirrorX, mirrorY, turn, type Idea } from "../board.js";

export const bastions: Idea = {
  name: "bastions",
  says: "Four corner towers of wall jut out and cover each other.",
  designs: [
    {
      name: "star",
      idea: "Four bastions jut out, and two of them reach every approach.",
      answer: "Take one bastion head-on to break the crossfire, then push into the middle from there.",
      from: 3,
      draw: (p) => {
        const t = p.size;
        const h = t >= 2 ? 5 : 3;
        const c = 9 + h;
        const link = t >= 3 && p.pick(true, false);
        p.ring(-9, -9, 9, 9);
        p.hall = [-4.25, -4.25];
        if (p.guards > 1) {
          p.compound([4.25, -4.25]);
          p.compound([-4.25, 4.25]);
          p.post(1, S, [6.25, 6.25], [2.25, 2.25]);
          p.post(3, M, [6.25, 2.25], [2.25, 6.25]);
        } else {
          p.compound([4.25, 4.25]);
          p.post(1, S, [6.25, -6.25], [-6.25, 6.25]);
          p.post(3, M, [2.25, -2.25], [-2.25, 2.25]);
          p.post(5, S, [6.25, -2.25], [2.25, -6.25], [-6.25, 2.25], [-2.25, 6.25]);
        }
        p.repeat(turn, 4, (i) => {
          p.ring(c - h, c - h, c + h, c + h);
          if (h === 5) {
            p.post(0, i % 2 ? Q : B, [c + 2, c + 2]);
            p.post(2, i % 2 ? M : S, [c - 2, c + 2], [c + 2, c - 2]);
            p.post(6, B, [c - 2, c - 2]);
          } else {
            p.post(0, i % 2 ? Q : B, [c, c]);
            p.post(4, S, [c + 5.5, c], [c, c + 5.5]);
          }
          p.trap([c + h + 2, c + h + 2], [c + h + 2, c], [c, c + h + 2]);
          if (link) p.wall([-5, 23], [-5, 22], [5, 22], [5, 23]);
          p.town(0, [-8.5, 10.25], [8.5, 10.25], [0, 1]);
          // Only when the four pockets are full.
          p.town(1, [c + h + 1.5, c - h], [c + h + 1.5, c + h], [1, 0]);
          p.trap([0, link ? 24 : 21], [-4, link ? 24 : 21], [4, link ? 24 : 21]);
        });
      },
    },
    {
      name: "castle",
      idea: "A castle with four corner towers, a gun yard behind the front gate, and a back gate.",
      answer: "The front gate leads into a small yard full of guns. Go round to the little back gate, right behind the Under Hall.",
      from: 16,
      draw: (p) => {
        const gate = p.pick(2, 3);
        p.hall = [0, -10];
        p.wall([-13, 12], [13, 12]);
        p.wall([-13, -17], [13, -17]);
        p.gate([-2, -17], [2, -17]);
        p.gate([-gate, 12], [gate, 12]);
        p.wall([-17, -4], [17, -4]);
        p.gate([-gate, -4], [gate, -4]);
        p.repeat(mirrorX, 2, () => {
          p.compound([8.5, -10]);
          p.wall([17, -13], [17, 8]);
          p.repeat(mirrorY, 2, (k) => {
            const y = k ? 17 : 12;
            p.ring(13, y - 4, 21, y + 4);
            // Open to the yard inside.
            p.gate([13, y - 4], [13, y - 1]);
            p.gate([13, y - 4], [16, y - 4]);
            p.post(0, k ? B : M, [18.75, y + 1.75]);
            p.post(1, S, [15.25, y - 1.75]);
            p.post(2, k ? Q : B, [15.25, y + 1.75], [18.75, y - 1.75]);
          });
          p.post(0, S, [5.5, -1]);
          p.post(1, M, [9.75, -1]);
          p.post(3, Q, [14, -1]);
          p.post(3, B, [5.5, 9]);
          p.post(4, S, [9.75, 9]);
          p.post(5, M, [14, 4]);
          p.post(2, S, [9.75, 4]);
          p.post(4, Q, [5.5, 4]);
          p.trap([1, 14], [3, 16], [1, 9], [2, 6], [1, 2], [6, 14], [9, 15], [5, 18], [23, 18], [23, 11], [16, 18]);
          p.town(1, [18.5, -11.5], [18.5, 6.5], [1, 0]);
        });
        p.town(0, [-11.5, -18.5], [11.5, -18.5], [0, -1]);
      },
    },
  ],
};
