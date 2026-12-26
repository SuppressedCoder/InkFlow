import { expect, test } from 'vitest';
import type { Question } from '#lib/ipc.ts';
import { backToday, dayEnd, dayName, dayStart, streak } from './days.ts';
import { shuffled, splitCard, waitText } from './words.ts';

test('a study day lasts until 4 in the morning', () => {
	const late = new Date(2026, 0, 2, 2, 30);
	expect(dayName(0, late)).toBe('2026-01-01');
	expect(dayEnd(late)).toBe(new Date(2026, 0, 2, 4).getTime());
	expect(dayName(-1, late)).toBe('2025-12-31');
	expect(dayStart(0, new Date(2026, 0, 2, 4))).toBe(new Date(2026, 0, 2, 4).getTime());
});

test('a streak survives until the end of a day without studying', () => {
	expect(streak([5, 0, 1, 2, 3])).toBe(3);
	expect(streak([5, 0, 1, 2, 0])).toBe(2);
	expect(streak([0, 1, 0, 0])).toBe(0);
	expect(streak([1, 1])).toBe(2);
});

test('marked text splits into a term and its meaning', () => {
	expect(splitCard('Osmosis: water moves')).toEqual({ front: 'Osmosis', back: 'water moves' });
	expect(splitCard('ATP – energy carrier')).toEqual({ front: 'ATP', back: 'energy carrier' });
	expect(splitCard('Term\nline one\nline two')).toEqual({ front: 'Term', back: 'line one\nline two' });
	expect(splitCard('well-known at 10:30')).toEqual({ front: 'well-known at 10:30', back: '' });
});

test('waits are said the way people say them', () => {
	const minute = 60_000;
	const day = 1440 * minute;
	const said = [minute, 10 * minute, 60 * minute, day, 15 * day, 45 * day, 365 * day, 550 * day];
	expect(said.map(waitText)).toEqual([
		'1 min', '10 min', '1 hour', '1 day', '15 days', '1 month', '1 year', '1.5 years'
	]);
});

test('shuffling keeps every choice', () => {
	const question: Question = { question: 'q', choices: ['a', 'b', 'c', 'd'], answer: 'a', why: '', source: '' };
	const { choices } = shuffled(question, () => 0);
	expect(choices).not.toEqual(question.choices);
	expect(choices.toSorted()).toEqual(question.choices);
});

test('a card due in minutes comes back even when the study day ends first', () => {
	const now = new Date(2026, 0, 2, 3, 55);
	const inMinutes = (n: number) => now.getTime() + n * 60_000;
	expect(backToday(inMinutes(10), now)).toBe(true);
	expect(backToday(inMinutes(24 * 60), now)).toBe(false);
	expect(backToday(inMinutes(600), new Date(2026, 0, 2, 9))).toBe(true);
});
