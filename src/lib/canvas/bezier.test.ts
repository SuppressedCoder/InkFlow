import { expect, test } from 'vitest';
import {
	corner, flatten, isSmooth, length, minus, nearestOn, pullHandle, reversed, split, straighten,
	toggleCorner, type Anchor
} from './bezier.ts';
import { anchorsThrough } from './curve.ts';
import type { Point } from './geometry.ts';

const away = (points: Point[], at: Point) => Math.min(...points.map((p) => length(minus(p, at))));
const wave: Anchor[] = [
	{ x: 0, y: 0, in: { x: 0, y: 0 }, out: { x: 60, y: -80 } },
	{ x: 200, y: 0, in: { x: -60, y: -80 }, out: { x: 30, y: 40 } },
	{ x: 300, y: 100, in: { x: 0, y: 0 }, out: { x: 0, y: 0 } }
];

test('points without handles make straight lines', () => {
	const box = [[0, 0], [90, 0], [90, 50], [0, 50]].map(([x, y]) => corner({ x: x!, y: y! }));
	expect(flatten(box, false)).toHaveLength(4);
	expect(flatten(box, true)).toHaveLength(5);
	expect(flatten(box, true).at(-1)).toEqual({ x: 0, y: 0 });
	expect(flatten([], true)).toEqual([]);
	expect(flatten(box.slice(0, 1), true)).toEqual([{ x: 0, y: 0 }]);
});

test('a point added on the path keeps its shape', () => {
	const found = nearestOn(wave, false, { x: 100, y: -58 }, 5)!;
	expect(found.segment).toBe(0);
	expect(nearestOn(wave, false, { x: 100, y: 0 }, 5)).toBeNull();
	const more = split(wave, found.segment, found.t);
	expect(more).toHaveLength(4);
	expect(isSmooth(more[1]!)).toBe(true);
	const before = flatten(wave, false);
	for (const p of flatten(more, false)) expect(away(before, p)).toBeLessThan(2);
	const back = flatten(reversed(more), false);
	for (const p of back) expect(away(before, p)).toBeLessThan(2);
	expect(back[0]).toEqual({ x: 300, y: 100 });
	// On a straight side it is a corner too.
	const line = split([corner({ x: 0, y: 0 }), corner({ x: 100, y: 0 })], 0, 0.5);
	expect(line[1]).toEqual(corner({ x: 50, y: 0 }));
	// The last side of a closed path ends at its first point.
	expect(split(wave, 2, 0.5)).toHaveLength(4);
});

test('the other handle of a smooth point turns along and keeps its length', () => {
	const anchor = { x: 0, y: 0, in: { x: -30, y: 0 }, out: { x: 50, y: 0 } };
	const turned = pullHandle(anchor, 'out', { x: 0, y: 80 }, false);
	expect(turned.in.x).toBeCloseTo(0);
	expect(turned.in.y).toBeCloseTo(-30);
	expect(isSmooth(turned)).toBe(true);
	const broken = pullHandle(anchor, 'out', { x: 0, y: 80 }, true);
	expect(broken.in).toEqual(anchor.in);
	expect(isSmooth(broken)).toBe(false);
});

test('a corner becomes smooth and back', () => {
	const line = [[0, 0], [90, 90], [180, 0]].map(([x, y]) => corner({ x: x!, y: y! }));
	const round = toggleCorner(line, false, 1);
	expect(isSmooth(round[1]!)).toBe(true);
	expect(round[1]!.out.y).toBeCloseTo(0);
	expect(toggleCorner(round, false, 1)).toEqual(line);
	for (const i of [0, 2]) expect(isSmooth(toggleCorner(line, false, i)[i]!)).toBe(true);
	expect(toggleCorner([corner({ x: 5, y: 5 })], false, 0)).toHaveLength(1);
});

test('Shift keeps to steps of 45 degrees', () => {
	expect(straighten({ x: 100, y: 8 }).y).toBeCloseTo(0);
	const slanted = straighten({ x: 50, y: -60 });
	expect(slanted.x).toBeCloseTo(-slanted.y);
});

test('an automatic curve becomes a path whose points are all smooth', () => {
	const knots = [[0, 0], [80, 120], [200, 40], [230, 60]].map(([x, y]) => ({ x: x!, y: y! }));
	const open = anchorsThrough(knots, false);
	expect(open.map(isSmooth)).toEqual([false, true, true, false]);
	expect(anchorsThrough(knots, true).every(isSmooth)).toBe(true);
});
