import { beforeAll, expect, test, vi } from 'vitest';
import { guessAhead } from './ahead.ts';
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

test('a guess goes straight on, and not past a corner or a stop', () => {
	const points = (at: (ms: number) => [number, number]) =>
		Array.from({ length: 10 }, (_, i) => ({ at: [...at(i * 4), 0.5] as InkPoint, time: i * 4 }));
	const on = guessAhead(points((ms) => [ms, 0]))!;
	expect(on[0]).toBeCloseTo(46);
	expect(on[1]).toBeCloseTo(0);
	expect(guessAhead(points((ms) => (ms < 24 ? [ms, 0] : [24, ms - 24])))).toBeNull();
	expect(guessAhead(points((ms) => [Math.min(ms, 24), 0]))).toBeNull();
	expect(guessAhead([])).toBeNull();
});
