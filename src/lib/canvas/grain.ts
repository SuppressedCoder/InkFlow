import type { InkLayers } from './stroke.ts';
import type { Context2D } from './tiles.ts';

/** Side of the picture of paper, in pixels, and how many of them cover one unit of the page. */
const SIDE = 256;
const DENSITY = 2;

/** How much pencil each spot of rough paper takes, from 0 to 1. It repeats without a seam. */
function paper(): Float32Array {
	let seed = 7;
	const random = () => {
		// The same paper every time, so a page looks the same wherever it is opened.
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 2 ** 32;
	};
	const noise = Float32Array.from({ length: SIDE * SIDE }, random);
	const at = (x: number, y: number) => noise[((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)]!;
	return noise.map((own, i) => {
		const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
		const beside = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1);
		const tooth = own * 0.4 + beside * 0.15;
		return Math.max(0.3, Math.min(1, 0.72 + (tooth - 0.5) * 2.6));
	});
}

let rough: Float32Array | undefined;
const patterns = new Map<string, CanvasPattern>();

/** Rough paper in one color. */
function grainOf(context: Context2D, color: string): CanvasPattern {
	const known = patterns.get(color);
	if (known) return known;
	rough ??= paper();
	const canvas = new OffscreenCanvas(SIDE, SIDE);
	const own = canvas.getContext('2d')!;
	own.fillStyle = color;
	own.fillRect(0, 0, SIDE, SIDE);
	const picture = own.getImageData(0, 0, SIDE, SIDE);
	for (const [i, much] of rough.entries()) picture.data[i * 4 + 3] = much * 255;
	own.putImageData(picture, 0, 0);
	const pattern = context.createPattern(canvas, 'repeat')!;
	patterns.set(color, pattern);
	return pattern;
}

/**
 * Fills a stroke. Grain starts at `from`, the first point of the stroke, so it stays the same
 * while the stroke is written, finished, and moved.
 */
export function fillInk(
	context: Context2D,
	layers: InkLayers,
	color: string,
	grainFrom: { x: number; y: number } | null,
	strength = 1
): void {
	if (grainFrom) {
		const pattern = grainOf(context, color);
		pattern.setTransform(new DOMMatrix([1 / DENSITY, 0, 0, 1 / DENSITY, grainFrom.x, grainFrom.y]));
		context.fillStyle = pattern;
	} else context.fillStyle = color;
	for (const { path, opacity } of layers) {
		context.globalAlpha = opacity * strength;
		context.fill(path);
	}
}
