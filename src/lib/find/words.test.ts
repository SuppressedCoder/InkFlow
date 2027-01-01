import { expect, test } from 'vitest';
import { closest, wordsIn } from './words.ts';

const words = (text: string, query: string) => wordsIn(text, query).map(({ from, to }) => text.slice(from, to));

test('a word is found by its beginning, whatever its case and accents', () => {
	expect(words('Chlorophyll absorbs light. It can’t absorb green.', 'absorb')).toEqual(['absorbs', 'absorb']);
	expect(words('Señor Gödel met Vết in a café.', 'GODEL vet cafe senor')).toEqual(['Señor', 'Gödel', 'Vết', 'café']);
	expect(words('cafe\u0301s', 'café')).toEqual(['cafe\u0301s']);
	expect(words('Water is H2O, not h20', 'h2')).toEqual(['H2O', 'h20']);
});

test('a word in the middle of another is not meant', () => {
	expect(words('photosynthesis', 'synthesis')).toEqual([]);
	expect(words('anything', '')).toEqual([]);
	expect(words('anything', ' -- ')).toEqual([]);
});

test('the best place is where all of the words stand together', () => {
	const text = 'The cell. The wall. Light reactions happen in the thylakoid. The Calvin cycle needs no light.';
	const found = wordsIn(text, 'the calvin cycle');
	const at = found[closest(found)]!;
	expect(text.slice(at.from, at.from + 16)).toBe('The Calvin cycle');
	expect(closest(wordsIn('one two one', 'one'))).toBe(0);
	expect(closest([])).toBe(-1);
});

test('one word can stand for two that were searched for', () => {
	const found = wordsIn('carbon, then a car and a carbonate', 'car carbon');
	expect(found.map((f) => f.sought)).toEqual([[0, 1], [0], [0, 1]]);
	expect(closest(found)).toBe(0);
});
