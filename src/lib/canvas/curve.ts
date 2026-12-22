import type { Point } from './geometry.ts';

/** Knots repeated on each side of a closed curve, so that it has no seam where it starts. */
const WRAP = 8;
/** Units of page between two points of the drawn curve. */
const STEP = 3;

/** Points of a smooth curve through every knot, in order. */
export function smooth(knots: readonly Point[], closed: boolean): Point[] {
	const n = knots.length;
	if (n < 3) return [...knots];
	if (!closed) return sample(knots, 0, n - 1);
	const wrapped = Array.from({ length: n + 2 * WRAP + 1 }, (_, i) => knots[(((i - WRAP) % n) + n) % n]!);
	return sample(wrapped, WRAP, WRAP + n);
}

/** Which side of the curve `at` lies on: the number of the knot before it. Null when it isn't on it. */
export function segmentAt(
	knots: readonly Point[], closed: boolean, at: Point, reach: number
): number | null {
	const points = smooth(knots, closed);
	let best = reach;
	let found: number | null = null;
	let segment = 0;
	for (const p of points) {
		const next = knots[(segment + 1) % knots.length]!;
		if (segment < knots.length - 1 && p.x === next.x && p.y === next.y) segment++;
		const d = Math.hypot(p.x - at.x, p.y - at.y);
		if (d <= best) [best, found] = [d, segment];
	}
	return found;
}

/**
 * A cubic spline over the square root of the distance between knots, which keeps it from
 * swinging out where some are close together. Its ends bend like a parabola.
 */
function sample(knots: readonly Point[], from: number, to: number): Point[] {
	const steps = knots.slice(1).map((k, i) => Math.sqrt(Math.max(0.01, between(knots[i]!, k))));
	const bendX = bends(knots.map((k) => k.x), steps);
	const bendY = bends(knots.map((k) => k.y), steps);
	const out: Point[] = [knots[from]!];
	for (let i = from; i < to; i++) {
		const [a, b, h] = [knots[i]!, knots[i + 1]!, steps[i]!];
		const pieces = Math.max(8, Math.min(400, Math.ceil(between(a, b) / STEP)));
		for (let k = 1; k < pieces; k++) {
			const v = k / pieces;
			const u = 1 - v;
			const p = ((u * u * u - u) * h * h) / 6;
			const q = ((v * v * v - v) * h * h) / 6;
			out.push({
				x: u * a.x + v * b.x + p * bendX[i]! + q * bendX[i + 1]!,
				y: u * a.y + v * b.y + p * bendY[i]! + q * bendY[i + 1]!
			});
		}
		out.push(b);
	}
	return out;
}

/** The second derivative at each knot, with the first and last like their neighbors'. */
function bends(values: number[], steps: number[]): number[] {
	const last = values.length - 1;
	const diagonal: number[] = [0];
	const right: number[] = [0];
	for (let i = 1; i < last; i++) {
		const [before, after] = [steps[i - 1]!, steps[i]!];
		let d = 2 * (before + after);
		if (i === 1) d += before;
		if (i === last - 1) d += after;
		let r = 6 * ((values[i + 1]! - values[i]!) / after - (values[i]! - values[i - 1]!) / before);
		if (i > 1) {
			const k = before / diagonal[i - 1]!;
			d -= k * before;
			r -= k * right[i - 1]!;
		}
		diagonal.push(d);
		right.push(r);
	}
	const out = new Array<number>(last + 1).fill(0);
	for (let i = last - 1; i > 0; i--) {
		out[i] = (right[i]! - (i < last - 1 ? steps[i]! * out[i + 1]! : 0)) / diagonal[i]!;
	}
	out[0] = out[1]!;
	out[last] = out[last - 1]!;
	return out;
}

const between = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
