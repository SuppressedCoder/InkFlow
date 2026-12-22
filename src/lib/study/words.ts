import type { Question } from '#lib/ipc.ts';

const HOUR = 60 * 60 * 1000;

export interface CardText {
	front: string;
	back: string;
}

/** Splits "term: meaning", "term – meaning", or two lines into a front and a back. */
export function splitCard(text: string): CardText {
	const clean = text.trim();
	const at = /\s*\n\s*|\s+[–—-]\s+|\s*:\s+|\s+=\s+/.exec(clean);
	if (!at || at.index === 0) return { front: clean, back: '' };
	return {
		front: clean.slice(0, at.index),
		back: clean.slice(at.index + at[0].length).replace(/\s*\n\s*/g, '\n')
	};
}

/** A short wait, such as "10 min" or "3 months". */
export function waitText(ms: number): string {
	const say = (n: number, unit: string) => `${n} ${unit}${n === 1 || unit === 'min' ? '' : 's'}`;
	if (ms < HOUR) return say(Math.max(1, Math.round(ms / 60_000)), 'min');
	if (ms < 24 * HOUR) return say(Math.round(ms / HOUR), 'hour');
	const days = Math.round(ms / (24 * HOUR));
	if (days < 30) return say(days, 'day');
	if (days < 365) return say(Math.round(days / 30.4), 'month');
	return `${(days / 365).toFixed(1).replace('.0', '')} years`.replace(/^1 years$/, '1 year');
}

/** The same choices in another order, so their places can't be learned. */
export function shuffled(question: Question, random = Math.random): Question {
	const choices = [...question.choices];
	for (let i = choices.length - 1; i > 0; i--) {
		const k = Math.floor(random() * (i + 1));
		[choices[i], choices[k]] = [choices[k]!, choices[i]!];
	}
	return { ...question, choices };
}
