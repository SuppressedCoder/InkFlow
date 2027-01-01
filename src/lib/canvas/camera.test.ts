import { expect, test } from 'vitest';
import { between, toPage, zoomAt, type Camera } from './camera.ts';

test('a view on its way goes straight, or stays on the point that is zoomed into', () => {
	const from: Camera = { x: 10, y: 20, z: 1 };
	expect(between(from, { x: 110, y: 0, z: 1 }, 0.25)).toEqual({ x: 35, y: 15, z: 1 });
	const at = { x: 300, y: 200 };
	const to = zoomAt(from, at, 4);
	const halfway = between(from, to, 0.5);
	expect(halfway.z).toBeCloseTo(2);
	expect(toPage(halfway, at).x).toBeCloseTo(toPage(from, at).x);
	expect(toPage(halfway, at).y).toBeCloseTo(toPage(from, at).y);
	expect(between(from, to, 1)).toBe(to);
});
