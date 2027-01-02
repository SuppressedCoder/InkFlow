import { beforeAll, expect, test, vi } from 'vitest';
import { guessAhead } from './ahead.ts';
import { between } from './between.ts';
import { LiveStroke } from './live-stroke.ts';
import type { InkPoint } from './stroke.ts';

let parts = 0;
beforeAll(() => {
	vi.stubGlobal('Path2D', class {
		moveTo() {}
		quadraticCurveTo() {}
		closePath() {}
		addPath() {
			parts++;
		}
	});
});

const wave = (i: number): InkPoint => [i * 1.5, 20 * Math.sin(i / 8), 0.5];

test('the end of a long line costs no more than its start', () => {
	const stroke = new LiveStroke({ tool: 'pencil', size: 2, sim: false, grain: true });
	for (let i = 0; i < 5000; i++) {
		stroke.add(wave(i));
		parts = 0;
		const { area } = stroke.update()!;
		expect(area.w).toBeLessThan(120);
		expect(area.h).toBeLessThan(80);
		expect(parts).toBeLessThan(20);
	}
});

test('the line always reaches the pen', () => {
	for (const sim of [false, true]) {
		const stroke = new LiveStroke({ tool: 'pen', size: 2, sim });
		for (let i = 0; i < 200; i++) {
			const [x, y, p] = wave(i);
			stroke.add([x, y, p]);
			const { area } = stroke.update()!;
			expect(x).toBeGreaterThanOrEqual(area.x);
			expect(x).toBeLessThanOrEqual(area.x + area.w);
		}
	}
});

const moving = (at: (ms: number) => [number, number]) =>
	Array.from({ length: 10 }, (_, i) => ({ at: [...at(i * 4), 0.5] as InkPoint, time: i * 4 }));

test('a guess goes straight on, and not past a corner or a stop', () => {
	const on = guessAhead(moving((ms) => [ms, 0])).at(-1)!;
	expect(on[0]).toBeCloseTo(68);
	expect(on[1]).toBeCloseTo(0);
	expect(guessAhead(moving((ms) => (ms < 24 ? [ms, 0] : [24, ms - 24])))).toEqual([]);
	expect(guessAhead(moving((ms) => [Math.min(ms, 24), 0]))).toEqual([]);
	expect(guessAhead([])).toEqual([]);
});

test('a guess goes less far when the pen changes its speed, and as far as it is told to', () => {
	const ahead = (at: (ms: number) => number, far?: number) => {
		const points = moving((ms) => [at(ms), 0]);
		return (guessAhead(points, far).at(-1)?.[0] ?? points.at(-1)!.at[0]) - points.at(-1)!.at[0];
	};
	expect(ahead((ms) => ms)).toBeCloseTo(32);
	// Twice as fast at the end as 12 ms before.
	expect(ahead((ms) => 2 ** (ms / 12)) / (2 ** 3 - 2 ** 2)).toBeLessThan(1.5);
	expect(ahead((ms) => ms, 0.5)).toBeCloseTo(16);
	expect(ahead((ms) => ms, 0)).toBe(0);
});

test('a guess in a fast curve bends with it', () => {
	// A circle of 40 pixels, four times a second.
	const ahead = guessAhead(moving((ms) => [40 * Math.cos(ms / 40), 40 * Math.sin(ms / 40)]));
	expect(ahead.length).toBeGreaterThan(2);
	for (const [x, y] of ahead) expect(Math.abs(Math.hypot(x, y) - 40)).toBeLessThan(0.5);
});

test('points that are far apart get a curve between them, and close ones nothing', () => {
	const on = (angle: number): InkPoint => [40 * Math.cos(angle), 40 * Math.sin(angle), angle];
	const [a, b, c, d] = [on(0), on(0.5), on(1), on(1.5)];
	// Also where the line starts and ends.
	for (const [before, after] of [[a, d], [undefined, d], [a, undefined]]) {
		const curve = between(before, b, c, after, 5);
		expect(curve).toHaveLength(3);
		for (const [x, y] of curve) expect(Math.abs(Math.hypot(x, y) - 40)).toBeLessThan(0.3);
		expect(curve[1]![2]).toBeCloseTo(0.75);
	}
	expect(between(a, b, c, d, 20)).toEqual([]);
	expect(between(undefined, [0, 0, 1], [10, 0, 1], undefined, 5)).toEqual([[5, 0, 1]]);
});
