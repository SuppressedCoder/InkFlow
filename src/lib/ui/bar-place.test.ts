import { expect, test } from 'vitest';
import { coveredBy, HOME_PLACE, PHONE_PLACE, placeAt } from './bar-place.ts';

const bar = { width: 500, height: 48 };
const view = { width: 1016, height: 800 };

test('the toolbar stays inside the page and below its top buttons', () => {
	expect(placeAt(-90, -90, bar, view)).toEqual({ x: 0, y: 0 });
	expect(placeAt(5000, 5000, bar, view)).toEqual({ x: 1, y: 1 });
	expect(placeAt(133, 400, bar, view)).toEqual({ x: 0.25, y: 0.5 });
});

test('the toolbar settles on the middle', () => {
	expect(placeAt(266, 64, bar, view)).toEqual(HOME_PLACE);
	expect(placeAt(290, 736, bar, view).x).toBeGreaterThan(0.5);
});

test('a view with no room to spare still gives a place', () => {
	expect(placeAt(20, 20, bar, { width: 400, height: 90 })).toEqual({ x: expect.any(Number), y: 0 });
});

test('typing is kept clear of the end of the page where the toolbar is', () => {
	expect(coveredBy(PHONE_PLACE, 800)).toEqual({ top: 56, bottom: 84 });
	expect(coveredBy(HOME_PLACE, 800)).toEqual({ top: 130, bottom: 24 });
});
