/** Letters and digits, with their accents. The search splits notes into the same words. */
const WORD = /[\p{L}\p{N}\p{M}]+/gu;

/** A word as the search compares it: without accents, and in small letters. */
const plain = (word: string): string => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface Found {
	from: number;
	to: number;
	/** Which of the words that were searched for it is, counted from 0. */
	sought: number[];
}

/** Where the words that someone searched for are in a text. The beginning of a word is enough. */
export function wordsIn(text: string, query: string): Found[] {
	const words = [...new Set(query.match(WORD)?.map(plain))].filter(Boolean);
	if (words.length === 0) return [];
	return [...text.matchAll(WORD)].flatMap((match) => {
		const word = plain(match[0]);
		const sought = words.flatMap((w, i) => (word.startsWith(w) ? [i] : []));
		return sought.length ? [{ from: match.index, to: match.index + match[0].length, sought }] : [];
	});
}

/** The first word of the place where all of them stand closest together, or -1 if there is none. */
export function closest(found: readonly Found[]): number {
	const all = new Set(found.flatMap((f) => f.sought)).size;
	const counts = new Map<number, number>();
	let [best, first, size] = [-1, 0, Infinity];
	found.forEach((last, end) => {
		for (const i of last.sought) counts.set(i, (counts.get(i) ?? 0) + 1);
		while (counts.size === all && first <= end) {
			const start = found[first]!;
			if (last.to - start.from < size) [best, size] = [first, last.to - start.from];
			for (const i of start.sought) {
				const left = counts.get(i)! - 1;
				if (left) counts.set(i, left);
				else counts.delete(i);
			}
			first++;
		}
	});
	return best;
}
