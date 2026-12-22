import { flatten } from './bezier.ts';
import { anchorsThrough, smooth } from './curve.ts';
import { union, type Point, type Rect } from './geometry.ts';
import { asInk, inkBounds, packPoints, reach, unpackPoints, type Ink } from './stroke.ts';

/** A move, resize, or turn of the selection. */
export interface Shift {
	dx: number;
	dy: number;
	/** How much wider and taller things get, seen from `origin`. */
	sx: number;
	sy: number;
	/** A clockwise turn around `origin`, in radians. Only ink can turn. */
	turn: number;
	origin: Point;
	/** Keeps lines as thick as they are when ink changes size. */
	keepLines: boolean;
}

export const STILL: Shift = {
	dx: 0, dy: 0, sx: 1, sy: 1, turn: 0, origin: { x: 0, y: 0 }, keepLines: false
};

/** Where a point ends up. */
export function shifted(s: Shift, p: Point): Point {
	const by = shiftedBy(s, { x: p.x - s.origin.x, y: p.y - s.origin.y });
	return { x: s.origin.x + by.x + s.dx, y: s.origin.y + by.y + s.dy };
}

function shiftedBy({ sx, sy, turn }: Shift, { x, y }: Point): Point {
	const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
	return { x: x * sx * cos - y * sy * sin, y: x * sx * sin + y * sy * cos };
}

export function shiftInk(ink: Ink, shift: Shift): Ink {
	const { sx, sy, turn } = shift;
	const even = sx === sy;
	const keepLines = shift.keepLines || !even;
	if (turn === 0 && even && !(keepLines && sx !== 1)) {
		return { ...ink, ...shifted(shift, ink), s: ink.s * sx };
	}
	const place = (x: number, y: number) =>
		shifted(shift, { x: ink.x + x * ink.s, y: ink.y + y * ink.s });
	const { knots, anchors, ...rest } = ink;
	const base = { ...rest, width: ink.width * ink.s * (keepLines ? 1 : sx), s: 1 };
	if (knots && even) {
		// The line is drawn anew, so many small changes don't add up to a rough one.
		const moved = knots.map(([x, y]) => place(x, y));
		const packed = packPoints(asInk(smooth(moved, !!ink.closed)));
		return { ...base, ...packed, knots: moved.map((k) => [k.x - packed.x, k.y - packed.y]) };
	}
	if (knots || anchors) {
		// Stretching a curve bends it in a way that only handles can keep.
		const from = knots
			? anchorsThrough(knots.map(([x, y]) => ({ x, y })), !!ink.closed)
			: anchors!.map(([x, y, ix, iy, ox, oy]) => ({ x, y, in: { x: ix, y: iy }, out: { x: ox, y: oy } }));
		const pull = (p: Point) => shiftedBy(shift, { x: p.x * ink.s, y: p.y * ink.s });
		const moved = from.map((a) => ({ ...place(a.x, a.y), in: pull(a.in), out: pull(a.out) }));
		const packed = packPoints(asInk(flatten(moved, !!ink.closed)));
		return {
			...base,
			...packed,
			anchors: moved.map((a) => [a.x - packed.x, a.y - packed.y, a.in.x, a.in.y, a.out.x, a.out.y])
		};
	}
	const points = unpackPoints(ink).map(([x, y, pressure]): [number, number, number] => {
		const p = shifted(shift, { x, y });
		return [p.x, p.y, pressure];
	});
	return { ...base, ...packPoints(points) };
}

/** The box around the middle of the lines, which leaves out how thick they are. */
export function lineBox(inks: Iterable<Ink>): Rect | null {
	return union(
		[...inks].map((ink) => {
			const { x, y, w, h } = inkBounds(ink);
			const r = reach(ink);
			return { x: x + r, y: y + r, w: w - 2 * r, h: h - 2 * r };
		})
	);
}
