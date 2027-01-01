import { expect, test } from 'vitest';
import { intersects, type Rect } from './geometry.ts';
import { paperOf } from './paper.ts';
import { findRoom } from './room.ts';

const among = (...taken: Rect[]) => (area: Rect) => {
	const ends = taken.filter((t) => intersects(t, area)).map((t) => t.y + t.h);
	return ends.length > 0 ? Math.max(...ends) : null;
};
const size = { w: 400, h: 100 };
const from = { x: 0, y: 60 };

test('on an empty page it starts right below where the search does', () => {
	expect(findRoom(from, size, 50, null, among())).toEqual({ x: 0, y: 110 });
});

test('it goes below what is there, with the room above it that was asked for', () => {
	const text = { x: 0, y: 70, w: 300, h: 200 };
	expect(findRoom(from, size, 50, null, among(text)).y).toBe(321);
	// What is beside it doesn't matter.
	expect(findRoom(from, size, 50, null, among({ ...text, x: 420 })).y).toBe(110);
});

test('a gap is used if all of it fits there', () => {
	const first = { x: 0, y: 70, w: 300, h: 100 };
	const second = { ...first, y: 345 };
	expect(findRoom(from, size, 50, null, among(first, second)).y).toBe(221);
	expect(findRoom(from, size, 50, null, among(first, { ...second, y: 340 })).y).toBe(491);
});

test('it stays on one sheet', () => {
	const paper = paperOf('letter');
	const text = { x: 0, y: 70, w: 300, h: 850 };
	const { y } = findRoom(from, size, 50, paper, among(text));
	// The second sheet starts at 1032, and its text 56 below that.
	expect(y).toBe(1088);
});
