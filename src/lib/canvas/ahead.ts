import type { InkPoint } from './stroke.ts';

/** How far ahead a line is guessed, in milliseconds. */
const LEAD = 16;
/**
 * How much further while the pen keeps its speed and its turn, as in a long line or a big loop.
 * There the line is seen to lag the most. In small letters it would only miss by more.
 */
const STEADY = 16;
/** A pen whose speed or turn changes by more than this isn't steady. */
const SHAKE = 0.25;
/** How much of the line the guess looks at, in milliseconds. */
const LOOK = 12;
/** The guess is a curve through points this far apart, in milliseconds. */
const STEP = 4;
/** A pen that turns more than this while it is looked at, in radians, is at a corner. */
const CORNER = 1.4;
/** A pen whose turn has changed by more than this, in radians, can go anywhere. */
const CHANGE = 0.8;

export interface TimedPoint {
	at: InkPoint;
	time: number;
}

/**
 * Where the pen goes until its line is on the screen. The line goes on in the turn that it is
 * in, or a fast curve would show a straight end that bends later. While slowing down and in a
 * sharp turn it guesses less far, and at a corner not at all, so the line doesn't shoot past.
 * `far` stretches or shortens all of it.
 */
export function guessAhead(recent: readonly TimedPoint[], far = 1): InkPoint[] {
	const now = recent.at(-1);
	if (!now) return [];
	const back = (from: number, by: number) => {
		let i = from;
		while (i > 0 && recent[from]!.time - recent[i]!.time < by) i--;
		return i;
	};
	const middle = recent[back(recent.length - 1, LOOK)]!;
	const start = recent[back(recent.indexOf(middle), LOOK)]!;
	const first = recent[back(recent.indexOf(start), LOOK)]!;
	const pace = (a: TimedPoint, b: TimedPoint) => {
		const time = b.time - a.time;
		const [x, y] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
		return { time, speed: time > 0 ? Math.hypot(x, y) / time : 0, heading: Math.atan2(y, x) };
	};
	const v = pace(middle, now);
	const before = pace(start, middle);
	if (v.speed === 0 || before.speed === 0) return [];
	const turned = angle(v.heading - before.heading);
	const earlier = pace(first, start);
	const change = earlier.speed > 0 ? Math.abs(turned - angle(before.heading - earlier.heading)) : 0;
	const calm = Math.min(1, 1.5 * Math.max(0, 1 - Math.abs(turned) / CORNER)) * Math.max(0, 1 - change / CHANGE);
	const same = (a: number, b: number) => Math.max(0, 1 - Math.abs(a / b - 1) / SHAKE);
	const steady =
		earlier.speed > 0 ? Math.max(0, 1 - change / SHAKE) * same(v.speed, before.speed) * same(before.speed, earlier.speed) : 0;
	const lead = far * calm * (LEAD * Math.min(1, v.speed / before.speed) ** 2 + STEADY * steady);
	if (lead < 1) return [];
	// The headings are those in the middle of what was looked at.
	const turn = turned / ((v.time + before.time) / 2);
	const heading = v.heading + (turn * v.time) / 2;
	const count = Math.ceil(lead / STEP);
	const step = lead / count;
	const points: InkPoint[] = [];
	let [x, y] = now.at;
	for (let i = 0; i < count; i++) {
		const to = heading + turn * step * (i + 0.5);
		x += Math.cos(to) * v.speed * step;
		y += Math.sin(to) * v.speed * step;
		points.push([x, y, now.at[2]]);
	}
	return points;
}

/** The same angle, from -π to π. */
const angle = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
