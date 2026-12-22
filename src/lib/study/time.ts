import { call } from '#lib/ipc.ts';
import { dayName } from './days.ts';

const TICK_MS = 15_000;
/** Reading without touching anything counts for this long. */
const IDLE_AFTER_MS = 2 * 60_000;

export const addTime = (page_id: string, ms: number) =>
	call('study_time', { page_id, day: dayName(), ms: Math.round(ms) }).catch(() => {
		// A few lost seconds aren't worth interrupting anyone for.
	});

/** Counts the time a page is open and in use. Returns how to stop. */
export function trackTime(page_id: string): () => void {
	let active = performance.now();
	const touch = () => (active = performance.now());
	const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
	for (const event of events) addEventListener(event, touch, { capture: true, passive: true });
	const timer = setInterval(() => {
		if (document.hasFocus() && performance.now() - active < IDLE_AFTER_MS) {
			void addTime(page_id, TICK_MS);
		}
	}, TICK_MS);
	return () => {
		clearInterval(timer);
		for (const event of events) removeEventListener(event, touch, { capture: true });
	};
}
