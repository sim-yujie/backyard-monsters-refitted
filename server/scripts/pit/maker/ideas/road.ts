import { B, M, Q, S, mirrorX, mirrorY, opposite, type Idea } from "../board.js";

export const road: Idea = {
  name: "road",
  says: "An open road leads to the Under Hall, lined with guns.",
  designs: [
    {
      name: "canal",
      idea: "Two straight roads to the Under Hall run between banks of guns.",
      answer: "Land on a bank and clear its guns before sending troops down the road.",
      draw: (p) => {
        const t = p.size;
        const long = 12 + 4 * Math.min(t, 4);
        const lip = p.pick(true, false);
        p.repeat(opposite, 2, (i) => {
          p.wall([-long, 5], [long, 5], [long, 11], [lip ? long - 3 : long - 1, 11]);
          if (lip) p.wall([-long, 5], [-long, 8]);
          p.post(0, S, [0, 8]);
          p.post(1, Q, [4.5, 8]);
          p.post(2, M, [-4.5, 8]);
          p.post(3, B, [8.75, 8], [-8.75, 8]);
          p.prize([9, 0]);
          p.trap([6, 0], [8, 3], [8, -3]);
          for (let k = 0; k < t; k++) {
            const x = 13 + k * 4.25;
            if (x + 2 > long - 0.5) break;
            p.post(4 + k, k % 2 ? M : S, [x, 8], [-x, 8]);
            p.trap([Math.round(x), 3], [Math.round(x) + 1, -3]);
          }
          // A room on the back of each bank: the Compound's, and the guns'.
          p.wall([-10, 11], [-5, 11], [-5, 20], [5, 20], [5, 11], [10, 11]);
          if (i === 0) p.compound([0, 15.25]);
          else {
            p.post(1, M, [2.25, 13], [-2.25, 13]);
            p.post(4, S, [2.25, 17.25], [-2.25, 17.25]);
          }
          p.repeat(mirrorX, 2, () => p.town(0, [6.5, 12.5], [long + 2, 12.5], [0, 1]));
        });
      },
    },
    {
      name: "avenue",
      idea: "One open road through the fortress, straight to the Under Hall.",
      answer: "The road is the trap: mines underfoot, guns behind both walls. Send a few cheap monsters down it, or break into a wing from the side.",
      from: 3,
      draw: (p) => {
        const t = p.size;
        const cols = t >= 3 ? 3 : 2;
        const w = cols === 3 ? 19 : 14;
        const rows = t >= 2 ? 5 : 4;
        const end = Math.ceil(rows * 4.25 - 1) + 1;
        const tooth = p.pick(true, false);
        p.ring(-w, -13, w, end);
        p.gate([-3, end], [3, end]);
        p.hall = [0, -8];
        p.compound([-9.5, -8]);
        p.repeat(mirrorX, 2, (i) => {
          p.wall([5, -13], [5, -3], [4, -3], [4, end]);
          p.wall([5, -3], [w, -3]);
          if (tooth) p.wall([4, end], [4, end + 3], [8, end + 3], [8, end]);
          for (let r = 0; r < rows; r++) {
            const y = 0 + r * 4.25;
            p.post(r % 2, r % 2 ? Q : B, [6.75, y]);
            p.post(2 + (r % 2), r % 2 ? S : M, [11.25, y]);
            if (cols === 3) p.post(5 + (r % 2), r % 2 ? B : S, [15.75, y]);
          }
          if (cols === 3) p.post(2, S, [16.25, -5.75], [16.25, -10.25]);
          // The room across from the Compound's is the treasury.
          if (i === 0) p.prize([7.5, -10], [11.5, -10], [7.5, -6], [11.5, -6]);
          p.town(2, [w + 1.5, -13], [w + 1.5, end], [1, 0]);
        });
        for (let y = end; y > -2; y -= 3) p.trap([-2, y], [2, y], [0, y - 1]);
        p.town(1, [-w, -14.5], [w, -14.5], [0, -1]);
      },
    },
    {
      name: "jaws",
      idea: "Two long jaws of guns, and the Under Hall down the throat.",
      answer: "Do not walk into the mouth. Break into one jaw from the outside, or come from behind the throat.",
      from: 16,
      draw: (p) => {
        const bite = p.pick([-12, -4, 4, 12], [-8, 0, 8, 16]);
        p.hall = [-26, 0];
        p.repeat(mirrorY, 2, (k) => {
          p.ring(-20, 6, 20, 16);
          p.wall([-20, 10], [-33, 10], [-33, 0]);
          for (const x of bite) p.wall([x, 6], [x, 4]);
          p.compound([-15.25, 11]);
          for (const [i, x] of [-8.75, -4.5, -0.25, 4, 8.25, 12.5, 17].entries()) {
            p.post(i % 3, [S, M, B][(i + k) % 3]!, [x, 8.75]);
            p.post(3 + (i % 3), [Q, S, B, M][(i + k) % 4]!, [x, 13.25]);
          }
          p.post(1, S, [-28, 6.25]);
          p.post(4, M, [-23.75, 6.25]);
          p.town(0, [-20, 17.5], [20, 17.5], [0, 1]);
          for (let x = -14; x <= 18; x += 4) p.trap([x, 2], [x + 2, 0]);
        });
      },
    },
  ],
};
