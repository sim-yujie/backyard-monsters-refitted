import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const gatehouse: Idea = {
  name: "gatehouse",
  says: "A great hall behind two gate towers.",
  designs: [
    {
      name: "carpet",
      idea: "Moloch's great hall: two gate towers and a carpet of mines all the way to the Under Hall.",
      answer: "The gate towers and the guns behind them watch the carpet. Go round: the back gate stands right behind the Under Hall.",
      from: 16,
      draw: (p) => {
        const step = p.pick(0, 2);
        p.hall = [0, -9];
        p.repeat(mirrorX, 2, () => {
          p.wall([4, -15], [21, -15], [21, 19], [11, 19], [11, 11], [4, 11]);
          p.wall([11, 11], [11, 9], [21, 9]);
          // The towers' front may stand a step forward at the corners.
          if (step) p.wall([21, 17], [23, 17], [23, 21], [19, 21], [19, 19]);
          p.compound([12.5, -6.25]);
          p.post(0, S, [13.75, 16.25]);
          p.post(0, B, [18.25, 16.25]);
          p.post(1, M, [18.25, 11.75]);
          p.post(3, Q, [13.75, 11.75]);
          p.post(1, B, [6, 8.25]);
          p.post(2, S, [6, 4]);
          p.post(4, Q, [10.25, 4]);
          p.post(5, S, [18.75, 4]);
          p.post(6, B, [14.5, 4]);
          p.post(2, M, [6, -0.25]);
          p.post(6, S, [14.5, -0.25]);
          p.post(8, Q, [10.25, -0.25], [18.75, -0.25]);
          p.post(5, B, [6, -4.5]);
          p.post(7, S, [6, -8.75]);
          p.post(9, B, [18.75, -4.5], [18.75, -8.75]);
          p.post(9, S, [6, -12.75], [10.25, -12.75], [14.5, -12.75], [18.75, -12.75]);
          p.trap([1, 20], [3, 18], [1, 16], [3, 14], [1, 12], [3, 10], [1, 8], [3, 6], [1, 4], [3, 2], [1, 0], [3, -2], [1, -3], [8, 14], [6, 16], [8, 18], [6, 20], [1, -17], [3, -18]);
          p.town(1, [22.5, -15], [22.5, 14], [1, 0]);
          p.town(0, [5, -16.5], [21, -16.5], [0, -1]);
        });
      },
    },
  ],
};
