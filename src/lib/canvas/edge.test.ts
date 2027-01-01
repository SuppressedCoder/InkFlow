import { expect, test } from 'vitest';
import { edgeSpeed, setOff } from './edge.ts';

const view = { x: 0, y: 10, w: 1000, h: 700 };

test('the page comes along towards the edge that something is held at', () => {
	expect(edgeSpeed({ x: 500, y: 300 }, view)).toEqual({ x: 0, y: 0 });
	expect(edgeSpeed({ x: 500, y: 710 }, view)).toEqual({ x: 0, y: 0.7 });
	expect(edgeSpeed({ x: 500, y: 10 }, view)).toEqual({ x: 0, y: -0.7 });
	expect(edgeSpeed({ x: 1000, y: 300 }, view)).toEqual({ x: 0.7, y: 0 });
});

test('it goes faster the further out that is, up to a limit', () => {
	const down = (y: number) => edgeSpeed({ x: 500, y }, view).y;
	expect(down(680)).toBeGreaterThan(0);
	expect(down(690)).toBeGreaterThan(down(680) * 2);
	expect(down(725)).toBeGreaterThan(down(710));
	expect(down(2000)).toBe(down(1000));
});

test('it sets off after a moment, and slowly', () => {
	expect(setOff(100)).toBe(0);
	expect(setOff(300)).toBeGreaterThan(0);
	expect(setOff(300)).toBeLessThan(0.5);
	expect(setOff(5000)).toBe(1);
});
