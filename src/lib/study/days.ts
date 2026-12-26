/** The study day ends at 4 in the morning, so a late evening still counts as today. */
const DAY_STARTS_AT = 4;

/** When the study day that is `offset` days from today begins. */
export function dayStart(offset = 0, now = new Date()): number {
	const today = new Date(now.getTime() - DAY_STARTS_AT * 60 * 60 * 1000);
	return new Date(
		today.getFullYear(),
		today.getMonth(),
		today.getDate() + offset,
		DAY_STARTS_AT
	).getTime();
}

export const dayEnd = (now?: Date) => dayStart(1, now);

const SOON_MS = 60 * 60 * 1000;

/** Whether a card that was just answered comes back in the same sitting, even when the day ends in between. */
export const backToday = (due: number, now = new Date()) =>
	due < Math.max(dayEnd(now), now.getTime() + SOON_MS);

/** A study day by name, such as "2026-01-31". */
export function dayName(offset = 0, now?: Date): string {
	const day = new Date(dayStart(offset, now));
	const two = (n: number) => String(n).padStart(2, '0');
	return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** Days in a row with an answer. Today only counts once something was answered. */
export function streak(answers: number[]): number {
	const upToToday = answers.at(-1) ? answers : answers.slice(0, -1);
	const gap = upToToday.findLastIndex((n) => n === 0);
	return upToToday.length - 1 - gap;
}
