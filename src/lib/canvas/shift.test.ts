import { expect, test } from 'vitest';
import { STILL, lineBox, shiftInk } from './shift.ts';
import { asInk, packPoints, unpackPoints, type Ink } from './stroke.ts';
import { smooth } from './curve.ts';
import { inUnit, readLength } from './units.ts';

const knots = [{ x: 100, y: 100 }, { x: 160, y: 40 }, { x: 220, y: 100 }];
const packed = packPoints(asInk(smooth(knots, false)));
const curve: Ink = {
	t: 'ink', z: 1, tool: 'pen', color: '#000000', width: 4, sim: false, clean: true, s: 1, ...packed,
	knots: knots.map((k) => [k.x - packed.x, k.y - packed.y])
};
const freehand: Ink = { ...curve, clean: undefined, knots: undefined, s: 2 };

test('a stretch gives the exact size and keeps the line as thick as it was', () => {
	for (const ink of [curve, freehand]) {
		const before = lineBox([ink])!;
		const wide = shiftInk(ink, { ...STILL, sx: 3, sy: 0.5, origin: before });
		const after = lineBox([wide])!;
		expect(after.x).toBeCloseTo(before.x, 1);
		expect(after.y).toBeCloseTo(before.y, 1);
		expect(after.w).toBeCloseTo(before.w * 3, 1);
		expect(after.h).toBeCloseTo(before.h * 0.5, 1);
		expect(wide.width * wide.s).toBe(ink.width * ink.s);
	}
});

test('a stretched curve keeps its shape as a path with handles', () => {
	const { anchors, knots: left } = shiftInk(curve, { ...STILL, sx: 3, sy: 1 });
	expect(left).toBeUndefined();
	expect(anchors).toHaveLength(3);
	const turned = shiftInk(curve, { ...STILL, turn: 1 });
	expect(turned.knots).toHaveLength(3);
	expect(turned.anchors).toBeUndefined();
});

test('a quarter turn goes clockwise, and a whole one changes nothing', () => {
	const quarter = shiftInk(freehand, { ...STILL, turn: Math.PI / 2 });
	const [x, y] = unpackPoints(freehand)[0]!;
	expect(unpackPoints(quarter)[0]![0]).toBeCloseTo(-y, 1);
	expect(unpackPoints(quarter)[0]![1]).toBeCloseTo(x, 1);
	const back = lineBox([shiftInk(curve, { ...STILL, turn: 2 * Math.PI })])!;
	expect(back.w).toBeCloseTo(lineBox([curve])!.w, 1);
});

test('dragging a corner makes the line thicker, and a typed size does not', () => {
	expect(shiftInk(curve, { ...STILL, sx: 2, sy: 2 }).s).toBe(2);
	const typed = shiftInk(curve, { ...STILL, sx: 2, sy: 2, keepLines: true });
	expect(typed.width * typed.s).toBe(4);
	expect(lineBox([typed])!.w).toBeCloseTo(240, 1);
});

test('lengths are read and written in units', () => {
	expect(readLength('5', 'px')).toBe(5);
	expect(readLength(' 2,54 CM ', 'px')).toBeCloseTo(96);
	expect(readLength('1.5"', 'cm')).toBe(144);
	expect(readLength('-3', 'in')).toBe(-288);
	for (const text of ['', 'wide', '5 km', '1 2']) expect(readLength(text, 'px')).toBeNull();
	expect(inUnit(96, 'cm')).toBe('2.54');
	expect(inUnit(48, 'in')).toBe('0.5');
	expect(inUnit(-0.01, 'px')).toBe('0');
});
