import type { Camera } from './camera.ts';
import { fillInk } from './grain.ts';
import { layersOf, reach, type InkPoint, type InkTool } from './stroke.ts';

export interface PenStyle {
	tool: InkTool;
	color: string;
	width: number;
	/** Whether the grain of paper shows in it. */
	grain?: boolean;
}

/**
 * Draws the stroke being written, straight from the pen event and on its own canvas.
 * `desynchronized` lets the system show it without waiting for the rest of the page.
 */
export class WetInk {
	private context: CanvasRenderingContext2D;
	private points: InkPoint[] = [];
	private dirty: [number, number, number, number] | null = null;
	private style: PenStyle = { tool: 'pen', color: '#000000', width: 2 };
	private simulated = false;
	private clean = false;
	private camera: Camera = { x: 0, y: 0, z: 1 };
	private dpr = 1;

	constructor(private canvas: HTMLCanvasElement) {
		this.context = canvas.getContext('2d', { desynchronized: true })!;
	}

	begin(style: PenStyle, simulated: boolean, camera: Camera, dpr: number): void {
		this.style = style;
		this.simulated = simulated;
		this.clean = false;
		this.camera = camera;
		this.dpr = dpr;
		this.points = [];
	}

	add(points: readonly InkPoint[]): void {
		for (const point of points) {
			const last = this.points[this.points.length - 1];
			if (last && last[0] === point[0] && last[1] === point[1]) continue;
			this.points.push(point);
		}
	}

	get path(): readonly InkPoint[] {
		return this.points;
	}

	/** Shows clean points in place of the ones that were drawn. */
	replace(points: InkPoint[]): void {
		this.points = points;
		this.clean = true;
		this.paint();
	}

	/** Paints the stroke so far. `predicted` points are shown but never kept. */
	paint(predicted: readonly InkPoint[] = []): void {
		this.wipe();
		if (this.points.length === 0) return;
		const points = predicted.length > 0 ? [...this.points, ...predicted] : this.points;
		const { context, camera } = this;
		const scale = camera.z * this.dpr;
		context.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
		const { tool, color, width, grain } = this.style;
		const look = { tool, size: width, sim: this.simulated, clean: this.clean, grain };
		const [x, y] = points[0]!;
		fillInk(context, layersOf(points, look, false), color, grain ? { x, y } : null);
		this.markDirty(points, scale);
	}

	private markDirty(points: readonly InkPoint[], scale: number): void {
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		for (const [x, y] of points) {
			if (x < x0) x0 = x;
			if (x > x1) x1 = x;
			if (y < y0) y0 = y;
			if (y > y1) y1 = y;
		}
		const edge = reach({ ...this.style, s: 1 }) * scale + 2;
		const x = Math.floor((x0 - this.camera.x) * scale - edge);
		const y = Math.floor((y0 - this.camera.y) * scale - edge);
		const w = Math.ceil((x1 - x0) * scale + edge * 2) + 1;
		const h = Math.ceil((y1 - y0) * scale + edge * 2) + 1;
		this.dirty = [x, y, w, h];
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
		return points;
	}

	get active(): boolean {
		return this.points.length > 0;
	}
}
