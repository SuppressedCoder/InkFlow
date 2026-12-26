import { expect, test } from 'vitest';
import { answerArea, heightOf, partAt, shiftAt, showLabel, type QuestionObject } from './question.ts';

function question(change: Partial<QuestionObject> = {}): QuestionObject {
	const part = (label: string) => ({ label, prompt: 'Find it.', rubric: ['Right'], solution: '', space: 200 });
	const q: QuestionObject = {
		t: 'question', z: 1, x: 10, y: 100, w: 680, h: 0, number: 1, exam: '', kind: 'frq',
		stem: 'S', figure: '', missing: '', calculator: '', choices: [], answer: '', why: '',
		sourced: false, picked: '', shown: false, parts: [part('a'), part('b')],
		heights: { stem: 60, prompt0: 30, prompt1: 30, choices: 120, why: 80 },
		...change
	};
	return { ...q, h: heightOf(q) };
}

test('answer spaces follow the text above them', () => {
	const q = question();
	const [a, b] = [answerArea(q, 0), answerArea(q, 1)];
	expect(b.y - (a.y + a.h)).toBe(30);
	expect(partAt(q, 50, a.y + 5)).toBe(0);
	expect(partAt(q, 50, b.y + 5)).toBe(1);
	expect(partAt(q, 50, b.y - 5)).toBe(-1);
	expect(partAt(q, 700, b.y + 5)).toBe(-1);
});

test('only what is below a taller space moves', () => {
	const before = question();
	const after = question({ parts: before.parts.map((p, i) => (i === 0 ? { ...p, space: 300 } : p)) });
	const at = (y: number) => shiftAt(before, after, y - before.y);
	expect(at(before.y - 5)).toBe(0);
	expect(at(answerArea(before, 0).y + 190)).toBe(0);
	expect(at(answerArea(before, 1).y + 5)).toBe(100);
	expect(at(before.y + before.h + 40)).toBe(100);
});

test('things below a multiple-choice question make way for its answer and come back', () => {
	const open = question({ kind: 'mcq', parts: [] });
	const shown = question({ kind: 'mcq', parts: [], shown: true });
	expect(shiftAt(open, shown, open.h + 1)).toBe(80);
	expect(shiftAt(shown, open, shown.h + 1)).toBe(-80);
});

test('labels are shown like on the exam', () => {
	expect([showLabel('a'), showLabel('b(ii)'), showLabel('')]).toEqual(['(a)', '(b)(ii)', '']);
});
