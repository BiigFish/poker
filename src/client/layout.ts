/** Places on the roulette layout, whichever way it lies. */
import type { Spot } from "./Stage.tsx";

/** From percent of the layout as it is stored, along and across the numbers, to percent of it on screen. */
export const toScreen = ({ x, y }: Spot, tall: boolean): Spot => tall ? { x: 100 - y, y: x } : { x, y };
export const fromScreen = ({ x, y }: Spot, tall: boolean): Spot => tall ? { x: y, y: 100 - x } : { x, y };
