import { B, M, Q, S, turn, type Idea } from "../board.js";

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
        p.compound([4.25, 4.25]);
        p.post(1, S, [6.25, -6.25], [-6.25, 6.25]);
        p.post(3, M, [2.25, -2.25], [-2.25, 2.25]);
        p.post(5, S, [6.25, -2.25], [2.25, -6.25], [-6.25, 2.25], [-2.25, 6.25]);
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
          p.trap([0, link ? 24 : 21], [-4, link ? 24 : 21], [4, link ? 24 : 21]);
        });
      },
    },
  ],
};
