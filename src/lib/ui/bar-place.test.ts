import { expect, test } from 'vitest';
import { coveredBy, PHONE_PLACE, placeAt, roomForWindow } from './bar-place.ts';

const bar = { width: 500, height: 48 };
const view = { width: 1016, height: 800 };

test('the toolbar stays inside the page and below its top buttons', () => {
	expect(placeAt(-90, -90, bar, view)).toEqual({ x: 0, y: 0 });
	expect(placeAt(5000, 5000, bar, view)).toEqual({ x: 1, y: 1 });
	expect(placeAt(133, 400, bar, view)).toEqual({ x: 0.25, y: 0.5 });
});

test('the toolbar settles on the middle', () => {
	expect(placeAt(266, 64, bar, view)).toEqual({ x: 0.5, y: 0 });
	expect(placeAt(290, 736, bar, view).x).toBeGreaterThan(0.5);
});

test('a view with no room to spare still gives a place', () => {
	expect(placeAt(20, 20, bar, { width: 400, height: 90 })).toEqual({ x: expect.any(Number), y: 0 });
});

test('typing is kept clear of the end of the page where the toolbar is', () => {
	expect(coveredBy(PHONE_PLACE, 800)).toEqual({ top: 56, bottom: 84 });
	expect(coveredBy({ x: 0.5, y: 0 }, 800)).toEqual({ top: 130, bottom: 24 });
});

test('a window on the right keeps clear of the toolbar, which stays where it is', () => {
	const beside = (x: number, y: number) => roomForWindow({ place: { x, y }, ...bar }, view, 380);
	expect(beside(0, 0)).toEqual({ top: 64, bottom: 12 });
	expect(beside(0.5, 0)).toEqual({ top: 122, bottom: 12 });
	expect(beside(1, 1)).toEqual({ top: 64, bottom: 80 });
	expect(roomForWindow({ place: null, width: 1016, height: 56 }, view, 380)).toEqual({ top: 66, bottom: 12 });
	expect(roomForWindow(null, view, 380)).toEqual({ top: 64, bottom: 12 });
});
