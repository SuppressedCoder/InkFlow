import { generateKeyBetween } from 'fractional-indexing';

export type Sortable = { id: string; sort_key: string };

/** Where something lands in a list: before the item with this id, or last. */
export interface Place {
	before: string | null;
}

/** Sort keys compare by character code, exactly as SQLite compares them. */
export const byKey = (a: Sortable, b: Sortable) =>
	a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : a.id < b.id ? -1 : 1;

/** A key that places an item before `next` in an ordered list, or at the end. */
export function keyBefore(list: readonly Sortable[], next: string | null, moving?: string): string {
	const others = list.filter((item) => item.id !== moving);
	const at = next === null ? others.length : others.findIndex((item) => item.id === next);
	const index = at < 0 ? others.length : at;
	const low = others[index - 1]?.sort_key ?? null;
	let high = others[index]?.sort_key ?? null;
	// Two devices can create the same key; step past the tie rather than fail.
	for (let i = index; high !== null && low !== null && high <= low; i++) {
		high = others[i + 1]?.sort_key ?? null;
	}
	return generateKeyBetween(low, high);
}
