import { guessAhead, type TimedPoint } from './ahead.ts';
import type { Camera } from './camera.ts';
import type { Rect } from './geometry.ts';
import { fillInk } from './grain.ts';
import { InkTrail } from './ink-trail.ts';
import { LiveStroke } from './live-stroke.ts';
import { layersOf, penWidth, pencilWidth, reach, type InkLayers, type InkPoint, type InkTool } from './stroke.ts';

export interface PenStyle {
	tool: InkTool;
	color: string;
	width: number;
	/** Whether the grain of paper shows in it. */
	grain?: boolean;
}

/** An area in pixels of the canvas: left, top, width, height. */
type Pixels = [number, number, number, number];

/** A pen reports more often than a screen shows. Painting this far apart misses no frame. */
const APART = 6;
/** How much of the line is remembered to guess where it goes on. */
const RECENT = 40;
/** After this long without an event the pen rests, and the line ends where it is. */
const RESTS = 30;

/**
 * Draws the stroke being written, straight from the pen event and on its own canvas.
 * `desynchronized` lets the system show it without waiting for the rest of the page. Only the
 * end of the line is painted again, so a long line is as quick as a short one.
 */
export class WetInk {
	private context: CanvasRenderingContext2D;
	private points: InkPoint[] = [];
	private recent: TimedPoint[] = [];
	private stroke: LiveStroke | null = null;
	/** Everything that has been painted. */
	private dirty: Pixels | null = null;
	private style: PenStyle = { tool: 'pen', color: '#000000', width: 2 };
	private simulated = false;
	private camera: Camera = { x: 0, y: 0, z: 1 };
	private dpr = 1;
	private paintedAt = 0;
	private waiting = false;
	private rest: ReturnType<typeof setTimeout> | undefined;
	private trail: InkTrail;

	/** `area` is what gets the events of the pen. */
	constructor(private canvas: HTMLCanvasElement, area: Element) {
		this.context = canvas.getContext('2d', { desynchronized: true })!;
		this.trail = new InkTrail(area);
	}

	/** What the system does to show the line sooner, for the pen test. */
	get help(): { trail: boolean; direct: boolean } {
		return { trail: this.trail.works, direct: !!this.context.getContextAttributes?.().desynchronized };
	}

	begin(style: PenStyle, simulated: boolean, camera: Camera, dpr: number): void {
		this.wipe();
		this.style = style;
		this.simulated = simulated;
		this.camera = camera;
		this.dpr = dpr;
		this.points = [];
		this.recent = [];
		this.paintedAt = 0;
		const { tool, width, grain } = style;
		this.stroke = new LiveStroke({ tool, size: width, sim: simulated, grain });
	}

	add(points: readonly TimedPoint[]): void {
		for (const { at, time } of points) {
			const last = this.points[this.points.length - 1];
			if (last && last[0] === at[0] && last[1] === at[1]) continue;
			this.points.push(at);
			this.recent.push({ at, time });
			this.stroke?.add(at);
			this.waiting = true;
		}
		if (this.recent.length > 2 * RECENT) this.recent.splice(0, this.recent.length - RECENT);
	}

	get path(): readonly InkPoint[] {
		return this.points;
	}

	/** Shows clean points in place of the ones that were drawn. */
	replace(points: InkPoint[]): void {
		this.points = points;
		this.stroke = null;
		this.wipe();
		const { tool, width, grain } = this.style;
		const layers = layersOf(points, { tool, size: width, sim: this.simulated, clean: true, grain });
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const [x, y] of points) {
			x0 = Math.min(x0, x);
			y0 = Math.min(y0, y);
			x1 = Math.max(x1, x);
			y1 = Math.max(y1, y);
		}
		const edge = reach({ width, s: 1, grain });
		this.fill({ x: x0 - edge, y: y0 - edge, w: x1 - x0 + 2 * edge, h: y1 - y0 + 2 * edge }, layers);
	}

	/**
	 * Paints what was added. Unless it is `now`, a paint right after another one is left to the
	 * next event, which always comes before the next frame.
	 */
	paint(now: boolean): void {
		if (!this.stroke || !this.waiting) return;
		const time = performance.now();
		if (!now && time - this.paintedAt < APART) return;
		this.paintedAt = time;
		this.waiting = false;
		const ahead = guessAhead(this.recent);
		this.show(ahead ? [ahead] : []);
		clearTimeout(this.rest);
		if (ahead) this.rest = setTimeout(() => this.show([]), RESTS);
	}

	private show(ahead: InkPoint[]): void {
		const change = this.stroke?.update(ahead);
		if (change) this.fill(change.area, change.layers);
	}

	/** Lets the system draw the line on from this event to the tip of the pen. */
	lead(event: PointerEvent): void {
		const tip = this.points.at(-1);
		const { tool, color, width } = this.style;
		// The system fills each bit for itself, which would show in a wide line that lets light through.
		if (!this.stroke || !tip || tool === 'highlighter') return;
		const wide = tool === 'pencil' ? pencilWidth(tip[2]) : penWidth(tip[2]);
		if (this.simulated || wide > 1.5) return;
		this.trail.from(event, tool === 'pencil' ? `${color}b0` : color, wide * width * this.camera.z);
	}

	private fill(area: Rect, layers: InkLayers): void {
		const { context, camera, style } = this;
		const scale = camera.z * this.dpr;
		const x = Math.floor((area.x - camera.x) * scale) - 1;
		const y = Math.floor((area.y - camera.y) * scale) - 1;
		const box: Pixels = [x, y, Math.ceil(area.w * scale) + 3, Math.ceil(area.h * scale) + 3];
		context.save();
		context.setTransform(1, 0, 0, 1, 0, 0);
		// Whole pixels, so no edge of the area can be seen later.
		context.beginPath();
		context.rect(...box);
		context.clip();
		context.clearRect(...box);
		context.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
		const first = this.points[0]!;
		fillInk(context, layers, style.color, style.grain ? { x: first[0], y: first[1] } : null);
		context.restore();
		this.dirty = this.dirty ? both(this.dirty, box) : box;
	}

	wipe(): void {
		if (!this.dirty) return;
		this.context.setTransform(1, 0, 0, 1, 0, 0);
		this.context.clearRect(...this.dirty);
		this.dirty = null;
	}

	/** Ends the stroke and hands back its points. The picture stays until `wipe`. */
	finish(): InkPoint[] {
		const points = this.points;
		this.points = [];
		this.stroke = null;
		return points;
	}
}

function both(a: Pixels, b: Pixels): Pixels {
	const [x, y] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
	return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
}
