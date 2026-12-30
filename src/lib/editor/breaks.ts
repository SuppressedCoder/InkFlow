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

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]!) < 1.5);

function spacer(height: number): HTMLElement {
	const space = document.createElement('div');
	space.className = 'sheet-break';
	space.style.height = `${height}px`;
	space.contentEditable = 'false';
	return space;
}

/** Measures blocks as if no room had been left between them yet. */
function measure(host: HTMLElement, blocks: (HTMLElement | null)[]): { top: number; h: number }[] {
	const box = host.closest<HTMLElement>('.box') ?? host;
	const outer = box.getBoundingClientRect();
	const zoom = outer.width / box.offsetWidth || 1;
	const spaces = [...host.querySelectorAll('.sheet-break')].map((s) => s.getBoundingClientRect());
	return blocks.map((block) => {
		if (!block) return { top: 0, h: 0 };
		const { top, height } = block.getBoundingClientRect();
		const left = spaces.reduce((sum, s) => (s.top < top - 0.01 ? sum + s.height : sum), 0);
		return { top: (top - left - outer.top) / zoom, h: height / zoom };
	});
}

/** Moves finished text off the edges of sheets. */
export function breakStill(host: HTMLElement, place: Place): void {
	const { y, paper } = place();
	const old = [...host.querySelectorAll<HTMLElement>('.sheet-break')];
	if (!paper || paper.h === Infinity) return old.forEach((s) => s.remove());
	const blocks = [...host.children]
		.flatMap((child) => (child.matches('ul, ol') ? [...child.children] : [child]))
		.filter((child) => !child.matches('.sheet-break')) as HTMLElement[];
	const rooms = roomAbove(measure(host, blocks), y, paper);
	const before = blocks.map((b) => {
		const space = b.previousElementSibling as HTMLElement | null;
		return space?.matches('.sheet-break') ? parseFloat(space.style.height) : 0;
	});
	if (same(rooms, before)) return;
	for (const space of old) space.remove();
	rooms.forEach((room, i) => room > 0 && blocks[i]!.before(spacer(room)));
}

interface Breaks {
	rooms: number[];
	shown: DecorationSet;
}
const key = new PluginKey<Breaks>('sheet-breaks');

/** Where blocks start in the document. An item of a list is a block of its own. */
function starts(doc: Node): number[] {
	const found: number[] = [];
	doc.forEach((node, offset) => {
		if (node.type.name !== 'bulletList' && node.type.name !== 'orderedList') found.push(offset);
		else node.forEach((_, inside) => found.push(offset + 1 + inside));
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
	const at = sheets ? starts(doc) : [];
	const rooms = sheets
		? roomAbove(measure(view.dom, at.map((pos) => view.nodeDOM(pos) as HTMLElement | null)), y, paper)
		: [];
	const before = key.getState(view.state)?.rooms ?? [];
	if (same(rooms, before) || (before.length === 0 && rooms.every((r) => r === 0))) return;
	const spaces = rooms.flatMap((room, i) =>
		room > 0 ? [Decoration.widget(at[i]!, () => spacer(room), { side: -1, key: `${i}:${room}`, ignoreSelection: true })] : []
	);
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
