/** Where the toolbar stands once it was moved: how far along the free room it is, from 0 to 1 each way. */
export interface BarPlace {
	x: number;
	y: number;
}

/** On a phone, thumbs reach the bottom. */
export const PHONE_PLACE: BarPlace = { x: 0.5, y: 1 };

/** Room kept free around the toolbar. The buttons along the top of the page are never covered. */
export const BAR_ROOM = { side: 8, top: 64, bottom: 16 };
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

/** How much of a view the toolbar takes while it lies along the top, `dock` tall. */
export const coveredByDock = (dock: number) => ({ top: dock + 12, bottom: 24 });

/** How much of the top and bottom of a view the toolbar takes. In the middle it takes neither. */
export function coveredBy(place: BarPlace, height: number): { top: number; bottom: number } {
	const top = BAR_ROOM.top + place.y * (height - BAR_ROOM.top - BAR_ROOM.bottom - TALLEST);
	if (place.y > 2 / 3) return { top: 56, bottom: height - top + 14 };
	if (place.y < 1 / 3) return { top: top + TALLEST + 12, bottom: 24 };
	return { top: 56, bottom: 24 };
}

/** A window on the right keeps this far from the edges of the page. */
export const WINDOW_EDGE = 12;

/**
 * How far from the top and bottom of a view a window on its right side stays. The toolbar keeps
 * its place, so where the two would meet, the window takes the larger room above or below it.
 */
export function roomForWindow(
	bar: { place: BarPlace | null; width: number; height: number } | null,
	view: { width: number; height: number },
	width: number
): { top: number; bottom: number } {
	const all = { top: BAR_ROOM.top, bottom: WINDOW_EDGE };
	if (!bar) return all;
	const { place } = bar;
	if (!place) return { ...all, top: bar.height + 10 };
	const right = BAR_ROOM.side + place.x * (view.width - 2 * BAR_ROOM.side - bar.width) + bar.width;
	if (right + WINDOW_EDGE <= view.width - WINDOW_EDGE - width) return all;
	const top = BAR_ROOM.top + place.y * (view.height - BAR_ROOM.top - BAR_ROOM.bottom - bar.height);
	const under = top + bar.height + 10;
	// The pen in hand stands out above the toolbar.
	const over = view.height - top + 16;
	const roomOver = view.height - over - all.top;
	const roomUnder = view.height - under - all.bottom;
	return roomOver > roomUnder ? { ...all, bottom: over } : { ...all, top: under };
}
