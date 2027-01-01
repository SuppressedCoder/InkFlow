import { expect, test } from 'vitest';
import { fitOnSheet, GAP, keepOnPaper, LEFT, MARGIN, onPaper, paperOf, sheetsIn, startOf, TOP } from './paper.ts';

const letter = paperOf('letter')!;
const scroll = paperOf('scroll')!;
const second = TOP + letter.h + GAP;

test('anything unknown is an infinite canvas', () => {
	expect(paperOf(null)).toBeNull();
	expect(paperOf('toString')).toBeNull();
	expect(paperOf('tabloid')).toBeNull();
});

test('there is always another sheet below', () => {
	expect(sheetsIn(letter, { x: 0, y: 0, w: 900, h: 700 }).map((s) => s.n)).toEqual([0]);
	expect(sheetsIn(letter, { x: 0, y: 700, w: 900, h: 700 }).map((s) => s.n)).toEqual([0, 1]);
	expect(sheetsIn(letter, { x: 0, y: 1_000_000, w: 900, h: 700 })).not.toHaveLength(0);
});

test('a column covers the view however far down it is', () => {
	const [sheet] = sheetsIn(scroll, { x: 0, y: 50_000, w: 900, h: 700 });
	expect(sheet!.box.y).toBeLessThan(50_000);
	expect(sheet!.box.y + sheet!.box.h).toBeGreaterThan(50_700);
	expect(Number.isFinite(sheet!.box.h)).toBe(true);
});

test('the space between and beside sheets is not paper', () => {
	expect(onPaper(letter, { x: 0, y: 0 })).toBe(true);
	expect(onPaper(letter, { x: LEFT - 1, y: 0 })).toBe(false);
	expect(onPaper(letter, { x: 0, y: second - 5 })).toBe(false);
	expect(onPaper(letter, { x: 0, y: second + 5 })).toBe(true);
	expect(onPaper(scroll, { x: 0, y: 1e6 })).toBe(true);
	expect(onPaper(scroll, { x: 0, y: TOP - 1 })).toBe(false);
});

test('what does not fit on the rest of a sheet starts the next one', () => {
	expect(fitOnSheet(letter, 100, 300)).toBe(100);
	expect(fitOnSheet(letter, 900, 300)).toBe(second + MARGIN);
	// In the space between two sheets, and too tall for any sheet.
	expect(fitOnSheet(letter, second - 5, 20)).toBe(second + MARGIN);
	expect(fitOnSheet(letter, 900, 3000)).toBe(900);
	expect(fitOnSheet(scroll, 900, 300)).toBe(900);
	expect(fitOnSheet(null, 900, 300)).toBe(900);
});

test('paper stays in the middle, and pans sideways only when it is wider than the view', () => {
	const middle = LEFT + letter.w / 2;
	const small = keepOnPaper({ x: 5000, y: 300, z: 1 }, letter, null, 1280, 100);
	expect(small.x + 640).toBe(middle);
	expect(small.y).toBe(300);
	const large = keepOnPaper({ x: 100, y: -5000, z: 4 }, letter, null, 1280, 100);
	expect(large).toEqual({ x: 100, y: TOP - 25, z: 4 });
	expect(keepOnPaper({ x: 5000, y: 0, z: 4 }, letter, null, 1280, 0).x).toBe(LEFT + letter.w + 3 - 320);
});

test('work beside the paper can still be reached', () => {
	const extent = { x: 0, y: -900, w: 4000, h: 100 };
	expect(keepOnPaper({ x: 3000, y: -800, z: 1 }, letter, extent, 1280, 0)).toEqual({ x: 2732, y: -800, z: 1 });
});

test('a window over the view moves nothing, and what it covers can be moved out', () => {
	const middle = keepOnPaper({ x: 0, y: 0, z: 1 }, letter, null, 1180, 0);
	expect(keepOnPaper(middle, letter, null, 1180, 0, 400)).toEqual(middle);
	// As far as the right side of the paper, and not back past the middle.
	const moved = keepOnPaper({ x: 5000, y: 0, z: 1 }, letter, null, 1180, 0, 400);
	expect(LEFT + letter.w - moved.x).toBe(1180 - 400 - 12);
	expect(keepOnPaper({ x: -5000, y: 0, z: 1 }, letter, null, 1180, 0, 400)).toEqual(middle);
	expect(keepOnPaper(moved, letter, null, 1180, 0)).toEqual(middle);
	// With more room, the paper can stand in the middle beside the window.
	const beside = { x: startOf(letter, 1500, 1), y: 0, z: 1 };
	expect(beside.x + 750).toBe(LEFT + letter.w / 2);
	expect(keepOnPaper(beside, letter, null, 1900, 0, 400)).toEqual(beside);
});
