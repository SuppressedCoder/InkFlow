import { getStroke } from 'perfect-freehand';
import { distanceToSegment, type Point, type Rect } from './geometry.ts';

export type InkTool = 'pen' | 'pencil' | 'highlighter';

/** A finished stroke as stored in the page. It is replaced whole, never edited in place. */
export interface Ink {
	t: 'ink';
	z: number;
	/** Packed points, relative to `x` and `y`. See `packPoints`. */
	p: Uint8Array;
	tool: InkTool;
	color: string;
	width: number;
	/** True when the device has no pressure, so thickness is derived from speed. */
	sim: boolean;
	x: number;
	y: number;
	/** True for lines that are exactly where their points say, all in one width. */
	clean?: boolean;
	/** The points someone placed with the Curve tool, relative to `x` and `y` like `p`. */
	knots?: [x: number, y: number][];
	/**
	 * The points someone placed with the Pen tool, relative to `x` and `y`, each followed by
	 * its two handles, relative to the point.
	 */
	anchors?: [x: number, y: number, inX: number, inY: number, outX: number, outY: number][];
	/** Whether the line through `knots` or `anchors` ends where it starts. */
	closed?: boolean;
	/** Scale applied to the points and the width when a stroke has been resized. */
	s: number;
}

/** x, y, pressure (0 to 1). */
export type InkPoint = [number, number, number];

/** Points of a clean line, which has no pressure. */
export const asInk = (line: readonly Point[]): InkPoint[] => line.map(({ x, y }) => [x, y, 0.5]);

const UNIT = 64;
const MAX_STEP = 32767;
const BYTES = 5;

/**
 * Packs points as 16-bit steps in 1/64 units plus one pressure byte: 5 bytes a point.
 * Steps too long for 16 bits are split, so a fast stroke drawn while zoomed out keeps
 * its shape.
 */
export function packPoints(points: readonly InkPoint[]): { x: number; y: number; p: Uint8Array } {
	const [x, y] = points[0] ?? [0, 0, 0];
	const steps: number[] = [];
	let px = 0;
	let py = 0;
	for (const [ax, ay, pressure] of points) {
		const tx = Math.round((ax - x) * UNIT);
		const ty = Math.round((ay - y) * UNIT);
		const parts = Math.max(1, Math.ceil(Math.max(Math.abs(tx - px), Math.abs(ty - py)) / MAX_STEP));
		const [sx, sy] = [px, py];
		for (let i = 1; i <= parts; i++) {
			const nx = Math.round(sx + ((tx - sx) * i) / parts);
			const ny = Math.round(sy + ((ty - sy) * i) / parts);
			steps.push(nx - px, ny - py, Math.round(Math.max(0, Math.min(1, pressure)) * 255));
			px = nx;
			py = ny;
		}
	}
	const p = new Uint8Array((steps.length / 3) * BYTES);
	const view = new DataView(p.buffer);
	for (let i = 0; i < steps.length / 3; i++) {
		view.setInt16(i * BYTES, steps[i * 3]!, true);
		view.setInt16(i * BYTES + 2, steps[i * 3 + 1]!, true);
		view.setUint8(i * BYTES + 4, steps[i * 3 + 2]!);
	}
	return { x, y, p };
}

/** Points of a stroke in page coordinates. */
export function unpackPoints(ink: Ink): InkPoint[] {
	const view = new DataView(ink.p.buffer, ink.p.byteOffset, ink.p.byteLength);
	const out: InkPoint[] = [];
	const k = ink.s / UNIT;
	let x = 0;
	let y = 0;
	for (let i = 0; i + BYTES <= ink.p.byteLength; i += BYTES) {
		x += view.getInt16(i, true);
		y += view.getInt16(i + 2, true);
		out.push([ink.x + x * k, ink.y + y * k, view.getUint8(i + 4) / 255]);
	}
	return out;
}

/** Shapes with more points than this are round, so their points mean nothing to anyone. */
const MOST_CORNERS = 12;

/** The points that other lines can snap to: those someone placed, and the corners of clean shapes. */
export function anchorsOf(ink: Ink): Point[] {
	const placed = ink.anchors ?? ink.knots;
	if (placed) return placed.map(([x, y]) => ({ x: ink.x + x * ink.s, y: ink.y + y * ink.s }));
	if (!ink.clean) return [];
	const points = unpackPoints(ink).map(([x, y]) => ({ x, y }));
	return points.length > MOST_CORNERS ? [] : points;
}

/** The widest a stroke can get, so nothing outside `inkBounds` needs repainting. */
export function reach(ink: Pick<Ink, 'width' | 's'>): number {
	return ink.width * ink.s + 1;
}

export function inkBounds(ink: Ink): Rect {
	let x0 = Infinity;
	let y0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	for (const [x, y] of unpackPoints(ink)) {
		x0 = Math.min(x0, x);
		y0 = Math.min(y0, y);
		x1 = Math.max(x1, x);
		y1 = Math.max(y1, y);
	}
	const r = reach(ink);
	return { x: x0 - r, y: y0 - r, w: x1 - x0 + r * 2, h: y1 - y0 + r * 2 };
}

const FEEL: Record<InkTool, { thinning: number; smoothing: number; streamline: number }> = {
	pen: { thinning: 0.55, smoothing: 0.5, streamline: 0.35 },
	pencil: { thinning: 0.35, smoothing: 0.4, streamline: 0.25 },
	highlighter: { thinning: 0, smoothing: 0.6, streamline: 0.4 }
};

export const OPACITY: Record<InkTool, number> = { pen: 1, pencil: 0.8, highlighter: 0.35 };

/** Turns points into a filled shape. The same function draws wet and finished ink. */
export function strokePath(
	points: readonly InkPoint[],
	tool: InkTool,
	size: number,
	simulatePressure: boolean,
	last: boolean
): Path2D {
	const outline = getStroke(points as InkPoint[], { ...FEEL[tool], size, simulatePressure, last });
	const path = new Path2D();
	const first = outline[0];
	if (!first) return path;
	path.moveTo(first[0]!, first[1]!);
	// Quadratic curves through the midpoints keep the outline smooth when zoomed in.
	for (let i = 1; i < outline.length; i++) {
		const a = outline[i]!;
		const b = outline[(i + 1) % outline.length]!;
		path.quadraticCurveTo(a[0]!, a[1]!, (a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2);
	}
	path.closePath();
	return path;
}

/** A line of one width through every point, with round corners and ends. */
export function cleanPath(points: readonly InkPoint[], size: number): Path2D {
	const path = new Path2D();
	const r = size / 2;
	for (const [i, [x, y]] of points.entries()) {
		// The pieces overlap and all turn the same way, so they fill as one shape.
		path.moveTo(x + r, y);
		path.arc(x, y, r, 0, 2 * Math.PI, true);
		const next = points[i + 1];
		const length = next ? Math.hypot(next[0] - x, next[1] - y) : 0;
		if (!next || length === 0) continue;
		const nx = (-(next[1] - y) / length) * r;
		const ny = ((next[0] - x) / length) * r;
		path.moveTo(x + nx, y + ny);
		path.lineTo(next[0] + nx, next[1] + ny);
		path.lineTo(next[0] - nx, next[1] - ny);
		path.lineTo(x - nx, y - ny);
		path.closePath();
	}
	return path;
}

export function inkPath(ink: Ink): Path2D {
	if (ink.clean) return cleanPath(unpackPoints(ink), ink.width * ink.s);
	return strokePath(unpackPoints(ink), ink.tool, ink.width * ink.s, ink.sim, true);
}

/** Whether a circle at `at` touches the stroke. */
export function inkTouches(ink: Ink, at: Point, radius: number): boolean {
	const points = unpackPoints(ink);
	const limit = radius + (ink.width * ink.s) / 2;
	let previous = points[0];
	if (!previous) return false;
	for (const point of points) {
		const a = { x: previous[0], y: previous[1] };
		if (distanceToSegment(at, a, { x: point[0], y: point[1] }) <= limit) return true;
		previous = point;
	}
	return false;
}
