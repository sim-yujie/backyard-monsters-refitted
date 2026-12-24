/** A share of full health in percent, to a tenth: 0.03 is 3, 0.025 is 2.5. */
export const mistPercent = (share: number): number => Math.round(share * 1000) / 10;
