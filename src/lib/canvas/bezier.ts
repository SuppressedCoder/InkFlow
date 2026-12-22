import type { Point } from './geometry.ts';

/**
 * A point of a path with two handles, measured from the point. The line leaves toward
 * `out` and arrives from `in`. A handle of no length makes that side straight.
 */
export interface Anchor extends Point {
	in: Point;
	out: Point;
}

/** Units of page between two points of the drawn line. */
const STEP = 3;
const NONE: Point = { x: 0, y: 0 };

export const corner = ({ x, y }: Point): Anchor => ({ x, y, in: NONE, out: NONE });
export const length = (p: Point) => Math.hypot(p.x, p.y);
export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const times = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });

/** Whether the line runs through the point without a corner. */
export function isSmooth({ in: a, out: b }: Anchor): boolean {
	const size = length(a) * length(b);
	return size > 1e-6 && a.x * b.x + a.y * b.y < 0 && Math.abs(a.x * b.y - a.y * b.x) < size * 0.01;
}

/** The nearest direction that is a multiple of 45 degrees, as Shift asks for. */
export function straighten(p: Point): Point {
	const turn = Math.round(Math.atan2(p.y, p.x) / (Math.PI / 4)) * (Math.PI / 4);
	const along = p.x * Math.cos(turn) + p.y * Math.sin(turn);
	return { x: Math.cos(turn) * along, y: Math.sin(turn) * along };
}

/** Pulls one handle. On a smooth point the other one turns with it, unless `alone` is set. */
export function pullHandle(anchor: Anchor, side: 'in' | 'out', to: Point, alone: boolean): Anchor {
	const other = side === 'in' ? 'out' : 'in';
	const next = { ...anchor, [side]: to };
	const size = length(to);
	if (!alone && size > 0) next[other] = times(to, -length(anchor[other]) / size);
	return next;
}

type Segment = [a: Point, b: Point, c: Point, d: Point];

/** The curve from the anchor at `i` to the next one, as its four control points. */
function segment(anchors: readonly Anchor[], i: number): Segment {
	const a = anchors[i]!;
	const d = anchors[(i + 1) % anchors.length]!;
	return [a, plus(a, a.out), plus(d, d.in), d];
}

const count = (anchors: readonly Anchor[], closed: boolean) =>
	anchors.length < 2 ? 0 : anchors.length - (closed ? 0 : 1);

function pointAt([a, b, c, d]: Segment, t: number): Point {
	const u = 1 - t;
	const [i, j, k, l] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
	return { x: i * a.x + j * b.x + k * c.x + l * d.x, y: i * a.y + j * b.y + k * c.y + l * d.y };
}

/** Calls `visit` for points along the whole path, with the segment and how far along it is. */
function walk(
	anchors: readonly Anchor[], closed: boolean, straight: boolean,
	visit: (p: Point, i: number, t: number) => void
): void {
	for (let i = 0; i < count(anchors, closed); i++) {
		const curve = segment(anchors, i);
		const [a, b, c, d] = curve;
		const size = length(minus(b, a)) + length(minus(c, b)) + length(minus(d, c));
		const bent = length(minus(b, a)) + length(minus(d, c)) > 0;
		const pieces = bent || straight ? Math.max(8, Math.min(400, Math.ceil(size / STEP))) : 1;
		for (let k = 1; k < pieces; k++) visit(pointAt(curve, k / pieces), i, k / pieces);
		visit({ x: d.x, y: d.y }, i, 1);
	}
}

/** Points along the path, close enough together to draw it with straight pieces. */
export function flatten(anchors: readonly Anchor[], closed: boolean): Point[] {
	const out: Point[] = anchors.slice(0, 1).map(({ x, y }) => ({ x, y }));
	walk(anchors, closed, false, (p) => out.push(p));
	return out;
}

/** The place on the path nearest to `at`, or null when none is within `reach`. */
export function nearestOn(
	anchors: readonly Anchor[], closed: boolean, at: Point, reach: number
): { segment: number; t: number } | null {
	let best = reach;
	let found: { segment: number; t: number } | null = null;
	walk(anchors, closed, true, (p, i, t) => {
		const d = length(minus(p, at));
		if (d <= best) [best, found] = [d, { segment: i, t }];
	});
	return found;
}

/** Adds an anchor on the path without changing its shape. */
export function split(anchors: readonly Anchor[], i: number, t: number): Anchor[] {
	const [a, b, c, d] = segment(anchors, i);
	const between = (p: Point, q: Point) => plus(times(p, 1 - t), times(q, t));
	const [ab, bc, cd] = [between(a, b), between(b, c), between(c, d)];
	const [before, after] = [between(ab, bc), between(bc, cd)];
	const at = between(before, after);
	const straight = length(minus(b, a)) + length(minus(d, c)) === 0;
	const added = straight ? corner(at) : { ...at, in: minus(before, at), out: minus(after, at) };
	const next = [...anchors];
	const end = (i + 1) % anchors.length;
	next[i] = { ...next[i]!, out: times(next[i]!.out, t) };
	next[end] = { ...next[end]!, in: times(next[end]!.in, 1 - t) };
	next.splice(i + 1, 0, added);
	return next;
}

/** The same path from its other end. */
export const reversed = (anchors: readonly Anchor[]): Anchor[] =>
	anchors.map((a) => ({ ...a, in: a.out, out: a.in })).reverse();

/** Turns a smooth point into a corner, and a corner into a smooth point. */
export function toggleCorner(anchors: readonly Anchor[], closed: boolean, i: number): Anchor[] {
	const anchor = anchors[i]!;
	if (isSmooth(anchor)) return anchors.with(i, corner(anchor));
	const n = anchors.length;
	const before = i > 0 || closed ? anchors[(i - 1 + n) % n] : undefined;
	const after = i < n - 1 || closed ? anchors[(i + 1) % n] : undefined;
	// The line passes the point in the direction that leads from one neighbor to the other.
	const way = minus(after ?? anchor, before ?? anchor);
	const size = length(way);
	if (size === 0) return [...anchors];
	const reach = (p: Point | undefined) => length(minus(p ?? before ?? after!, anchor)) / 3 / size;
	return anchors.with(i, { ...anchor, in: times(way, -reach(before)), out: times(way, reach(after)) });
}
