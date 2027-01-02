import type { InkPoint } from './stroke.ts';

/** More than this for one bit of the line is never needed. */
const MOST = 16;

/**
 * The points of a curve from `b` to `c`, without these two, no more than `gap` apart. A fast pen
 * reports points that are far apart, and straight lines between them would show. `a` and `d` are
 * the points before and after, as far as there are any.
 */
export function between(a: InkPoint | undefined, b: InkPoint, c: InkPoint, d: InkPoint | undefined, gap: number): InkPoint[] {
	const far = Math.hypot(c[0] - b[0], c[1] - b[1]);
	const count = Math.min(MOST, Math.ceil(far / gap));
	if (count < 2) return [];
	// A centripetal Catmull-Rom curve, which makes no loops at corners.
	const apart = (p: InkPoint, q: InkPoint) => Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1]));
	const here = apart(b, c);
	const before = a ? apart(a, b) : 0;
	const after = d ? apart(c, d) : 0;
	const slope = (i: 0 | 1, p: InkPoint | undefined, q: InkPoint, r: InkPoint | undefined, t: number, u: number) => {
		const [one, two] = [p && t > 0 ? (q[i] - p[i]) / t : null, r && u > 0 ? (r[i] - q[i]) / u : null];
		if (one === null || two === null) return null;
		return ((one * u + two * t) / (t + u)) * here;
	};
	const axis = (i: 0 | 1) => {
		const way = c[i] - b[i];
		const [from, to] = [slope(i, a, b, c, before, here), slope(i, b, c, d, here, after)];
		// An end without a neighbor goes on in the bend of the other end.
		const m0 = from ?? (to === null ? way : 2 * way - to);
		const m1 = to ?? (from === null ? way : 2 * way - from);
		return (t: number) => {
			const s = 1 - t;
			return b[i] + way * t * t * (3 - 2 * t) + m0 * t * s * s - m1 * t * t * s;
		};
	};
	const [x, y] = [axis(0), axis(1)];
	return Array.from({ length: count - 1 }, (_, i) => {
		const t = (i + 1) / count;
		return [x(t), y(t), b[2] + (c[2] - b[2]) * t];
	});
}
