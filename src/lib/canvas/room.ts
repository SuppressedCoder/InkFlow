import type { Point, Rect } from './geometry.ts';
import { fitOnSheet, type Paper } from './paper.ts';

/** Kept free beside something new. */
const SIDE = 12;
/** Kept free below it. */
const BELOW = 24;

/**
 * The first place from `from` down where something of this size covers nothing, with `above` kept
 * free over it, and on one sheet if it fits on one. `lowestIn` says how far down the things in an
 * area reach, or null if there are none.
 */
export function findRoom(
	from: Point,
	{ w, h }: { w: number; h: number },
	above: number,
	paper: Paper | null,
	lowestIn: (area: Rect) => number | null
): Point {
	const { x } = from;
	let y = from.y + above;
	for (;;) {
		y = fitOnSheet(paper, y, h);
		const lowest = lowestIn({ x: x - SIDE, y: y - above, w: w + 2 * SIDE, h: above + h + BELOW });
		if (lowest === null) return { x, y };
		// What only touches the area is in it too, so one more keeps this going.
		y = lowest + above + 1;
	}
}
