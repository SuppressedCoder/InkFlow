import { getStroke, type StrokeOptions } from 'perfect-freehand';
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
	/** True for pencil with the grain of paper in it. Older pencil strokes are smooth. */
	grain?: boolean;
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

/** How wide a pen line is at this pressure, in widths of the pen. */
export const penWidth = (pressure: number): number => 1 - 2 * FEEL.pen.thinning * (0.5 - pressure);

/** The widest a stroke can get, so nothing outside `inkBounds` needs repainting. */
export function reach(ink: Pick<Ink, 'width' | 's' | 'grain'>): number {
	return ink.width * ink.s * (ink.grain ? Math.max(1, WIDEST / 2) : 1) + 1;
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

/** How much of the way to a new point the smoothed line goes, as perfect-freehand works it out. */
export const STREAMLINE: Record<InkTool, number> = {
	pen: 0.15 + (1 - FEEL.pen.streamline) * 0.85,
	pencil: 0.15 + (1 - FEEL.pencil.streamline) * 0.85,
	highlighter: 0.15 + (1 - FEEL.highlighter.streamline) * 0.85
};

const OPACITY: Record<InkTool, number> = { pen: 1, pencil: 0.8, highlighter: 0.35 };

/** Turns an outline into a shape to fill. */
export function closedPath(outline: readonly number[][]): Path2D {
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
function cleanPath(points: readonly InkPoint[], size: number): Path2D {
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

// Pencil. A point's pressure byte holds how hard the pencil was pressed, up to `UPRIGHT`, and
// beyond that how far it was laid on its side.

const UPRIGHT = 0.7;
/** How many times its width a pencil on its side draws. */
const WIDEST = 6;
/** Degrees from upright where shading starts and where the pencil is flat. Writing stays below. */
const LEAN = { from: 48, to: 68 };

/** The pressure to keep for a pencil that leans this many degrees from upright. */
export function pencilPressure(pressure: number, lean: number): number {
	const side = Math.max(0, Math.min(1, (lean - LEAN.from) / (LEAN.to - LEAN.from)));
	const pressed = pressure * UPRIGHT;
	// How hard it is pressed fades out first, so the line widens without a jump.
	if (side < 0.25) return pressed + (UPRIGHT - pressed) * side * 4;
	return UPRIGHT + ((1 - UPRIGHT) * (side - 0.25)) / 0.75;
}

/** How wide a pencil line is at this pressure, in widths of the pencil. */
export function pencilWidth(p: number): number {
	if (p <= UPRIGHT) return 0.75 + (0.5 * p) / UPRIGHT;
	return 1.25 + ((WIDEST - 1.25) * (p - UPRIGHT)) / (1 - UPRIGHT);
}

/** How wide the dark middle of the line is. Pressing harder darkens it, and shading has none. */
function coreWidth(p: number): number {
	if (p <= UPRIGHT) return (1.05 * p) / UPRIGHT;
	return Math.max(0, 1.05 * (1 - (p - UPRIGHT) / (1 - UPRIGHT) * 4));
}

/** The two layers of a pencil line. */
const PENCIL = [
	{ width: pencilWidth, opacity: 0.6 },
	{ width: coreWidth, opacity: 0.8 }
];

/** How each layer of a stroke that isn't clean is shaped. `bySpeed` tells that speed made up the pressure. */
export function shapesOf(look: InkLook, bySpeed = look.sim): { options: StrokeOptions; opacity: number }[] {
	const { tool, size, sim, grain } = look;
	const options = { ...FEEL[tool], size, simulatePressure: sim };
	if (!grain) return [{ options, opacity: OPACITY[tool] }];
	return PENCIL.map(({ width, opacity }) => ({
		options: {
			...options,
			thinning: 1,
			// Speed makes up the pressure of a mouse, and must never shade.
			easing: (p: number) => width(bySpeed ? 0.25 + 0.4 * p : p) / 2
		},
		opacity
	}));
}

/** Shapes that are filled one over the other, each with its own opacity. */
export type InkLayers = { path: Path2D; opacity: number }[];

export interface InkLook {
	tool: InkTool;
	/** Width on the page. */
	size: number;
	/** True when the device has no pressure. */
	sim: boolean;
	clean?: boolean;
	grain?: boolean;
}

/** The shapes of a stroke. `LiveStroke` gives the same ones while it is written. */
export function layersOf(points: readonly InkPoint[], look: InkLook): InkLayers {
	const { tool, size, clean, grain } = look;
	if (!clean) {
		return shapesOf(look).map(({ options, opacity }) => ({
			path: closedPath(getStroke(points as InkPoint[], { ...options, last: true })),
			opacity
		}));
	}
	if (!grain) return [{ path: cleanPath(points, size), opacity: OPACITY[tool] }];
	return PENCIL.map(({ width, opacity }) => ({ path: cleanPath(points, size * width(0.5)), opacity }));
}

export const inkLayers = (ink: Ink): InkLayers =>
	layersOf(unpackPoints(ink), { ...ink, size: ink.width * ink.s });

/** Whether a circle at `at` touches the stroke. */
export function inkTouches(ink: Ink, at: Point, radius: number): boolean {
	const points = unpackPoints(ink);
	const size = ink.width * ink.s;
	let previous = points[0];
	if (!previous) return false;
	for (const point of points) {
		const a = { x: previous[0], y: previous[1] };
		const width = ink.grain ? size * pencilWidth(ink.sim ? 0.5 : point[2]) : size;
		if (distanceToSegment(at, a, { x: point[0], y: point[1] }) <= radius + width / 2) return true;
		previous = point;
	}
	return false;
}
