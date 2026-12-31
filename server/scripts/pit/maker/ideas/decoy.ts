import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const decoy: Idea = {
  name: "decoy",
  says: "A big loud fort in front, the Under Hall in a small one behind.",
  designs: [
    {
      name: "false-front",
      idea: "The big fort is a decoy; the Under Hall hides behind it.",
      answer: "Leave the big front fort alone and drop on the small one at the back.",
      draw: (p) => {
        const t = p.size;
        const w = t >= 2 ? 14 : 10;
        const top = t >= 3 ? 24 : t >= 1 ? 19 : 15;
        const crown = p.pick(true, false);
        // Two Compounds: one on each side of the Under Hall, in a longer fort.
        const wide = p.guards > 1 ? 4 : 0;
        p.ring(-10 - wide, -15, 10 + wide, -5);
        if (wide) {
          p.hall = [0, -10];
          p.compound([-9.25, -10]);
          p.compound([9.25, -10]);
        } else {
          p.hall = [-4.75, -10];
          p.compound([4.75, -10]);
        }
        p.ring(-w, 1, w, top);
        p.gate([-3, top], [3, top]);
        p.repeat(mirrorX, 2, () => {
          if (crown && t) p.wall([w, top], [w, top + 3], [w - 4, top + 3], [w - 4, top]);
          if (crown && t) p.wall([3, top], [3, top + 3]);
          for (let y = 4, k = 0; y + 2 < top; y += 4.25, k++) {
            p.post(k % 2, k % 2 ? Q : B, [w - 2.75, y]);
            if (w > 10) p.post(3 + (k % 2), k % 2 ? S : Q, [w - 7, y]);
          }
          p.post(2, S, [13 + wide, -7.75]);
          p.post(3, M, [13 + wide, -12.25]);
          if (t >= 2) p.post(5, S, [17.25 + wide, -7.75], [17.25 + wide, -12.25]);
          p.prize([2.25, 6]);
          if (t >= 3) p.prize([2.25, 10.5]);
          for (let y = top - 1; y > (t >= 3 ? 13 : 9); y -= 3) p.trap([1, y], [3, y - 1]);
          p.trap([1, top + 2], [2, top + 4], [w - 1, -2], [7, -2], [3, -2]);
          p.town(1, [w + 1.5, 1], [w + 1.5, top], [1, 0]);
        });
        p.town(0, [-14 - wide, -16.5], [14 + wide, -16.5], [0, -1]);
      },
    },
    {
      name: "shells",
      idea: "Three forts that look the same. Only one hides the Under Hall.",
      answer: "The other two only hold guards. Look first, then drop everything on the right fort.",
      from: 16,
      draw: (p) => {
        const real = p.pick(-1, 0, 1);
        [-1, 0, 1].forEach((n) => {
          const c = n * 20;
          p.ring(c - 8, -8, c + 8, 8);
          if (n === real) p.hall = [c, 0];
          else p.compound([c, 0]);
          p.post(0, S, [c - 5.75, -5.75], [c + 5.75, 5.75]);
          p.post(1, M, [c + 5.75, -5.75], [c - 5.75, 5.75]);
          p.post(2, B, [c - 2, 5.75], [c + 2, -5.75]);
          p.post(3, Q, [c + 2, 5.75], [c - 2, -5.75]);
          p.post(4, S, [c - 5.75, 2], [c + 5.75, -2]);
          p.post(5, B, [c - 5.75, -2], [c + 5.75, 2]);
          for (let x = -7; x <= 7; x += 3.5) p.trap([c + Math.round(x), 10 + (Math.round(x) % 2)]);
          for (const y of [-6, -2, 2, 6]) if (n) p.trap([c - n * 10, y]);
        });
        p.town(0, [-28, -9.5], [28, -9.5], [0, -1]);
        p.town(1, [-26, 13], [26, 13], [0, 1]);
      },
    },
  ],
};
