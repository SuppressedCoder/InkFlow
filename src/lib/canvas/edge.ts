import type { Point, Rect } from './geometry.ts';

/** How close to an edge of the view something is held for the page to come along, in pixels. */
const NEAR = 36;
/** How fast the page goes with the pointer right on the edge, in pixels per millisecond, and past it. */
const SPEED = 0.7;
const FASTEST = 1.8;
/** How long the page waits before it sets off, and until it has its full speed, in milliseconds. */
const WAIT = 180;
const RISE = 400;

/** How fast the page comes along while something is held at a place of the view. */
export function edgeSpeed(at: Point, view: Rect): Point {
	const along = (at: number, first: number, last: number) => {
		const out = Math.max(0, at - (last - NEAR)) - Math.max(0, first + NEAR - at);
		return Math.sign(out) * Math.min(FASTEST, SPEED * (out / NEAR) ** 2);
	};
	return { x: along(at.x, view.x, view.x + view.w), y: along(at.y, view.y, view.y + view.h) };
}

/** How much of that speed it has after so long, so that things can also be put down by the edge. */
export const setOff = (ms: number): number => Math.max(0, Math.min(1, (ms - WAIT) / RISE));
