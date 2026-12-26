import { call, type Card } from '#lib/ipc.ts';
import { cards } from './cards.svelte.ts';
import { dayEnd } from './days.ts';
import { addTime } from './time.ts';
import type { CardText } from './words.ts';

export interface Scope {
	page_id?: string;
	notebook_id?: string;
}

/** Whether a card is new or forgotten and comes back within minutes. */
const learning = (card: Card) => card.state === 1 || card.state === 3;

/** One sitting with the cards that are due. */
export class Session {
	private queue = $state.raw<Card[]>([]);
	/** The card on the table, or null once nothing is left. */
	card = $state.raw<Card | null>(null);
	turned = $state(false);
	loaded = $state(false);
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

	async start(scope: Scope): Promise<void> {
		this.queue = await call('card_due', { until: dayEnd(), ...scope });
		this.loaded = true;
		this.advance();
	}

	/** Cards being learned come back on time. When only they are left, they come early. */
	private advance(): void {
		const now = Date.now();
		const soon = this.queue.filter(learning).sort((a, b) => a.due - b.due);
		const next =
			soon.find((c) => c.due <= now) ??
			this.queue.find((c) => c.state === 0 || c.state === 2) ??
			soon[0] ??
			null;
		this.show(next);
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
			// A card being learned stays in this sitting, even when the day ends before it is due.
			if (learning(after) || after.due < dayEnd()) this.queue = [...this.queue, after];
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
