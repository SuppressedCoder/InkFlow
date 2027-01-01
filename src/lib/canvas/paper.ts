import type { Camera } from './camera.ts';
import type { Point, Rect } from './geometry.ts';

/** How a page is laid out. One without any of these is an infinite canvas. */
export type PaperSize = 'scroll' | 'letter' | 'a4';

/** One column that never ends, or sheets below each other. Lengths are 96 to the inch. */
export interface Paper {
	id: PaperSize;
	w: number;
	/** Height of a sheet. Infinite for a column. */
	h: number;
}

const PAPER: Record<PaperSize, Paper> = {
	scroll: { id: 'scroll', w: 816, h: Infinity },
	letter: { id: 'letter', w: 816, h: 1056 },
	a4: { id: 'a4', w: 794, h: 1123 }
};

/** Unknown names, as from a newer version, give an infinite canvas. */
export const paperOf = (size: string | null): Paper | null =>
	size && Object.hasOwn(PAPER, size) ? PAPER[size as PaperSize] : null;

/** The title starts at 0, 0, so paper begins this far to the left of it and above it. */
export const LEFT = -72;
export const TOP = -56;
/** Between two sheets. */
export const GAP = 32;
/** What is placed on a sheet keeps this far from its top and bottom. */
export const MARGIN = 56;
/** Seen beside paper, in pixels of the screen. */
const EDGE = 12;

/** The width between the margins. */
export const roomOn = (paper: Paper) => paper.w + 2 * LEFT;

const topOf = (paper: Paper, n: number) => (n === 0 ? TOP : TOP + n * (paper.h + GAP));
const numberAt = (paper: Paper, y: number) => Math.max(0, Math.floor((y - TOP) / (paper.h + GAP)));

/** The sheets in view. There is always another one below. Of a column, only the part in view. */
export function sheetsIn(paper: Paper, view: Rect): { n: number; box: Rect }[] {
	const end = view.y + view.h;
	if (paper.h === Infinity) {
		// Its ends stay out of view, except for the top of the page.
		const y = Math.max(TOP, view.y - GAP);
		return end > TOP ? [{ n: 0, box: { x: LEFT, y, w: paper.w, h: end + GAP - y } }] : [];
	}
	const found = [];
	for (let n = numberAt(paper, view.y); topOf(paper, n) < end; n++) {
		found.push({ n, box: { x: LEFT, y: topOf(paper, n), w: paper.w, h: paper.h } });
	}
	return found;
}

export function onPaper(paper: Paper, { x, y }: Point): boolean {
	if (x < LEFT || x > LEFT + paper.w || y < TOP) return false;
	return y <= topOf(paper, numberAt(paper, y)) + paper.h;
}

/**
 * Where something `h` tall goes that should start at `y`: there, or on the next sheet if it fits
 * only there. It keeps `below` from the end of the sheet.
 */
export function fitOnSheet(paper: Paper | null, y: number, h: number, below = MARGIN): number {
	if (!paper || paper.h === Infinity || h > paper.h - MARGIN - below) return y;
	const n = numberAt(paper, y);
	const start = topOf(paper, n) + MARGIN;
	if (y + h <= topOf(paper, n) + paper.h - below) return y;
	return y <= start ? start : topOf(paper, n + 1) + MARGIN;
}

/**
 * Keeps paper in view: it moves up and down, and sideways only when it is wider than the view.
 * `extent` is what is on the page, which may lie beside the paper after a page was changed.
 * With `behind` of the view's right side under a window, the paper stays where it is, but it can
 * be moved out to the left of the window.
 */
export function keepOnPaper(
	camera: Camera,
	paper: Paper,
	extent: Rect | null,
	width: number,
	covered: number,
	behind = 0
): Camera {
	const { z } = camera;
	const edge = EDGE / z;
	const left = Math.min(LEFT, extent?.x ?? LEFT) - edge;
	const end = Math.max(LEFT + paper.w, extent ? extent.x + extent.w : LEFT) + edge;
	const right = end - width / z;
	const fits = left > right;
	const middle = Math.max(right, Math.min(left, middleOf(paper, width / z)));
	let most = fits ? middle : right;
	if (behind > 0) {
		const beside = (width - behind) / z;
		most = Math.max(most, end - beside, middleOf(paper, beside));
	}
	const x = Math.max(fits ? middle : left, Math.min(most, camera.x));
	return { x, y: Math.max(camera.y, Math.min(TOP, extent?.y ?? TOP) - covered / z), z };
}

/** Where a view this wide begins with the paper in its middle, or with its left side if it is narrower. */
export const startOf = (paper: Paper, width: number, z: number) =>
	Math.min(LEFT - EDGE / z, middleOf(paper, width / z));

const middleOf = (paper: Paper, width: number) => LEFT + (paper.w - width) / 2;

/** The largest zoom, up to full size, that shows the whole width. */
export const zoomToFit = (paper: Paper, width: number) => Math.min(1, (width - 2 * EDGE) / paper.w);
