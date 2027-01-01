/** Where the toolbar stands once it was moved: how far along the free room it is, from 0 to 1 each way. */
export interface BarPlace {
	x: number;
	y: number;
}

/** In the middle of the lower edge, where the thumbs that hold a phone reach. */
export const AT_BOTTOM: BarPlace = { x: 0.5, y: 1 };

/** Room kept free around the toolbar. */
export const BAR_ROOM = { side: 8, top: 8, bottom: 16 };
const TALLEST = 54;
/** This near to the middle, the toolbar settles on it. */
const SETTLE = 12;

const within = (n: number) => Math.max(0, Math.min(1, n));

/** The place for a toolbar of size `bar`, in a view of size `view`, with its corner at `left`, `top`. */
export function placeAt(
	left: number,
	top: number,
	bar: { width: number; height: number },
	view: { width: number; height: number }
): BarPlace {
	const across = Math.max(1, view.width - 2 * BAR_ROOM.side - bar.width);
	const down = Math.max(1, view.height - BAR_ROOM.top - BAR_ROOM.bottom - bar.height);
	const x = left - BAR_ROOM.side;
	return {
		x: Math.abs(x - across / 2) <= SETTLE ? 0.5 : within(x / across),
		y: within((top - BAR_ROOM.top) / down)
	};
}

/**
 * How much of the top and bottom of a page what is on it keeps free of the toolbar. Above the page
 * (null), and in the middle of it, the toolbar takes neither.
 */
export function coveredBy(place: BarPlace | null, height: number): { top: number; bottom: number } {
	const free = { top: 12, bottom: 24 };
	if (!place) return free;
	const top = BAR_ROOM.top + place.y * (height - BAR_ROOM.top - BAR_ROOM.bottom - TALLEST);
	if (place.y > 2 / 3) return { ...free, bottom: height - top + 14 };
	if (place.y < 1 / 3) return { ...free, top: top + TALLEST + 12 };
	return free;
}

/**
 * How much the drawer on the right leaves free above and below. The toolbar keeps its place, so
 * where the two would meet, the drawer takes the larger room above or below it.
 */
export function roomForDrawer(
	bar: { place: BarPlace | null; width: number; height: number } | null,
	view: { width: number; height: number },
	width: number
): { top: number; bottom: number } {
	const all = { top: 0, bottom: 0 };
	if (!bar?.place) return all;
	const { place } = bar;
	const right = BAR_ROOM.side + place.x * (view.width - 2 * BAR_ROOM.side - bar.width) + bar.width;
	if (right <= view.width - width) return all;
	const top = BAR_ROOM.top + place.y * (view.height - BAR_ROOM.top - BAR_ROOM.bottom - bar.height);
	const under = top + bar.height + 8;
	// The pen in hand stands out above the toolbar.
	const over = view.height - top + 16;
	return view.height - over > view.height - under ? { ...all, bottom: over } : { ...all, top: under };
}
