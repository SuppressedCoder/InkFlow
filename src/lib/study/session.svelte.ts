import { call, type Card } from '#lib/ipc.ts';
import { cards } from './cards.svelte.ts';
import { backToday, dayEnd } from './days.ts';
import { addTime } from './time.ts';
import type { CardText } from './words.ts';

export interface Scope {
	page_id?: string;
	notebook_id?: string;
}

/** The card to ask next. Those being learned come back on time, and early when only they are left. */
export function nextOf(queue: readonly Card[], now = Date.now()): Card | null {
	const learning = queue
		.filter((c) => c.state === 1 || c.state === 3)
		.sort((a, b) => a.due - b.due);
	return (
		learning.find((c) => c.due <= now) ??
		queue.find((c) => c.state === 0 || c.state === 2) ??
		learning[0] ??
		null
	);
}

/** One sitting with the cards that are due. */
export class Session {
	private queue = $state.raw<Card[]>([]);
	/** The card on the table, or null once nothing is left. */
	card = $state.raw<Card | null>(null);
	turned = $state(false);
	/** Cards that are done for today. */
	done = $state(0);
	/** Every rating given, newest last. */
	private given = $state.raw<{ card: Card; rating: number }[]>([]);
	private shownAt = 0;
	private busy = false;

	left = $derived(this.queue.length + (this.card ? 1 : 0));
	answers = $derived(this.given.length);
	/** Share of answers that were remembered. */
	remembered = $derived(
		this.given.filter((g) => g.rating > 1).length / Math.max(1, this.given.length)
	);

	private constructor(due: Card[]) {
		this.queue = due;
		this.advance();
	}
	static async start(scope: Scope): Promise<Session> {
		return new Session(await call('card_due', { until: dayEnd(), ...scope }));
	}

	private advance(): void {
		this.show(nextOf(this.queue));
	}

	private show(card: Card | null): void {
		this.queue = this.queue.filter((c) => c.id !== card?.id);
		this.card = card;
		this.turned = false;
		this.shownAt = performance.now();
	}

	async rate(rating: number): Promise<void> {
		const { card } = this;
		if (!card || !this.turned || this.busy) return;
		this.busy = true;
		try {
			const elapsed = Math.round(performance.now() - this.shownAt);
			const after = await cards.review(card.id, rating, elapsed);
			void addTime(card.page_id, Math.min(elapsed, 60_000));
			this.given = [...this.given, { card, rating }];
			if (backToday(after.due)) this.queue = [...this.queue, after];
			else this.done++;
			this.advance();
		} finally {
			this.busy = false;
		}
	}

	get canUndo(): boolean {
		return this.given.length > 0;
	}

	async undo(): Promise<void> {
		const last = this.given.at(-1);
		if (!last || this.busy) return;
		this.busy = true;
		try {
			const back = await cards.unreview(last.card.id);
			this.given = this.given.slice(0, -1);
			const waiting = [this.card, ...this.queue].some((c) => c?.id === back.id);
			if (!waiting) this.done--;
			if (this.card) this.queue = [this.card, ...this.queue];
			this.show(back);
			this.turned = true;
		} finally {
			this.busy = false;
		}
	}

	async edit(text: CardText): Promise<void> {
		if (!this.card) return;
		await cards.edit(this.card.id, text);
		this.card = { ...this.card, ...text };
	}

	async remove(): Promise<void> {
		if (!this.card) return;
		await cards.remove(this.card.id);
		this.given = this.given.filter((g) => g.card.id !== this.card?.id);
		this.advance();
	}
}
