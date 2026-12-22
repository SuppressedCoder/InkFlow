import type { Point, Rect } from './geometry.ts';

/** The part of a picture that shows when it isn't cropped. */
export const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 };

/** Where the whole picture would be, given where its visible part is. */
export function fullRect({ x, y, w, h, crop }: Rect & { crop?: Rect | null }): Rect {
	const c = crop ?? WHOLE;
	const full = { w: w / c.w, h: h / c.h };
	return { x: x - c.x * full.w, y: y - c.y * full.h, ...full };
}

/** The part of `full` inside `keep`, as fractions. Null when that is all of it. */
export function cropOf(full: Rect, keep: Rect): Rect | null {
	const crop = {
		x: (keep.x - full.x) / full.w,
		y: (keep.y - full.y) / full.h,
		w: keep.w / full.w,
		h: keep.h / full.h
	};
	const all = crop.x < 0.001 && crop.y < 0.001 && crop.w > 0.999 && crop.h > 0.999;
	return all ? null : crop;
}

/** Which edges a handle moves: -1 for left or top, 1 for right or bottom, 0 for neither. */
export type Grip = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];

/** Moves some edges of `keep`, or all of it for the grip [0, 0], without leaving the picture. */
export function dragCrop(full: Rect, keep: Rect, [gx, gy]: Grip, by: Point, least: number): Rect {
	if (gx === 0 && gy === 0) {
		return {
			...keep,
			x: clamp(keep.x + by.x, full.x, full.x + full.w - keep.w),
			y: clamp(keep.y + by.y, full.y, full.y + full.h - keep.h)
		};
	}
	const [x, w] = dragSide(full.x, full.w, keep.x, keep.w, gx, by.x, least);
	const [y, h] = dragSide(full.y, full.h, keep.y, keep.h, gy, by.y, least);
	return { x, y, w, h };
}

function dragSide(
	from: number, length: number, start: number, size: number, grip: number, by: number, least: number
): [start: number, size: number] {
	const end = start + size;
	const small = Math.min(least, size);
	if (grip < 0) {
		const moved = clamp(start + by, from, end - small);
		return [moved, end - moved];
	}
	if (grip > 0) return [start, clamp(end + by, start + small, from + length) - start];
	return [start, size];
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
