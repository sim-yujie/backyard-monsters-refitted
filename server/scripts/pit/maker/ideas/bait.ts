import { B, M, Q, S, mirrorX, swap, type Idea } from "../board.js";

export const bait: Idea = {
  name: "bait",
  says: "Treasure stands in the open between hidden towers.",
  designs: [
    {
      name: "fangs",
      idea: "Two fangs guard a tempting Resource Pod.",
      answer: "Start behind a fang and knock out its towers before going for the Pod.",
      draw: (p) => {
        const t = p.size;
        const tip = 12 + 4 * Math.min(t, 3);
        const hook = p.pick(0, 1);
        p.compound([-10, -10]);
        p.repeat(swap, 2, () => {
          p.wall([-5, 2], [-5, 5], [5, 5], [5, tip], [hook ? -2 : 0, tip], [hook ? -2 : 0, tip - (hook && t ? 3 : 1)]);
          p.post(0, S, [2, 8]);
          p.post(1, B, [-2.25, 8]);
          p.post(2, M, [-8, 2]);
          p.post(3, S, [-8, -2.25]);
          p.trap([6, 7], [7, 9], [7, 11]);
          for (let i = 0; i < Math.min(t, 3); i++) {
            const y = 12.25 + 4.25 * i;
            p.post(3 + i * 2, i % 2 ? S : Q, [2.25, y]);
            if (i || !hook) p.post(6 + i * 2, B, [-6.75, y - 0.25]);
            p.trap([6, y + 0.75], [8, y + 1.75]);
          }
          if (t) p.wall([-5, 2], [-5, -5]);
          if (t >= 2) {
            p.wall([-10, 5], [-10, tip - 1], [-7, tip - 1]);
            p.post(4, M, [-13, 3], [-13, 7.25]);
            p.post(7, S, [-13, 11.5]);
          }
          if (t >= 3) p.post(9, Q, [-13, 15.75]);
          if (!t || (t === 1 && hook)) p.store([-4.75, 12.5]);
          p.town(0, [t >= 2 ? -16 : -15, -14], [t >= 2 ? -16 : -15, t ? 10 : 2], [-1, 0]);
        });
        p.prize([10.5, 10.5]);
        if (t >= 2) p.prize([15, 10.5], [10.5, 15]);
        if (p.guards > 1) p.compound([-20, -20]);
      },
    },
    {
      name: "horseshoe",
      idea: "An open horseshoe with a trap carpet between its two arms.",
      answer: "Leave the open mouth alone. Break through the closed back wall, behind the Under Hall.",
      draw: (p) => {
        const t = p.size;
        const long = 11 + 4 * Math.min(t, 3);
        const wide = t >= 3 ? 9 : 5;
        const x = 5 + wide + 1;
        const lip = p.pick(0, 2);
        // Two Compounds: one on each side of the Under Hall.
        const two = p.guards > 1 && wide === 9;
        p.hall = two ? [0, -6] : [-4.5, -6];
        p.compound([two ? 9.25 : 4.5, -6]);
        if (two) p.compound([-9.25, -6]);
        p.repeat(mirrorX, 2, () => {
          // The back, and an arm with a room for guns all along the mouth.
          p.wall([0, -11], [x, -11], [x, long], [5, long], [5, -1], [0, -1]);
          if (lip) p.wall([5, long], [5 - lip, long]);
          for (let y = 1.75, i = 0; y < long - 2; y += 4.25, i++) {
            p.post(i, i % 2 ? Q : B, [wide === 9 ? 7.5 : 8, y]);
            if (wide === 9) p.post(i + 3, i % 2 ? S : M, [11.75, y]);
          }
          if (wide === 9 && !two) p.post(2, S, [11.75, -2.75], [11.75, -7.25]);
          p.trap([1, 2], [3, 4], [1, 6]);
          for (let y = 13; y < long; y += 3) p.trap([1, y], [3, y + 1]);
          p.post(1, M, [x + 3, -7]);
          p.post(4, S, [x + 3, -2.75]);
          p.town(1, [x + 1.5, 0], [x + 1.5, long], [1, 0]);
        });
        p.prize([0, 9.5]);
        if (t >= 2) p.prize([0, 14]);
        p.town(0, [-x, -12.5], [x, -12.5], [0, -1]);
      },
    },
    {
      name: "court",
      idea: "Treasure in an open court, guns hidden behind both its walls.",
      answer: "The court is mined and both its walls hide guns. Those guns are open on the outside: take one side from there first.",
      draw: (p) => {
        const t = p.size;
        const half = 8 + (t >= 3 ? 4 : 0);
        // Two Compounds: one on each side of the Under Hall, and the guns closer in, three deep.
        const two = p.guards > 1;
        const end = two ? 17 : 12 + 4 * Math.min(t, 3);
        p.hall = two ? [0, -7] : [-4.75, -7];
        p.compound([two ? 9.25 : 4.75, -7]);
        if (two) p.compound([-9.25, -7]);
        const w = 14;
        p.wall([-w, -12], [w, -12], [w, -2], [-w, -2], [-w, -12]);
        if (two) p.gate([-2, -12], [2, -12]);
        p.repeat(mirrorX, 2, () => {
          p.wall([half, -2], [half, end]);
          if (p.size) p.wall([half, end], [half - 2, end]);
          if (!two) {
            p.post(0, S, [11.25, -4.75]);
            p.post(2, M, [11.25, -9.25]);
          }
          for (let y = 1.5, i = 0; y < end; y += 4.25, i++) {
            p.post(1 + i, i % 2 ? Q : B, [half + 2.75, y]);
            if (t >= 2) p.post(4 + i, i % 2 ? M : S, [half + 7, y]);
            if (two) p.post(2 + i, i % 2 ? S : M, [half + 11.25, y]);
          }
          p.trap([half - 1, end - 2], [half - 3, end], [half - 5, end - 2]);
          p.trap([half - 1, 2], [half - 1, 6], [2, end - 1]);
          if (two) {
            p.post(3, S, [w + 2.5, -4.75]);
            p.post(4, M, [w + 2.5, -9.25]);
            p.post(5, B, [w + 6.75, -4.75]);
            p.post(6, Q, [w + 6.75, -9.25]);
          }
          p.town(1, [w + (two ? 9 : 1.5), -12], [w + (two ? 9 : 1.5), -2], [1, 0]);
        });
        p.prize([-2.25, 4], [2.25, 4]);
        p.big([0, 9]);
        if (t >= 3) p.prize([-6.75, 4], [6.75, 4]);
        p.town(0, [-w, -13.5], [w, -13.5], [0, -1]);
      },
    },
  ],
};
