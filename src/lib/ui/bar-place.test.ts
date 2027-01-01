import { expect, test } from 'vitest';
import { coveredBy, PHONE_PLACE, placeAt, roomForDrawer } from './bar-place.ts';

const bar = { width: 500, height: 48 };
const view = { width: 1016, height: 800 };

test('the toolbar stays inside the page', () => {
	expect(placeAt(-90, -90, bar, view)).toEqual({ x: 0, y: 0 });
	expect(placeAt(5000, 5000, bar, view)).toEqual({ x: 1, y: 1 });
	expect(placeAt(133, 372, bar, view)).toEqual({ x: 0.25, y: 0.5 });
});

test('the toolbar settles on the middle', () => {
	expect(placeAt(266, 8, bar, view)).toEqual({ x: 0.5, y: 0 });
	expect(placeAt(290, 736, bar, view).x).toBeGreaterThan(0.5);
});

test('a view with no room to spare still gives a place', () => {
	expect(placeAt(20, 20, bar, { width: 400, height: 60 })).toEqual({ x: expect.any(Number), y: expect.any(Number) });
});

test('typing is kept clear of the end of the page where the toolbar is', () => {
	expect(coveredBy(PHONE_PLACE, 800)).toEqual({ top: 12, bottom: 84 });
	expect(coveredBy({ x: 0.5, y: 0 }, 800)).toEqual({ top: 74, bottom: 24 });
	// Above the page it covers nothing.
	expect(coveredBy(null, 800)).toEqual({ top: 12, bottom: 24 });
});

test('the drawer keeps clear of a toolbar on the page, which stays where it is', () => {
	const beside = (x: number, y: number) => roomForDrawer({ place: { x, y }, ...bar }, view, 380);
	expect(beside(0, 0)).toEqual({ top: 0, bottom: 0 });
	expect(beside(1, 0)).toEqual({ top: 64, bottom: 0 });
	expect(beside(1, 1)).toEqual({ top: 0, bottom: 80 });
	expect(roomForDrawer({ place: null, width: 1016, height: 56 }, view, 380)).toEqual({ top: 0, bottom: 0 });
	expect(roomForDrawer(null, view, 380)).toEqual({ top: 0, bottom: 0 });
});
