import { describe, expect, test } from 'vitest';
import { inkBounds, inkTouches, packPoints, pencilPressure, pencilWidth, unpackPoints, type Ink, type InkPoint } from './stroke.ts';

function ink(points: InkPoint[], extra: Partial<Ink> = {}): Ink {
	return {
		t: 'ink', z: 1, tool: 'pen', color: '#000000', width: 2, sim: false, s: 1,
		...packPoints(points),
		...extra
	};
}

describe('packed points', () => {
	test('come back within a hundredth of a unit', () => {
		const points: InkPoint[] = Array.from({ length: 500 }, (_, i) => [
			100.123 + Math.sin(i / 9) * 40, -80.5 + i * 0.37, (i % 100) / 100
		]);
		const back = unpackPoints(ink(points));
		expect(back).toHaveLength(points.length);
		back.forEach(([x, y, p], i) => {
			expect(Math.abs(x - points[i]![0])).toBeLessThan(0.01);
			expect(Math.abs(y - points[i]![1])).toBeLessThan(0.01);
			expect(Math.abs(p - points[i]![2])).toBeLessThan(0.003);
		});
	});

	test('keep long jumps by splitting them', () => {
		const back = unpackPoints(ink([[0, 0, 0.5], [5000, -3000, 0.5]]));
		expect(back.length).toBeGreaterThan(2);
		expect(back.at(-1)![0]).toBeCloseTo(5000, 1);
		expect(back.at(-1)![1]).toBeCloseTo(-3000, 1);
	});

	test('use five bytes a point', () => {
		expect(ink([[0, 0, 1], [1, 1, 1], [2, 2, 1]]).p.byteLength).toBe(15);
	});
});

test('moving and scaling a stroke moves its bounds', () => {
	const line: InkPoint[] = [[10, 10, 0.5], [20, 10, 0.5]];
	const box = inkBounds(ink(line, { x: 100, y: 50, s: 2 }));
	expect(box.x).toBeCloseTo(100 - 5);
	expect(box.w).toBeCloseTo(20 + 10);
});

test('the eraser touches a stroke between its points, and misses it from afar', () => {
	const line = ink([[0, 0, 0.5], [100, 0, 0.5]]);
	expect(inkTouches(line, { x: 50, y: 3 }, 4)).toBe(true);
	expect(inkTouches(line, { x: 50, y: 30 }, 4)).toBe(false);
	expect(inkTouches(ink([[5, 5, 0.5]]), { x: 6, y: 5 }, 2)).toBe(true);
});

describe('pencil', () => {
	test('writes finer than it shades, however hard it is pressed', () => {
		const writing = pencilWidth(pencilPressure(1, 40));
		const shading = pencilWidth(pencilPressure(0.2, 70));
		expect(writing).toBeLessThan(1.5);
		expect(shading).toBeGreaterThan(5);
		expect(pencilWidth(pencilPressure(0.2, 40))).toBeLessThan(writing);
	});

	test('widens without a jump as it is laid down', () => {
		let before = pencilWidth(pencilPressure(0.4, 40));
		for (let lean = 41; lean <= 90; lean++) {
			const now = pencilWidth(pencilPressure(0.4, lean));
			expect(now).toBeGreaterThanOrEqual(before);
			expect(now - before).toBeLessThan(0.5);
			before = now;
		}
	});

	test('shading stays inside its bounds and can be erased at its edge', () => {
		const points: InkPoint[] = [[0, 0, 1], [50, 0, 1]];
		const shade = ink(points, { tool: 'pencil', grain: true });
		const edge = pencilWidth(1);
		expect(inkBounds(shade).y).toBeLessThanOrEqual(-edge);
		expect(inkTouches(shade, { x: 25, y: edge - 0.5 }, 1)).toBe(true);
		expect(inkTouches(ink(points, { tool: 'pencil' }), { x: 25, y: edge - 0.5 }, 1)).toBe(false);
	});
});
