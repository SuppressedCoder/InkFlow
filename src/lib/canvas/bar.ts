import { intersects, type Point, type Rect } from './geometry.ts';

/** What a bar has to fit into, in pixels of the view. */
export interface BarView {
	/** The width that no window covers. */
	clear: number;
	height: number;
	/** What the toolbar takes above and below. */
	covered: { top: number; bottom: number };
	/** The title of the page and its date. */
	titleBox: Rect;
}

const SIDE = 8;

/**
 * Where the bar of something on the page goes: above it, or below it where there is no room. It
 * leaves the title of the page in sight, and steps to the side of it if that is enough.
 */
export function placeBar(
	view: BarView,
	box: Rect,
	bar: { w: number; h: number },
	{ above = 12, below = 14, centered = false } = {}
): Point {
	const { clear, covered, titleBox } = view;
	const lowest = view.height - covered.bottom - bar.h;
	const widest = clear - bar.w - SIDE;
	const x = Math.max(SIDE, Math.min(widest, centered ? box.x + box.w / 2 - bar.w / 2 : box.x));
	const over = { x, y: box.y - above - bar.h };
	const under = { x, y: box.y + box.h + below };
	if (over.y >= covered.top) {
		if (!intersects({ ...over, ...bar }, titleBox)) return over;
		const beside = titleBox.x + titleBox.w + 16;
		if (beside <= widest) return { ...over, x: beside };
		if (under.y > lowest) return over;
	}
	return under.y <= lowest ? under : { x, y: Math.max(covered.top, Math.min(lowest, over.y)) };
}
