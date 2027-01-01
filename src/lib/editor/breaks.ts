import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { fitOnSheet, type Paper } from '#lib/canvas/paper.ts';

/** Where a text box starts on the page, and the sheets it lies on. */
export type Place = () => { y: number; paper: Paper | null };

/**
 * The room to leave above each block of text so that none lies across two sheets. The first
 * block stays where it was put.
 */
export function roomAbove(blocks: { top: number; h: number }[], y: number, paper: Paper | null): number[] {
	let moved = 0;
	return blocks.map(({ top, h }, i) => {
		if (i === 0) return 0;
		const at = y + top + moved;
		const room = Math.round(fitOnSheet(paper, at, h) - at);
		moved += room;
		return room;
	});
}

/**
 * The rows of a table that stay on one sheet, as the first and the last of each group: those that
 * one cell reaches across, and a row of headings with the one below it.
 */
export function rowGroups(rows: { reach: number; heading: boolean }[]): [number, number][] {
	const groups: [number, number][] = [];
	let end = 0;
	rows.forEach(({ reach, heading }, i) => {
		if (i >= end) groups.push([i, i]);
		groups.at(-1)![1] = i;
		end = Math.max(end, i + reach + (heading ? 1 : 0));
	});
	return groups;
}

/** What goes to another sheet as a whole. The room is left above the first part. */
interface Block<T> {
	first: T;
	last: T;
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]!) < 1.5);

/** Empty room, which between the rows of a table has to be a row itself. */
function spacer(height: number, row: boolean): HTMLElement {
	const space = document.createElement(row ? 'tr' : 'div');
	if (row) space.append(document.createElement('td'));
	space.className = 'sheet-break';
	space.style.height = `${height}px`;
	space.contentEditable = 'false';
	return space;
}

/** Measures blocks as if no room had been left between them yet. */
function measure(host: HTMLElement, blocks: Block<HTMLElement | null>[]): { top: number; h: number }[] {
	const box = host.closest<HTMLElement>('.box') ?? host;
	const outer = box.getBoundingClientRect();
	const zoom = outer.width / box.offsetWidth || 1;
	const spaces = [...host.querySelectorAll('.sheet-break')].map((s) => s.getBoundingClientRect());
	return blocks.map(({ first, last }) => {
		if (!first || !last) return { top: 0, h: 0 };
		const { top } = first.getBoundingClientRect();
		const left = spaces.reduce((sum, s) => (s.top < top - 0.01 ? sum + s.height : sum), 0);
		const h = last.getBoundingClientRect().bottom - top;
		return { top: (top - left - outer.top) / zoom, h: h / zoom };
	});
}

function blocksIn(host: HTMLElement): Block<HTMLElement>[] {
	const parts = (of: Element) =>
		([...of.children] as HTMLElement[]).filter((part) => !part.matches('.sheet-break'));
	return parts(host).flatMap((block) => {
		if (block.matches('ul, ol')) return parts(block).map((item) => ({ first: item, last: item }));
		const body = block.querySelector(':scope > table > tbody');
		if (!body) return { first: block, last: block };
		const rows = parts(body) as HTMLTableRowElement[];
		const groups = rowGroups(
			rows.map(({ cells }) => ({
				reach: Math.max(1, ...[...cells].map((c) => c.rowSpan)),
				heading: [...cells].every((c) => c.tagName === 'TH')
			}))
		);
		return groups.map(([from, to]) => ({ first: from === 0 ? block : rows[from]!, last: rows[to]! }));
	});
}

/** Moves finished text off the edges of sheets. */
export function breakStill(host: HTMLElement, place: Place): void {
	const { y, paper } = place();
	const old = [...host.querySelectorAll<HTMLElement>('.sheet-break')];
	if (!paper || paper.h === Infinity) return old.forEach((s) => s.remove());
	const blocks = blocksIn(host);
	const rooms = roomAbove(measure(host, blocks), y, paper);
	const before = blocks.map(({ first }) => {
		const space = first.previousElementSibling as HTMLElement | null;
		return space?.matches('.sheet-break') ? parseFloat(space.style.height) : 0;
	});
	if (same(rooms, before)) return;
	for (const space of old) space.remove();
	rooms.forEach((room, i) => {
		const { first } = blocks[i]!;
		if (room > 0) first.before(spacer(room, first.matches('tr')));
	});
}

interface Breaks {
	rooms: number[];
	shown: DecorationSet;
}
const key = new PluginKey<Breaks>('sheet-breaks');

/** The same blocks as places in the document. */
function blocksOf(doc: Node): Block<number>[] {
	const found: Block<number>[] = [];
	doc.forEach((node, offset) => {
		const { name } = node.type;
		const parts: { at: number; node: Node }[] = [];
		node.forEach((part, inside) => parts.push({ at: offset + 1 + inside, node: part }));
		if (name === 'bulletList' || name === 'orderedList') {
			for (const { at } of parts) found.push({ first: at, last: at });
		} else if (name === 'table') {
			const rows = parts.map(({ node: { children: cells } }) => ({
				reach: Math.max(1, ...cells.map((c) => c.attrs.rowspan as number)),
				heading: cells.every((c) => c.type.name === 'tableHeader')
			}));
			for (const [from, to] of rowGroups(rows)) {
				found.push({ first: from === 0 ? offset : parts[from]!.at, last: parts[to]!.at });
			}
		} else found.push({ first: offset, last: offset });
	});
	return found;
}

/** Does the same as `breakStill` while text is being written. */
export function breakLive(view: EditorView, place: Place): void {
	// Changing what is around the caret would end the writing of a character in parts.
	if (view.isDestroyed || view.composing) return;
	const { y, paper } = place();
	const { doc, tr } = view.state;
	const sheets = paper && paper.h !== Infinity;
	const blocks = sheets ? blocksOf(doc) : [];
	const shown = (at: number) => view.nodeDOM(at) as HTMLElement | null;
	const parts = blocks.map(({ first, last }) => ({ first: shown(first), last: shown(last) }));
	const rooms = sheets ? roomAbove(measure(view.dom, parts), y, paper) : [];
	const before = key.getState(view.state)?.rooms ?? [];
	// A change that replaces everything, as undo does, takes the room away with the blocks.
	const left = view.dom.querySelectorAll('.sheet-break').length;
	if (left === rooms.filter((r) => r > 0).length && (left === 0 || same(rooms, before))) return;
	const spaces = rooms.flatMap((room, i) => {
		if (room === 0) return [];
		const { first } = blocks[i]!;
		const row = doc.nodeAt(first)?.type.name === 'tableRow';
		return Decoration.widget(first, () => spacer(room, row), { side: -1, key: `${i}:${room}`, ignoreSelection: true });
	});
	view.dispatch(tr.setMeta(key, { rooms, shown: DecorationSet.create(doc, spaces) } satisfies Breaks));
}

export const sheetBreaks = (place: Place) =>
	Extension.create({
		name: 'sheetBreaks',
		addProseMirrorPlugins: () => [
			new Plugin<Breaks>({
				key,
				state: {
					init: () => ({ rooms: [], shown: DecorationSet.empty }),
					apply: (tr, old) =>
						tr.getMeta(key) ?? (tr.docChanged ? { ...old, shown: old.shown.map(tr.mapping, tr.doc) } : old)
				},
				props: { decorations: (state) => key.getState(state)?.shown },
				view: () => ({
					update: (view, before) => {
						if (!view.state.doc.eq(before.doc)) breakLive(view, place);
					}
				})
			})
		]
	});
