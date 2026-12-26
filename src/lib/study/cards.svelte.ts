import { call, type Card } from '#lib/ipc.ts';
import { dayEnd } from './days.ts';
import { splitCard, type CardText } from './words.ts';

/** Flashcards, and how many wait today. */
class Cards {
	due = $state(0);
	/** Counts changes, so that open lists know to read again. */
	version = $state(0);

	/** Reads everything again after something outside the UI added cards. */
	async reload(): Promise<void> {
		this.version++;
		await this.refresh();
	}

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

/** Marked words on the open page, with the text box they are in. */
export function markedText(): (CardText & { object_id: string | null }) | null {
	const selection = getSelection();
	const text = selection?.toString().trim();
	const box = selection?.anchorNode?.parentElement?.closest<HTMLElement>('[data-object]');
	if (!text || !box) return null;
	return { ...splitCard(text), object_id: box.dataset.object ?? null };
}
