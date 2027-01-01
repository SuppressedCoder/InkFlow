import type { InkPoint } from './stroke.ts';

/** How far ahead a line is guessed, in milliseconds: about the time until a drawn point is seen. */
const LEAD = 10;
/** How much of the line the guess looks at, in milliseconds. */
const LOOK = 12;

export interface TimedPoint {
	at: InkPoint;
	time: number;
}

/**
 * Where the pen will be by the time its line is on the screen. In a turn and while slowing down
 * it guesses less far, and at a corner not at all, so the line doesn't shoot past.
 */
export function guessAhead(recent: readonly TimedPoint[]): InkPoint | null {
	const now = recent.at(-1);
	if (!now) return null;
	const back = (from: number, by: number) => {
		let i = from;
		while (i > 0 && recent[from]!.time - recent[i]!.time < by) i--;
		return i;
	};
	const middle = back(recent.length - 1, LOOK);
	const start = back(middle, LOOK);
	const pace = (a: TimedPoint, b: TimedPoint) => {
		const time = b.time - a.time;
		return time > 0 ? { x: (b.at[0] - a.at[0]) / time, y: (b.at[1] - a.at[1]) / time } : null;
	};
	const v = pace(recent[middle]!, now);
	const before = pace(recent[start]!, recent[middle]!);
	if (!v || !before) return null;
	const [speed, earlier] = [Math.hypot(v.x, v.y), Math.hypot(before.x, before.y)];
	if (speed === 0 || earlier === 0) return null;
	const straight = Math.max(0, (v.x * before.x + v.y * before.y) / (speed * earlier));
	const lead = LEAD * straight * straight * Math.min(1, speed / earlier);
	if (lead < 1) return null;
	return [now.at[0] + v.x * lead, now.at[1] + v.y * lead, now.at[2]];
}
