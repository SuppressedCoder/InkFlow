import { expect, test } from 'vitest';
import { GAP, MARGIN, paperOf, TOP } from '#lib/canvas/paper.ts';
import { roomAbove, rowGroups } from './breaks.ts';

const letter = paperOf('letter')!;
const blocks = (n: number) => Array.from({ length: n }, (_, i) => ({ top: i * 100, h: 100 }));

test('a block that would cross two sheets starts the second, and the rest follows', () => {
	const rooms = roomAbove(blocks(15), 0, letter);
	expect(rooms.findIndex((r) => r > 0)).toBe(9);
	expect(900 + rooms[9]!).toBe(TOP + letter.h + GAP + MARGIN);
	expect(rooms.filter((r) => r > 0)).toHaveLength(1);
});

test('the first block and an endless page stay as they are', () => {
	expect(roomAbove(blocks(1), 990, letter)).toEqual([0]);
	expect(roomAbove(blocks(15), 0, paperOf('scroll')).every((r) => r === 0)).toBe(true);
});

test('rows stay together that a cell reaches across, and headings stay with the row below', () => {
	const row = (reach = 1, heading = false) => ({ reach, heading });
	expect(rowGroups([row(), row(), row()])).toEqual([[0, 0], [1, 1], [2, 2]]);
	expect(rowGroups([row(1, true), row(), row()])).toEqual([[0, 1], [2, 2]]);
	expect(rowGroups([row(), row(3), row(), row(2), row(), row()])).toEqual([[0, 0], [1, 4], [5, 5]]);
	expect(rowGroups([])).toEqual([]);
});
