import { getStrokeOutlinePoints, type StrokePoint } from 'perfect-freehand';
import type { Rect } from './geometry.ts';
import { closedPath, reach, shapesOf, STREAMLINE, type InkLayers, type InkLook, type InkPoint } from './stroke.ts';

/** Points that go into a finished piece at once, and the newest ones, which stay out of them. */
const PIECE = 16;
const NEWEST = 4;
/** Pieces share this many points, so no seam shows. */
const SHARED = 3;
/** The first points set the pressure that a mouse starts with. */
const FIRST = 10;

interface Piece {
	box: Rect;
	/** One for each layer of the ink. */
	paths: Path2D[];
}

/**
 * The stroke being written. Its shape is worked out in pieces that never change again, so a new
 * point costs the same at the end of a long line as at its start. The smoothing is the one that
 * perfect-freehand gives to finished ink.
 */
export class LiveStroke {
	private line: StrokePoint[] = [];
	private pieces: Piece[] = [];
	/** The first point of the line that is in no piece yet. */
	private loose = 0;
	/** How far the pen has gone without leaving its first point, and the distance in all. */
	private length = 0;
	private moving = false;
	private tip: InkPoint | null = null;
	private simulated: number[] = [];
	private readonly shapes;
	private readonly edge: number;
	private tailBox: Rect | null = null;

	constructor(private look: InkLook) {
		this.shapes = shapesOf({ ...look, sim: false }, look.sim);
		this.edge = reach({ width: look.size, s: 1, grain: look.grain });
	}

	add(point: InkPoint): void {
		this.tip = point;
		const [x, y, pressure] = point;
		const last = this.line.at(-1);
		if (!last) {
			this.line.push({ point: [x, y], pressure, vector: [1, 1], distance: 0, runningLength: 0 });
			return;
		}
		const t = STREAMLINE[this.look.tool];
		const at: [number, number] = [last.point[0]! + (x - last.point[0]!) * t, last.point[1]! + (y - last.point[1]!) * t];
		const far = Math.hypot(at[0] - last.point[0]!, at[1] - last.point[1]!);
		if (far === 0) return;
		this.length += far;
		// The first bit of a line is too short to have a direction.
		if (!this.moving && this.length < this.look.size) return;
		this.moving = true;
		this.line.push(this.step(last, at, pressure, this.length));
		if (this.line.length === 2) this.line[0]!.vector = this.line[1]!.vector;
	}

	private step(last: StrokePoint, at: [number, number], pressure: number, runningLength: number): StrokePoint {
		const [dx, dy] = [last.point[0]! - at[0], last.point[1]! - at[1]];
		const distance = Math.hypot(dx, dy);
		return { point: at, pressure, vector: [dx / distance, dy / distance], distance, runningLength };
	}

	/**
	 * Works out what has changed since the last call. Gives the area to paint again, and all
	 * the ink in it. `ahead` are points that may still change.
	 */
	update(ahead: readonly InkPoint[] = []): { area: Rect; layers: InkLayers } | null {
		if (!this.tip) return null;
		const before = this.tailBox;
		const end = this.line.length - NEWEST;
		while (this.line.length > FIRST + NEWEST && end - this.loose >= PIECE) {
			const to = this.loose + PIECE;
			this.pieces.push(this.piece(this.points(Math.max(0, this.loose - SHARED), to), true));
			this.loose = to;
		}
		// The line goes on to where the pen is, as the smoothing always stays a little behind it.
		const tail = this.points(Math.max(0, this.loose - SHARED), this.line.length);
		const rest = [this.tip, ...ahead];
		const t = STREAMLINE[this.look.tool];
		for (const [i, [toX, toY, pressure]] of rest.entries()) {
			const last = tail.at(-1)!;
			const [lastX, lastY] = last.point as [number, number];
			// `add` has smoothed the first one already.
			if (i === 0 && ahead.length > 0) continue;
			const part = i < rest.length - 1 ? t : 1;
			const [x, y] = [lastX + (toX - lastX) * part, lastY + (toY - lastY) * part];
			if (last.point[0] === x && last.point[1] === y) continue;
			const far = Math.hypot(x - last.point[0]!, y - last.point[1]!);
			tail.push(this.step(last, [x, y], this.look.sim ? last.pressure : pressure, last.runningLength + far));
			if (tail.length === 2) tail[0] = { ...tail[0]!, vector: tail[1]!.vector };
		}
		const fresh = this.piece(tail, false);
		this.tailBox = fresh.box;
		const area = before ? around(before, fresh.box) : fresh.box;
		const near = this.pieces.filter(({ box }) => overlap(box, area));
		const layers = this.shapes.map(({ opacity }, i) => {
			const path = fresh.paths[i]!;
			for (const { paths } of near) path.addPath(paths[i]!);
			return { path, opacity };
		});
		return { area, layers };
	}

	/** A part of the line, with the pressure to draw it with. */
	private points(from: number, to: number): StrokePoint[] {
		const part = this.line.slice(from, to);
		if (!this.look.sim) return part;
		const pressures = this.speeds();
		return part.map((p, i) => ({ ...p, pressure: pressures[from + i]! }));
	}

	/** Without a pen's pressure, a slow line is thicker than a fast one, as in perfect-freehand. */
	private speeds(): number[] {
		const { size } = this.look;
		const next = (before: number, far: number) => {
			const speed = Math.min(1, far / size);
			return Math.min(1, before + (1 - speed - before) * speed * 0.275);
		};
		// Each depends on the ones before it, and all on the first few.
		if (this.simulated.length < FIRST) this.simulated = [];
		for (let i = this.simulated.length; i < this.line.length; i++) {
			const before =
				this.simulated[i - 1] ??
				this.line.slice(0, FIRST).reduce((p, { distance }) => (p + next(p, distance)) / 2, this.line[0]!.pressure);
			this.simulated.push(next(before, this.line[i]!.distance));
		}
		return this.simulated;
	}

	private piece(points: StrokePoint[], inner: boolean): Piece {
		// perfect-freehand leaves points near the end out of a line. Inside of one they belong to it.
		const shown = inner ? points.map((p, i) => ({ ...p, runningLength: i < points.length - 1 ? 0 : 1e9 })) : points;
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const { point } of points) {
			const [x, y] = point as [number, number];
			x0 = Math.min(x0, x);
			y0 = Math.min(y0, y);
			x1 = Math.max(x1, x);
			y1 = Math.max(y1, y);
		}
		const { edge } = this;
		return {
			box: { x: x0 - edge, y: y0 - edge, w: x1 - x0 + 2 * edge, h: y1 - y0 + 2 * edge },
			paths: this.shapes.map(({ options }) => closedPath(getStrokeOutlinePoints(shown, { ...options, last: true })))
		};
	}
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function around(a: Rect, b: Rect): Rect {
	const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
	return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
