import { call, type Card } from '#lib/ipc.ts';

const HOUR = 60 * 60 * 1000;

/** The study day ends at 4 in the morning, so a late evening still counts as today. */
export function dayEnd(now = new Date()): number {
	const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 4);
	if (end <= now) end.setDate(end.getDate() + 1);
	return end.getTime();
}

export interface CardText {
	front: string;
	back: string;
}

/** Flashcards, and how many wait today. */
class Cards {
	due = $state(0);
	/** Counts changes, so that open lists know to read again. */
	version = $state(0);

	async refresh(): Promise<void> {
		this.due = await call('card_due_count', { until: dayEnd() });
	}

	private async changed(): Promise<void> {
		this.version++;
		await this.refresh();
	}

	async add(page_id: string, cards: (CardText & { object_id: string | null })[]): Promise<void> {
		for (const { front, back, object_id } of cards) {
			const fields = { page_id, object_id, front: front.trim(), back: back.trim() };
			await call('node_create', { table: 'card', fields });
		}
		await this.changed();
	}

	async edit(id: string, { front, back }: CardText): Promise<void> {
		const fields = { front: front.trim(), back: back.trim() };
		await call('node_patch', { table: 'card', id, fields });
		await this.changed();
	}

	/** Deletes softly. Returns how to undo it. */
	async remove(id: string): Promise<() => Promise<void>> {
		const set = async (deleted_at: number | null) => {
			await call('node_patch', { table: 'card', id, fields: { deleted_at } });
			await this.changed();
		};
		await set(Date.now());
		return () => set(null);
	}

	async review(id: string, rating: number, elapsed_ms: number): Promise<Card> {
		const card = await call('card_review', { id, rating, elapsed_ms });
		await this.changed();
		return card;
	}

	async unreview(id: string): Promise<Card> {
		const card = await call('card_unreview', { id });
		await this.changed();
		return card;
	}
}

export const cards = new Cards();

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

/** Marked words on the open page, with the text box they are in. */
export function markedText(): (CardText & { object_id: string | null }) | null {
	const selection = getSelection();
	const text = selection?.toString().trim();
	const box = selection?.anchorNode?.parentElement?.closest<HTMLElement>('[data-object]');
	if (!text || !box) return null;
	return { ...splitCard(text), object_id: box.dataset.object ?? null };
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
