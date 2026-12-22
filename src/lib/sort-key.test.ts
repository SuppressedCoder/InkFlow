import { expect, test } from 'vitest';
import { keyBefore } from './sort-key.ts';

const list = [
	{ id: 'a', sort_key: 'a0' },
	{ id: 'b', sort_key: 'a1' },
	{ id: 'c', sort_key: 'a2' }
];

test('a key lands between its neighbors', () => {
	const key = keyBefore(list, 'b');
	expect(key > 'a0' && key < 'a1').toBe(true);
	expect(keyBefore(list, null) > 'a2').toBe(true);
	expect(keyBefore(list, 'a') < 'a0').toBe(true);
	expect(keyBefore([], null)).toBeTruthy();
});

test('moving an item ignores its old place', () => {
	const key = keyBefore(list, 'c', 'b');
	expect(key > 'a0' && key < 'a2').toBe(true);
});

test('equal keys made on two devices do not break ordering', () => {
	const tied = [
		{ id: 'a', sort_key: 'a0' },
		{ id: 'b', sort_key: 'a0' },
		{ id: 'c', sort_key: 'a1' }
	];
	const key = keyBefore(tied, 'b');
	expect(key > 'a0' && key < 'a1').toBe(true);
});
