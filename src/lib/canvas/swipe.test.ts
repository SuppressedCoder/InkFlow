import { expect, test } from 'vitest';
import { coasted, coastTime, Swipe } from './swipe.ts';

/** A swipe over the given places, one every 10 ms. Gives where the page went and how fast it was. */
function swipe(places: [x: number, y: number][], rest = 0) {
	const finger = new Swipe({ x: 0, y: 0 }, 0);
	const page = { x: 0, y: 0 };
	places.forEach(([x, y], i) => {
		const step = finger.to({ x, y }, (i + 1) * 10);
		page.x += step.x;
		page.y += step.y;
	});
	return { page, speed: finger.speed(places.length * 10 + rest) };
}
const line = (x: number, y: number, steps = 20): [number, number][] =>
	Array.from({ length: steps }, (_, i) => [((i + 1) * x) / steps, ((i + 1) * y) / steps]);

test('the page goes up and down without drifting to the side', () => {
	const { page, speed } = swipe(line(40, 200));
	expect(page.x).toBe(0);
	expect(page.y).toBeCloseTo(194, 0);
	expect(speed.x).toBe(0);
	expect(speed.y).toBeCloseTo(1);
	expect(swipe(line(-200, 30)).page.x).toBeCloseTo(-194, 0);
	expect(swipe(line(-200, 30)).page.y).toBe(0);
});

test('a slanted swipe goes anywhere, and so does one that strays far from its line', () => {
	const slanted = swipe(line(160, 200)).page;
	expect(slanted.x / slanted.y).toBeCloseTo(0.8);
	expect(Math.hypot(slanted.x, slanted.y)).toBeCloseTo(Math.hypot(160, 200) - 6);
	const { page } = swipe([...line(0, 100), ...line(200, 0).map(([x, y]): [number, number] => [x, y + 100])]);
	expect(page.x).toBeGreaterThan(100);
});

test('a tap does not move the page, but the first step with the Hand tool does', () => {
	expect(swipe([[1, 1], [2, 3], [3, 4]])).toEqual({ page: { x: 0, y: 0 }, speed: { x: 0, y: 0 } });
	const hand = new Swipe({ x: 10, y: 10 }, 0, true);
	expect(hand.to({ x: 11, y: 13 }, 10)).toEqual({ x: 1, y: 3 });
	expect(hand.to({ x: 11, y: 33 }, 20)).toEqual({ x: 0, y: 20 });
});

test('a finger that rests before it leaves the page stops it', () => {
	expect(swipe(line(0, 200), 100).speed).toEqual({ x: 0, y: 0 });
	expect(swipe([...line(0, 200), ...Array.from({ length: 12 }, (): [number, number] => [0, 200])]).speed).toEqual({ x: 0, y: 0 });
	// A very quick one does not send it off for miles.
	expect(swipe(line(0, 2000)).speed.y).toBe(6);
});

test('a flick starts as fast as the finger was and comes to rest in time', () => {
	expect(coasted(400, 2, 0)).toBe(0);
	expect(coasted(400, 2, 1)).toBeCloseTo(2, 1);
	expect(coasted(-400, -2, 50)).toBeCloseTo(-coasted(400, 2, 50));
	expect(coasted(400, 2, coastTime(400, 2))).toBe(400);
	// With less room it stops sooner.
	expect(coastTime(40, 2)).toBe(coastTime(400, 2) / 10);
	expect(coasted(0, 2, 10)).toBe(0);
	expect(coasted(0, 0, 0)).toBe(0);
});
