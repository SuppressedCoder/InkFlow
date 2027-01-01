import type { Rect } from '#lib/canvas/geometry.ts';
import { closest, wordsIn } from './words.ts';

/** Words that were found on a page: a box for each part of a line, and the one to go to. */
export interface Places {
	boxes: Rect[];
	best: Rect;
}

const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, div';

/** Where the words that someone searched for are in an element, in its own pixels. */
export function findInText(host: HTMLElement, query: string): Places | null {
	// Equations are drawn from many small pieces, and the words are not in there.
	const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
		node instanceof Element && node.matches('.katex') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
	);
	const pieces: { node: Text; from: number }[] = [];
	let text = '';
	let block: Element | null = null;
	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (!(node instanceof Text)) {
			if (node.nodeName === 'BR') text += '\n';
			continue;
		}
		const around = node.parentElement!.closest(BLOCK);
		if (around !== block) text += '\n';
		block = around;
		pieces.push({ node, from: text.length });
		text += node.data;
	}
	const found = wordsIn(text, query);
	if (found.length === 0) return null;

	const outer = host.getBoundingClientRect();
	const scale = outer.width / host.offsetWidth;
	/** The place of a letter in the document. The end of a word belongs to the piece that it ends. */
	const at = (index: number, end = false): [Text, number] => {
		const { node, from } = pieces.findLast((p) => (end ? p.from < index : p.from <= index))!;
		return [node, index - from];
	};
	const places = found.map(({ from, to }) => {
		const range = document.createRange();
		range.setStart(...at(from));
		range.setEnd(...at(to, true));
		return [...range.getClientRects()]
			.filter((r) => r.width > 0)
			.map((r) => ({ x: (r.x - outer.x) / scale, y: (r.y - outer.y) / scale, w: r.width / scale, h: r.height / scale }));
	});
	const best = places[closest(found)]?.[0] ?? places.flat()[0];
	return best ? { boxes: places.flat(), best } : null;
}
