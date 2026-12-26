import { corner, flatten, length, minus, nearestOn, times, type Anchor } from './bezier.ts';
import type { Point } from './geometry.ts';

/** Knots repeated on each side of a closed curve, so that it has no seam where it starts. */
const WRAP = 8;

/** Points of a smooth curve through every knot, in order. */
export function smooth(knots: readonly Point[], closed: boolean): Point[] {
	return flatten(anchorsThrough(knots, closed), closed && knots.length > 2);
}

/** Which side of the curve `at` lies on: the number of the knot before it. Null when it isn't on it. */
export function segmentAt(
	knots: readonly Point[], closed: boolean, at: Point, reach: number
): number | null {
	const anchors = anchorsThrough(knots, closed);
	return nearestOn(anchors, closed && knots.length > 2, at, reach)?.segment ?? null;
}

/**
 * The smooth curve through every knot, as a path with handles. It is a cubic spline over
 * the square root of the distance between knots, which keeps it from swinging out where
 * some are close together. Its ends bend like a parabola.
 */
export function anchorsThrough(knots: readonly Point[], closed: boolean): Anchor[] {
	const n = knots.length;
	if (n < 3) return knots.map(corner);
	const around = closed ? WRAP : 0;
	const line = Array.from({ length: n + 2 * around }, (_, i) => knots[(((i - around) % n) + n) % n]!);
	const steps = line.slice(1).map((k, i) => Math.sqrt(Math.max(0.01, length(minus(line[i]!, k)))));
	const slopeX = slopes(line.map((k) => k.x), steps);
	const slopeY = slopes(line.map((k) => k.y), steps);
	return knots.map(({ x, y }, k) => {
		const i = k + around;
		const slope = { x: slopeX[i]!, y: slopeY[i]! };
		return {
			x, y,
			in: closed || k > 0 ? times(slope, -steps[i - 1]! / 3) : { x: 0, y: 0 },
			out: closed || k < n - 1 ? times(slope, steps[i]! / 3) : { x: 0, y: 0 }
		};
	});
}

/** How steep the curve is at each knot. */
function slopes(values: number[], steps: number[]): number[] {
	const bend = bends(values, steps);
	const last = values.length - 1;
	return values.map((value, i) => {
		// The last knot is seen from the piece before it, and every other from the one after.
		const [j, way] = i < last ? [i + 1, 1] : [i - 1, -1];
		const h = steps[Math.min(i, j)]! * way;
		return (values[j]! - value) / h - (h / 6) * (2 * bend[i]! + bend[j]!);
	});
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
