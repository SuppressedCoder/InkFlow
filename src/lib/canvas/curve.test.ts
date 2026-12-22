import { expect, test } from 'vitest';
import type { Point } from './geometry.ts';
import { segmentAt, smooth } from './curve.ts';

const near = (points: Point[], at: Point) => Math.min(...points.map((p) => Math.hypot(p.x - at.x, p.y - at.y)));
const sharpestTurn = (points: Point[]) => {
	let most = 0;
	for (let i = 2; i < points.length; i++) {
		const [a, b, c] = [points[i - 2]!, points[i - 1]!, points[i]!];
		const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
		most = Math.max(most, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
	}
	return most;
};

test('the curve goes through every knot without a corner', () => {
	const knots = [[0, 0], [80, 120], [200, 40], [230, 60], [400, -50]].map(([x, y]) => ({ x: x!, y: y! }));
	const points = smooth(knots, false);
	for (const knot of knots) expect(near(points, knot)).toBe(0);
	expect(sharpestTurn(points)).toBeLessThan(0.3);
	expect(points[0]).toEqual(knots[0]);
	expect(points.at(-1)).toEqual(knots.at(-1));
});

test('three points make a parabola', () => {
	const points = smooth([{ x: -100, y: 100 }, { x: 0, y: 0 }, { x: 100, y: 100 }], false);
	for (const { x, y } of points) expect(y).toBeCloseTo((x * x) / 100);
});

test('four points make a loop that is nearly a circle, with no seam', () => {
	const points = smooth([{ x: 100, y: 0 }, { x: 0, y: 100 }, { x: -100, y: 0 }, { x: 0, y: -100 }], true);
	for (const { x, y } of points) expect(Math.abs(Math.hypot(x, y) - 100)).toBeLessThan(3);
	expect(points[0]).toEqual(points.at(-1));
	expect(sharpestTurn([...points, points[1]!])).toBeLessThan(0.1);
});

test('two points make a line, and points on top of each other do no harm', () => {
	expect(smooth([{ x: 0, y: 0 }, { x: 9, y: 9 }], false)).toHaveLength(2);
	const same = smooth([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 0 }], false);
	expect(same.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
});

test('a place on the curve is found between its knots', () => {
	const knots = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }];
	expect(segmentAt(knots, false, { x: 50, y: 2 }, 5)).toBe(0);
	expect(segmentAt(knots, false, { x: 150, y: 2 }, 5)).toBe(1);
	expect(segmentAt(knots, false, { x: 150, y: 20 }, 5)).toBeNull();
	const loop = [{ x: 100, y: 0 }, { x: 0, y: 100 }, { x: -100, y: 0 }, { x: 0, y: -100 }];
	expect(segmentAt(loop, true, { x: 71, y: -71 }, 5)).toBe(3);
});
