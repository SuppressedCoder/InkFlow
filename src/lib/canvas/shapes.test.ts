import { describe, expect, test } from 'vitest';
import type { Point } from './geometry.ts';
import { follow, outline, recognize, type Shape } from './shapes.ts';

/** A hand that shakes a little and wanders off, the same way every time for one seed. */
function byHand(path: (t: number) => [number, number], seed: number, shake = 1.5, drift = 5): Point[] {
	let state = seed * 7919 + 1;
	const random = () => ((state = (state * 48271) % 2147483647) / 2147483647) * 2 - 1;
	const [a, b] = [random() * 3, random() * 3];
	return Array.from({ length: 90 }, (_, i) => {
		const t = i / 89;
		const [x, y] = path(t);
		return {
			x: x + shake * random() + drift * Math.sin(4 * t + a),
			y: y + shake * random() + drift * Math.sin(5 * t + b)
		};
	});
}
const through =
	(...corners: [number, number][]) =>
	(t: number): [number, number] => {
		const at = Math.min(t * (corners.length - 1), corners.length - 1.0001);
		const i = Math.floor(at);
		const [a, b] = [corners[i]!, corners[i + 1]!];
		return [a[0] + (b[0] - a[0]) * (at - i), a[1] + (b[1] - a[1]) * (at - i)];
	};
const round =
	(rx: number, ry: number, turns = 1, tilt = 0) =>
	(t: number): [number, number] => {
		const [x, y] = [rx * Math.cos(2 * Math.PI * t * turns), ry * Math.sin(2 * Math.PI * t * turns)];
		return [300 + x * Math.cos(tilt) - y * Math.sin(tilt), 300 + x * Math.sin(tilt) + y * Math.cos(tilt)];
	};
const what = (shape: Shape | null) =>
	!shape ? 'nothing' : shape.kind === 'polygon' ? `${shape.corners.length} corners` : shape.kind;

const DRAWINGS: [name: string, path: (t: number) => [number, number], expected: string][] = [
	['a line', through([0, 0], [200, 90]), 'line'],
	['a circle', round(80, 80), 'ellipse'],
	['a circle drawn past its start', round(80, 80, 1.08), 'ellipse'],
	['a circle left open', round(80, 80, 0.94), 'ellipse'],
	['a flat ellipse', round(120, 50), 'ellipse'],
	['a tilted ellipse', round(120, 60, 1, 0.6), 'ellipse'],
	['a rectangle', through([0, 0], [220, 0], [220, 120], [0, 120], [0, 0]), '4 corners'],
	['a square', through([0, 0], [150, 0], [150, 150], [0, 150], [0, 0]), '4 corners'],
	['a square started on a side', through([75, 0], [150, 0], [150, 150], [0, 150], [0, 0], [75, 0]), '4 corners'],
	['a diamond', through([100, 0], [200, 100], [100, 200], [0, 100], [100, 0]), '4 corners'],
	['a triangle', through([100, 0], [200, 170], [0, 170], [100, 0]), '3 corners'],
	['a right triangle', through([0, 0], [0, 150], [200, 150], [0, 0]), '3 corners'],
	['an arrow', through([0, 0], [100, 40], [200, 80], [165, 85], [200, 80], [178, 50]), 'arrow'],
	['a letter S', (t) => [100 + 50 * Math.sin(6 * t), 200 * t], 'nothing'],
	['a corner', through([0, 0], [0, 150], [150, 150]), 'nothing'],
	['a spiral', (t) => [(20 + 90 * t) * Math.cos(15 * t), (20 + 90 * t) * Math.sin(15 * t)], 'nothing'],
	['a star', through([100, 0], [160, 180], [5, 70], [195, 70], [40, 180], [100, 0]), 'nothing'],
	['a figure eight', (t) => [100 * Math.sin(2 * Math.PI * t), 60 * Math.sin(4 * Math.PI * t)], 'nothing'],
	['a letter Z', through([0, 0], [120, 0], [0, 140], [120, 140]), 'nothing']
];

describe('what a rough drawing was meant to be', () => {
	test.each(DRAWINGS)('%s', (_, path, expected) => {
		const seen = Array.from({ length: 40 }, (_, seed) => what(recognize(byHand(path, seed), 30)));
		expect(seen.filter((s) => s !== expected)).toEqual([]);
	});

	test('nearly level, upright, square, and round become exactly that', () => {
		const line = recognize(byHand(through([0, 0], [200, 8]), 1, 1, 0), 30);
		expect(line?.kind === 'line' && line.to.y - line.from.y).toBeCloseTo(0);
		const box = recognize(byHand(through([0, 0], [150, 4], [147, 150], [-3, 146], [0, 0]), 1), 30);
		if (box?.kind !== 'polygon') throw new Error('not a box');
		const [a, b, c] = box.corners as [Point, Point, Point];
		expect(a.y).toBeCloseTo(b.y);
		expect(b.x).toBeCloseTo(c.x);
		expect(b.x - a.x).toBeCloseTo(c.y - b.y);
		const circle = recognize(byHand(round(84, 78), 1), 30);
		expect(circle?.kind === 'ellipse' && circle.rx === circle.ry).toBe(true);
	});

	test('small marks stay as they are, and so does a dot', () => {
		expect(recognize(byHand(round(8, 8), 1, 0.2, 0.5), 30)).toBeNull();
		expect(recognize([{ x: 1, y: 1 }], 30)).toBeNull();
	});
});

test('a held shape follows the pointer', () => {
	const line: Shape = { kind: 'line', from: { x: 0, y: 0 }, to: { x: 100, y: 50 } };
	expect(follow(line, { x: 100, y: 50 }, { x: 160, y: 120 })).toMatchObject({ to: { x: 160, y: 120 } });
	const circle: Shape = { kind: 'ellipse', center: { x: 0, y: 0 }, rx: 50, ry: 50, angle: 0 };
	expect(follow(circle, { x: 50, y: 0 }, { x: 100, y: 0 })).toMatchObject({ rx: 100, ry: 100 });
	const path = outline(circle);
	expect(Math.hypot(path[0]!.x - path.at(-1)!.x, path[0]!.y - path.at(-1)!.y)).toBeLessThan(0.001);
});
