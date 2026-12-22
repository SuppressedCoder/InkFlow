import { distanceToSegment, type Point } from './geometry.ts';

/** A clean version of something drawn by hand. */
export type Shape =
	| { kind: 'line' | 'arrow'; from: Point; to: Point }
	| { kind: 'ellipse'; center: Point; rx: number; ry: number; angle: number }
	| { kind: 'polygon'; corners: Point[] };

const DEGREE = Math.PI / 180;
/** Closer than this to level, upright, or square is meant to be exactly that. */
const NEARLY = 7 * DEGREE;

/** Finds the shape that a stroke was meant to be. Null when it is something else. */
export function recognize(drawn: readonly Point[], least: number): Shape | null {
	const points = evenly(drawn);
	if (points.length < 8) return null;
	const size = spread(points);
	if (size < least) return null;
	return asLine(points) ?? asClosed(points, size) ?? asArrow(points);
}

/** Points to join with straight lines. */
export function outline(shape: Shape): Point[] {
	switch (shape.kind) {
		case 'line':
			return [shape.from, shape.to];
		case 'arrow': {
			const { from, to } = shape;
			const angle = Math.atan2(to.y - from.y, to.x - from.x);
			const length = Math.max(10, Math.min(26, 0.25 * distance(from, to)));
			const barb = (side: number): Point => ({
				x: to.x - length * Math.cos(angle + side),
				y: to.y - length * Math.sin(angle + side)
			});
			return [from, to, barb(0.5), to, barb(-0.5)];
		}
		case 'ellipse': {
			const { center, rx, ry, angle } = shape;
			const n = Math.max(24, Math.ceil((Math.PI * (rx + ry)) / 4));
			return Array.from({ length: n + 1 }, (_, i) => {
				const t = (2 * Math.PI * i) / n - Math.PI / 2;
				return turn({ x: rx * Math.cos(t), y: ry * Math.sin(t) }, angle, center);
			});
		}
		case 'polygon':
			return [...shape.corners, shape.corners[0]!];
	}
}

/** Follows a pointer that keeps moving after the shape has snapped into place at `held`. */
export function follow(shape: Shape, held: Point, now: Point): Shape {
	if ('from' in shape) {
		const to = { x: shape.to.x + now.x - held.x, y: shape.to.y + now.y - held.y };
		return { ...shape, to: straighten(shape.from, to, 3 * DEGREE) };
	}
	const center = 'center' in shape ? shape.center : middle(shape.corners);
	const k = Math.max(0.1, distance(center, now) / Math.max(1, distance(center, held)));
	if ('center' in shape) return { ...shape, rx: shape.rx * k, ry: shape.ry * k };
	const grow = (p: Point) => ({ x: center.x + (p.x - center.x) * k, y: center.y + (p.y - center.y) * k });
	return { ...shape, corners: shape.corners.map(grow) };
}

function asLine(points: Point[]): Shape | null {
	const from = points[0]!;
	const to = points.at(-1)!;
	const chord = distance(from, to);
	if (length(points) > chord * 1.15) return null;
	if (points.some((p) => distanceToSegment(p, from, to) > chord * 0.07)) return null;
	return { kind: 'line', from, to: straighten(from, to, 4 * DEGREE) };
}

/** One stroke: along the shaft, then back and forth for the head. */
function asArrow(points: Point[]): Shape | null {
	const from = points[0]!;
	const reach = points.map((p) => distance(from, p));
	const farthest = Math.max(...reach);
	// The head may go back to the tip, and then a little past it. The first visit counts.
	let tip = reach.findIndex((r) => r > farthest * 0.93);
	while (reach[tip + 1]! > reach[tip]!) tip++;
	const to = points[tip]!;
	const shaft = distance(from, to);
	const line = points.slice(0, tip + 1);
	const head = points.slice(tip + 1);
	if (head.length < 3 || length(line) > shaft * 1.25) return null;
	if (line.some((p) => distanceToSegment(p, from, to) > shaft * 0.08)) return null;
	// The head stays near the tip and reaches out on both sides of the shaft.
	let left = 0;
	let right = 0;
	for (const p of head) {
		if (distance(p, to) > shaft * 0.55) return null;
		const side = ((to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x)) / shaft;
		left = Math.min(left, side);
		right = Math.max(right, side);
	}
	if (Math.min(-left, right) < shaft * 0.03) return null;
	return { kind: 'arrow', from, to: straighten(from, to, 4 * DEGREE) };
}

function asClosed(points: Point[], size: number): Shape | null {
	if (distance(points[0]!, points.at(-1)!) > size * 0.25) return null;
	const loop = trimOverlap(points, size);
	const round = fitEllipse(loop);
	if (!round || round.rx < size * 0.06 || round.ry < size * 0.06) return null;
	const corners = findCorners(loop, size);
	const sharp = corners && (corners.length === 3 || corners.length === 4) ? corners : null;
	const roundness = missEllipse(loop, round);
	const sharpness = sharp ? missPolygon(loop, sharp) : Infinity;
	if (Math.min(roundness, sharpness) > size * 0.05) return null;
	return roundness <= sharpness ? tidyEllipse(round) : { kind: 'polygon', corners: tidyCorners(sharp!) };
}

/** People often draw past where they started. The extra part would bend the fit. */
function trimOverlap(points: Point[], size: number): Point[] {
	const start = points[0]!;
	const from = Math.floor(points.length * 0.8);
	let best = points.length - 1;
	for (let i = from; i < points.length; i++) {
		if (distance(points[i]!, start) < distance(points[best]!, start)) best = i;
	}
	return distance(points[best]!, start) < size * 0.1 ? points.slice(0, best + 1) : points;
}

type Ellipse = Extract<Shape, { kind: 'ellipse' }>;

/** The ellipse with the same area moments as the loop. */
function fitEllipse(loop: Point[]): Ellipse | null {
	const o = middle(loop);
	let area = 0;
	let [mx, my, xx, yy, xy] = [0, 0, 0, 0, 0];
	for (let i = 0; i < loop.length; i++) {
		const a = { x: loop[i]!.x - o.x, y: loop[i]!.y - o.y };
		const next = loop[(i + 1) % loop.length]!;
		const b = { x: next.x - o.x, y: next.y - o.y };
		const cross = a.x * b.y - b.x * a.y;
		area += cross / 2;
		mx += ((a.x + b.x) * cross) / 6;
		my += ((a.y + b.y) * cross) / 6;
		xx += ((a.x * a.x + a.x * b.x + b.x * b.x) * cross) / 12;
		yy += ((a.y * a.y + a.y * b.y + b.y * b.y) * cross) / 12;
		xy += ((a.x * b.y + 2 * a.x * a.y + 2 * b.x * b.y + b.x * a.y) * cross) / 24;
	}
	if (Math.abs(area) < 1) return null;
	const [cx, cy] = [mx / area, my / area];
	const [sxx, syy, sxy] = [xx / area - cx * cx, yy / area - cy * cy, xy / area - cx * cy];
	const mean = (sxx + syy) / 2;
	const apart = Math.hypot((sxx - syy) / 2, sxy);
	if (!(mean - apart > 0)) return null;
	return {
		kind: 'ellipse',
		center: { x: o.x + cx, y: o.y + cy },
		rx: 2 * Math.sqrt(mean + apart),
		ry: 2 * Math.sqrt(mean - apart),
		angle: Math.atan2(2 * sxy, sxx - syy) / 2
	};
}

/** How far the points are from the ellipse, on average. */
function missEllipse(loop: Point[], { center, rx, ry, angle }: Ellipse): number {
	let sum = 0;
	for (const p of loop) {
		const q = turn({ x: p.x - center.x, y: p.y - center.y }, -angle);
		const r = Math.hypot(q.x, q.y);
		sum += Math.abs(r - r / Math.max(0.01, Math.hypot(q.x / rx, q.y / ry)));
	}
	return sum / loop.length;
}

function tidyEllipse(shape: Ellipse): Shape {
	const { rx, ry, angle } = shape;
	if (ry / rx > 0.85) {
		const r = Math.sqrt(rx * ry);
		return { ...shape, rx: r, ry: r, angle: 0 };
	}
	return { ...shape, angle: roundTo(angle, Math.PI / 2, NEARLY * 1.5) };
}

/** Straight sides fitted to the loop, and where they meet. Null when there are too many. */
function findCorners(loop: Point[], size: number): Point[] | null {
	// Starting at the point farthest from the middle makes sure that the start is a corner.
	const o = middle(loop);
	let first = 0;
	for (const [i, p] of loop.entries()) if (distance(o, p) > distance(o, loop[first]!)) first = i;
	const ring = [...loop.slice(first), ...loop.slice(0, first + 1)];
	const kept = [0, ...simplify(ring, 0, ring.length - 1, size * 0.09), ring.length - 1];
	if (kept.length - 1 < 3 || kept.length - 1 > 4) return null;
	const sides = kept.slice(1).map((end, i) => {
		const start = kept[i]!;
		// Hand-drawn corners are round, so the ends of a side say little about its direction.
		const skip = Math.floor((end - start) * 0.15);
		return fitLine(ring.slice(start + skip, end - skip + 1));
	});
	const corners = sides.map((side, i) => meet(sides.at(i - 1)!, side));
	const known = corners.every((c, i) => c && distance(c, ring[kept[i]!]!) < size * 0.3);
	return known ? (corners as Point[]) : null;
}

function missPolygon(loop: Point[], corners: Point[]): number {
	let sum = 0;
	for (const p of loop) {
		sum += Math.min(...corners.map((c, i) => distanceToSegment(p, c, corners[(i + 1) % corners.length]!)));
	}
	return sum / loop.length;
}

function tidyCorners(corners: Point[]): Point[] {
	const n = corners.length;
	const next = (i: number) => corners[(i + 1) % n]!;
	const heading = (i: number) => Math.atan2(next(i).y - corners[i]!.y, next(i).x - corners[i]!.x);
	const square =
		n === 4 &&
		corners.every((_, i) => {
			const bend = Math.abs(Math.sin(heading(i) - heading((i + 1) % n)));
			return bend > Math.cos(14 * DEGREE);
		});
	if (square) {
		const center = middle(corners);
		// All four sides vote on how the rectangle is turned.
		let [s, c] = [0, 0];
		for (let i = 0; i < 4; i++) {
			const weight = distance(corners[i]!, next(i));
			s += weight * Math.sin(4 * heading(i));
			c += weight * Math.cos(4 * heading(i));
		}
		const angle = roundTo(Math.atan2(s, c) / 4, Math.PI / 2, NEARLY);
		const flat = corners.map((p) => turn({ x: p.x - center.x, y: p.y - center.y }, -angle));
		let w = flat.reduce((sum, p) => sum + Math.abs(p.x), 0) / 4;
		let h = flat.reduce((sum, p) => sum + Math.abs(p.y), 0) / 4;
		if (Math.min(w, h) / Math.max(w, h) > 0.88) w = h = (w + h) / 2;
		return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => turn({ x: x!, y: y! }, angle, center));
	}
	// One side that is nearly level or upright turns the whole shape, so its angles stay.
	const center = middle(corners);
	let by = 0;
	let least = NEARLY;
	for (let i = 0; i < n; i++) {
		const off = roundTo(heading(i), Math.PI / 2, Infinity) - heading(i);
		if (Math.abs(off) < least) {
			least = Math.abs(off);
			by = off;
		}
	}
	return corners.map((p) => turn({ x: p.x - center.x, y: p.y - center.y }, by, center));
}

// Small geometry

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function length(points: readonly Point[]): number {
	let sum = 0;
	for (let i = 1; i < points.length; i++) sum += distance(points[i - 1]!, points[i]!);
	return sum;
}

function middle(points: readonly Point[]): Point {
	const sum = points.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
	return { x: sum.x / points.length, y: sum.y / points.length };
}

/** The diagonal of the box around the points. */
function spread(points: readonly Point[]): number {
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function turn(p: Point, angle: number, around: Point = { x: 0, y: 0 }): Point {
	const [c, s] = [Math.cos(angle), Math.sin(angle)];
	return { x: around.x + p.x * c - p.y * s, y: around.y + p.x * s + p.y * c };
}

/** Rounds to a multiple of `unit` when that is less than `within` away. */
function roundTo(value: number, unit: number, within: number): number {
	const nearest = Math.round(value / unit) * unit;
	return Math.abs(nearest - value) <= within ? nearest : value;
}

function straighten(from: Point, to: Point, within: number): Point {
	const angle = Math.atan2(to.y - from.y, to.x - from.x);
	const better = roundTo(angle, Math.PI / 2, within);
	return better === angle ? to : turn({ x: distance(from, to), y: 0 }, better, from);
}

/** The same path in 64 equal steps, so slow parts count no more than fast ones. */
function evenly(points: readonly Point[]): Point[] {
	const total = length(points);
	if (total === 0) return [];
	const step = total / 64;
	const out = [points[0]!];
	let due = step;
	let gone = 0;
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1]!, points[i]!];
		const d = distance(a, b);
		while (d > 0 && due <= gone + d && out.length < 64) {
			const t = (due - gone) / d;
			out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
			due += step;
		}
		gone += d;
	}
	out.push(points.at(-1)!);
	return out;
}

/** Ramer-Douglas-Peucker: the places in between where the path turns away. */
function simplify(points: Point[], from: number, to: number, limit: number): number[] {
	let [far, most] = [0, limit];
	for (let i = from + 1; i < to; i++) {
		const d = distanceToSegment(points[i]!, points[from]!, points[to]!);
		if (d > most) [far, most] = [i, d];
	}
	if (far === 0) return [];
	return [...simplify(points, from, far, limit), far, ...simplify(points, far, to, limit)];
}

interface Line {
	through: Point;
	angle: number;
}

function fitLine(points: Point[]): Line {
	const through = middle(points);
	let [xx, yy, xy] = [0, 0, 0];
	for (const p of points) {
		const [dx, dy] = [p.x - through.x, p.y - through.y];
		xx += dx * dx;
		yy += dy * dy;
		xy += dx * dy;
	}
	return { through, angle: Math.atan2(2 * xy, xx - yy) / 2 };
}

function meet(a: Line, b: Line): Point | null {
	const [ac, as, bc, bs] = [Math.cos(a.angle), Math.sin(a.angle), Math.cos(b.angle), Math.sin(b.angle)];
	const cross = ac * bs - as * bc;
	if (Math.abs(cross) < 0.15) return null;
	const t = ((b.through.x - a.through.x) * bs - (b.through.y - a.through.y) * bc) / cross;
	return { x: a.through.x + t * ac, y: a.through.y + t * as };
}
