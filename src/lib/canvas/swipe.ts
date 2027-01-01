import type { Point } from './geometry.ts';

/** How far a finger goes before the page moves, so that a tap leaves the page alone. */
const SLOP = 6;
/** How many times as far it has to go one way as the other for the page to stay on that line. */
const STRAIGHT = 2;
/** How far it may stray from the line before the page goes wherever the finger does. */
const STRAY = 64;
/** How much of the end of a swipe tells its speed, in milliseconds. */
const LATELY = 90;
/** Slower than this, in pixels per millisecond, a finger has put the page where it wants it. */
const SLOWEST = 0.15;
const FASTEST = 6;

/** One finger that moves the page, or a pen with the Hand tool. */
export class Swipe {
	private from: Point;
	private last: Point;
	/** The one direction that the page moves in, or null if it is free. Undefined at the start. */
	private line: 'x' | 'y' | null | undefined;
	private trail: { at: Point; time: number }[];

	/** With `free`, as for the Hand tool, the page goes wherever it is taken, from the first pixel on. */
	constructor(at: Point, time: number, free = false) {
		this.from = this.last = at;
		this.trail = [{ at, time }];
		if (free) this.line = null;
	}

	/** How far the page goes with this step of the finger. */
	to(at: Point, time: number): Point {
		const way = { x: Math.abs(at.x - this.from.x), y: Math.abs(at.y - this.from.y) };
		this.trail = [...this.trail.filter((p) => time - p.time <= LATELY), { at, time }];
		if (this.line === undefined) {
			const far = Math.hypot(way.x, way.y);
			if (far < SLOP) return { x: 0, y: 0 };
			this.line = way.y > way.x * STRAIGHT ? 'y' : way.x > way.y * STRAIGHT ? 'x' : null;
			// The page sets off from where the finger was by then, without a jump.
			const k = SLOP / far;
			this.last = { x: this.from.x + (at.x - this.from.x) * k, y: this.from.y + (at.y - this.from.y) * k };
		} else if (this.line && way[this.line === 'x' ? 'y' : 'x'] > STRAY) this.line = null;
		const step = { x: at.x - this.last.x, y: at.y - this.last.y };
		this.last = at;
		return this.onLine(step);
	}

	/** How fast the page was going when the finger left it, in pixels per millisecond. */
	speed(time: number): Point {
		const trail = this.trail.filter((p) => time - p.time <= LATELY);
		const [first, last] = [trail[0], trail.at(-1)];
		// A finger that came to rest before it left, or only brushed the page, leaves it there.
		if (this.line === undefined || !first || !last || last.time - first.time < 8) return { x: 0, y: 0 };
		const over = Math.max(last.time - first.time, time - first.time);
		const v = this.onLine({ x: (last.at.x - first.at.x) / over, y: (last.at.y - first.at.y) / over });
		const fast = Math.hypot(v.x, v.y);
		const k = fast < SLOWEST ? 0 : Math.min(1, FASTEST / fast);
		return { x: v.x * k, y: v.y * k };
	}

	private onLine({ x, y }: Point): Point {
		return { x: this.line === 'y' ? 0 : x, y: this.line === 'x' ? 0 : y };
	}
}

/** How far a flick goes: as far as its first speed would take it in this many milliseconds. */
export const COAST_MS = 380;

/** How long it takes until something that was let go at a speed comes to rest `way` further on. */
export const coastTime = (way: number, speed: number): number =>
	speed === 0 ? 0 : 4 * Math.abs(way / speed);

/** How far it has come after `t` milliseconds. It starts out as fast as it was. */
export function coasted(way: number, speed: number, t: number): number {
	const time = coastTime(way, speed);
	return t >= time ? way : way * (1 - (1 - t / time) ** 4);
}
