import type { Camera } from './camera.ts';
import { intersects, type Rect } from './geometry.ts';

/** Side of a tile in device pixels. */
export const TILE = 512;
/** How long drawing may hold up a frame. What is left is drawn on the next ones. */
const BUDGET_MS = 8;
/** As long for the first look at a page, so that it shows in one piece. */
const FIRST_MS = 120;
const KEEP = 48;

interface Tile {
	/** Null when nothing is drawn there. */
	bitmap: ImageBitmap | null;
	used: number;
}

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Paint = (context: Context2D) => void;

/** What the tile cache needs to know about the ink it draws. */
export interface TileSource {
	/** Draws everything inside `area` with the context already in page coordinates. */
	paint(context: Context2D, area: Rect): void;
	isEmpty(area: Rect): boolean;
}

/**
 * Finished ink, cached as bitmaps. Panning only moves bitmaps; zooming stretches the old
 * ones until sharp replacements are ready. Empty tiles hold no bitmap at all.
 */
export class TileCache {
	private tiles = new Map<string, Tile>();
	private scale = 0;
	private old: { tiles: Map<string, Tile>; scale: number } | null = null;
	private frame = 0;

	constructor(private source: TileSource) {}

	get bitmapCount(): number {
		let n = 0;
		for (const set of [this.tiles, this.old?.tiles]) {
			for (const tile of set?.values() ?? []) if (tile.bitmap) n++;
		}
		return n;
	}

	clear(): void {
		this.tiles.clear();
		this.old = null;
	}

	/** Drops the tiles that touch `area`, so they are drawn again. */
	invalidate(area: Rect): void {
		for (const key of this.tiles.keys()) {
			if (intersects(this.areaOf(key), area)) this.tiles.delete(key);
		}
		this.old = null;
	}

	/** Adds one new stroke to the tiles it crosses without redrawing the rest. */
	append(area: Rect, paint: Paint): void {
		this.old = null;
		for (const [key, tile] of this.tiles) {
			if (!intersects(this.areaOf(key), area)) continue;
			tile.bitmap = this.capture(key, tile.bitmap, paint);
		}
	}

	private areaOf(key: string): Rect {
		const [tx, ty] = key.split(',').map(Number) as [number, number];
		const side = TILE / this.scale;
		return { x: tx * side, y: ty * side, w: side, h: side };
	}

	/**
	 * Draws one tile, on top of what was there before if given. The result is a bitmap
	 * rather than a canvas because copying from a canvas takes a snapshot every time.
	 */
	private capture(key: string, before: ImageBitmap | null, paint: Paint): ImageBitmap {
		const [tx, ty] = key.split(',').map(Number) as [number, number];
		const canvas = new OffscreenCanvas(TILE, TILE);
		const context = canvas.getContext('2d')!;
		if (before) {
			context.drawImage(before, 0, 0);
			before.close();
		}
		context.setTransform(this.scale, 0, 0, this.scale, -tx * TILE, -ty * TILE);
		paint(context);
		return canvas.transferToImageBitmap();
	}

	/**
	 * Draws the view. `settled` is false while a zoom is under way, when sharp tiles
	 * would be thrown out straight away. Returns true if more work is left.
	 */
	draw(
		context: CanvasRenderingContext2D,
		camera: Camera,
		dpr: number,
		width: number,
		height: number,
		settled: boolean
	): boolean {
		const target = camera.z * dpr;
		this.frame++;
		if (this.scale !== target && (settled || this.scale === 0)) {
			// Keep the stretched picture until its replacement is complete.
			if (this.tiles.size > 0) this.old = { tiles: this.tiles, scale: this.scale };
			this.tiles = new Map();
			this.scale = target;
		}
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, width, height);

		if (this.scale !== target) {
			drawStretched(context, this.tiles, this.scale, camera, target, null);
			return true;
		}

		// Whole device pixels, so tiles meet without seams and ink stays sharp.
		const ox = Math.round(camera.x * target);
		const oy = Math.round(camera.y * target);
		const missing: { key: string; x: number; y: number; far: number }[] = [];
		for (let ty = Math.floor(oy / TILE); ty * TILE < oy + height; ty++) {
			for (let tx = Math.floor(ox / TILE); tx * TILE < ox + width; tx++) {
				const key = `${tx},${ty}`;
				const x = tx * TILE - ox;
				const y = ty * TILE - oy;
				const tile = this.tiles.get(key);
				if (tile) {
					tile.used = this.frame;
					if (tile.bitmap) context.drawImage(tile.bitmap, x, y);
				} else {
					const far = Math.hypot(x + TILE / 2 - width / 2, y + TILE / 2 - height / 2);
					missing.push({ key, x, y, far });
				}
			}
		}
		missing.sort((a, b) => a.far - b.far);
		const until = performance.now() + (this.tiles.size > 0 || this.old ? BUDGET_MS : FIRST_MS);
		let left = 0;
		for (const { key, x, y } of missing) {
			if (left > 0 || performance.now() > until) {
				left++;
				if (this.old) {
					const clip = { x, y, w: TILE, h: TILE };
					drawStretched(context, this.old.tiles, this.old.scale, camera, target, clip);
				}
				continue;
			}
			const tile = this.render(key);
			this.tiles.set(key, tile);
			if (tile.bitmap) context.drawImage(tile.bitmap, x, y);
		}
		if (left === 0) this.old = null;
		this.evict();
		return left > 0;
	}

	private render(key: string): Tile {
		const area = this.areaOf(key);
		if (this.source.isEmpty(area)) return { bitmap: null, used: this.frame };
		const bitmap = this.capture(key, null, (context) => this.source.paint(context, area));
		return { bitmap, used: this.frame };
	}

	private evict(): void {
		if (this.tiles.size <= KEEP) return;
		const stale = [...this.tiles].filter(([, t]) => t.used !== this.frame);
		stale.sort((a, b) => a[1].used - b[1].used);
		for (const [key] of stale.slice(0, this.tiles.size - KEEP)) this.tiles.delete(key);
	}
}

function drawStretched(
	context: CanvasRenderingContext2D,
	tiles: Map<string, Tile>,
	scale: number,
	camera: Camera,
	target: number,
	clip: Rect | null
): void {
	const ratio = target / scale;
	const side = TILE * ratio;
	context.save();
	if (clip) {
		context.beginPath();
		context.rect(clip.x, clip.y, clip.w, clip.h);
		context.clip();
	}
	for (const [key, tile] of tiles) {
		if (!tile.bitmap) continue;
		const [tx, ty] = key.split(',').map(Number) as [number, number];
		const x = tx * side - camera.x * target;
		const y = ty * side - camera.y * target;
		if (clip && !intersects({ x, y, w: side, h: side }, clip)) continue;
		context.drawImage(tile.bitmap, x, y, side, side);
	}
	context.restore();
}
