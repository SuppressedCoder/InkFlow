import type { Rect } from '#lib/canvas/geometry.ts';
import type { ExamPart, ExamQuestion } from '#lib/ipc.ts';

/** A part of a free-response question with the space to answer it in. */
export interface Part extends ExamPart {
	/** How tall the answer space is. It grows as someone writes. */
	space: number;
}

/** A question laid out like an AP exam. Work goes on top of it, as on a page of a PDF. */
export interface QuestionObject extends Omit<ExamQuestion, 'parts'> {
	t: 'question';
	z: number;
	x: number;
	y: number;
	w: number;
	h: number;
	number: number;
	exam: string;
	parts: Part[];
	/** The letter that was picked, or empty. */
	picked: string;
	/** Whether the right choice is shown. */
	shown: boolean;
	/**
	 * How tall each piece of text turned out when it was laid out. It is kept so that answer
	 * spaces, and the ink on them, are in the same place on every device.
	 */
	heights: Record<string, number>;
}

/** One strip of a question, from the top down. */
export interface Block {
	/** `prompt0` and `answer0` belong to the first part, and so on. */
	key: string;
	h: number;
}

export const WIDTH = 680;
const HEAD = 44;
const FOOT = 56;
/** Room for a few lines of handwriting to begin with. */
export const FIRST_SPACE = 200;

export const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** "b(i)" is shown as "(b)(i)". */
export const showLabel = (label: string) => label.replace(/^[^(]+/, (name) => `(${name})`);

/** The strips of a question. Text that hasn't been measured yet counts as 0. */
export function blocks(q: QuestionObject): Block[] {
	const text = (key: string): Block => ({ key, h: q.heights[key] ?? 0 });
	const middle =
		q.kind === 'mcq'
			? [text('choices'), ...(q.shown ? [text('why')] : [])]
			: q.parts.flatMap((part, i) => [text(`prompt${i}`), { key: `answer${i}`, h: part.space }]);
	const foot = q.kind === 'mcq' ? [{ key: 'foot', h: FOOT }] : [{ key: 'foot', h: 20 }];
	return [{ key: 'head', h: HEAD }, text('stem'), ...middle, ...foot];
}

export const heightOf = (q: QuestionObject) => blocks(q).reduce((sum, b) => sum + b.h, 0);

function tops(q: QuestionObject): Map<string, { top: number; h: number }> {
	const found = new Map<string, { top: number; h: number }>();
	let top = 0;
	for (const { key, h } of blocks(q)) {
		found.set(key, { top, h });
		top += h;
	}
	return found;
}

/** Where the answer to a part goes on the page. */
export function answerArea(q: QuestionObject, part: number): Rect {
	const { top, h } = tops(q).get(`answer${part}`)!;
	return { x: q.x, y: q.y + top, w: q.w, h };
}

/** The part whose answer space holds a point, or -1. */
export function partAt(q: QuestionObject, x: number, y: number): number {
	if (x < q.x || x > q.x + q.w) return -1;
	return q.parts.findIndex((_, i) => {
		const area = answerArea(q, i);
		return y >= area.y && y < area.y + area.h;
	});
}

/** How far something `rel` below the top of a question moves when the question changes. */
export function shiftAt(before: QuestionObject, after: QuestionObject, rel: number): number {
	if (rel < 0) return 0;
	if (rel >= before.h) return after.h - before.h;
	const now = tops(after);
	let shift = 0;
	for (const [key, { top }] of tops(before)) {
		if (top > rel) break;
		// Something on a strip that goes away stays with the strip above it.
		const place = now.get(key);
		if (place) shift = place.top - top;
	}
	return shift;
}

/** Everything a question asks, for search and for Claude. It leaves the answers out. */
export function questionText(q: QuestionObject): string {
	const choices = q.choices.map((choice, i) => `(${LETTERS[i]}) ${choice}`);
	const parts = q.parts.map((part) => `${showLabel(part.label)} ${part.prompt}`.trim());
	return [q.stem, ...choices, ...parts].filter(Boolean).join('\n');
}
