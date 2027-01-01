import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import { findEquations } from '#lib/math/equations.ts';
import { keepMath } from '#lib/math/pasted.ts';
import { isLatex, mathElement } from '#lib/math/render.ts';
import { findTypedMath, isFinished, toLatex } from '#lib/math/typed.ts';
import { settings } from '#lib/settings.svelte.ts';

/** Stands in for code and line breaks, which are never part of an equation. */
const GAP = '\uFFFC';

/** The text of a block, with one character for each position in it. */
function textOf(block: Node): string {
	let text = '';
	block.forEach((child) => {
		const words = child.isText && !child.marks.some((m) => m.type.name === 'code' || m.type.name === 'link');
		text += words ? child.text! : GAP.repeat(child.nodeSize);
	});
	return text;
}

const holdsMath = (block: Node) => block.isTextblock && !block.type.spec.code;

/** Equations show typeset, and turn back into LaTeX while the cursor is in them. */
function decorate({ doc, selection }: EditorState): DecorationSet {
	const decorations: Decoration[] = [];
	doc.descendants((block, pos) => {
		if (!holdsMath(block)) return;
		for (const { from, to, tex, display } of findEquations(textOf(block))) {
			const [start, end] = [pos + 1 + from, pos + 1 + to];
			const open = selection.from <= end && selection.to >= start;
			decorations.push(
				Decoration.inline(start, end, { class: open ? 'tex open' : 'tex', spellcheck: 'false' }),
				Decoration.widget(open ? end : start, (view, at) => widget(view, at, tex, display, open), {
					side: open ? 1 : -1,
					key: `${open}${display}${tex}`,
					ignoreSelection: true
				})
			);
		}
		return false;
	});
	return DecorationSet.create(doc, decorations);
}

function widget(
	view: EditorView,
	at: () => number | undefined,
	tex: string,
	display: boolean,
	open: boolean
): HTMLElement {
	const math = mathElement(tex, display);
	if (open) {
		const holder = document.createElement('span');
		holder.className = 'tex-preview';
		holder.append(math);
		return holder;
	}
	math.addEventListener('mousedown', (e) => {
		const start = at();
		if (start === undefined) return;
		e.preventDefault();
		// Just before the closing dollar sign, where typing goes on.
		const end = start + (display ? 2 : 1) + tex.length;
		view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(end), -1)));
		view.focus();
	});
	return math;
}

/** Math that someone turned back into plain text with undo. It is not converted again. */
const refused = new Set<string>();

interface Typing {
	/** Starts of the blocks that were typed in since the editor opened. */
	blocks: number[];
	/** Goes up with everything typed. */
	count: number;
}
const typingKey = new PluginKey<Typing>('typedMath');

/** Turns math in the typed blocks into LaTeX. Without `all`, only what is finished. */
function convert(view: EditorView, all: boolean): void {
	if (view.isDestroyed || view.composing || !settings.get('text.math')) return;
	const { state } = view;
	const { tr, selection } = state;
	for (const pos of new Set(typingKey.getState(state)!.blocks)) {
		const block = pos <= state.doc.content.size ? state.doc.nodeAt(pos) : null;
		if (!block || !holdsMath(block)) continue;
		const text = textOf(block);
		const caret = selection.from - pos - 1;
		const here = !all && caret >= 0 && caret <= text.length;
		for (const math of findTypedMath(text)) {
			if (here && caret >= math.from && !isFinished(text, math, caret)) continue;
			if (refused.has(text.slice(math.from, math.to)) || !isLatex(math.tex)) continue;
			const [from, to] = [math.from, math.to].map((at) => tr.mapping.map(pos + 1 + at)) as [number, number];
			tr.insertText(`$${math.tex}$`, from, to);
		}
	}
	if (!tr.docChanged) return;
	// A step of its own, so that one undo brings back what was typed.
	const history = yUndoPluginKey.getState(state)?.undoManager;
	history?.stopCapturing();
	view.dispatch(tr);
	history?.stopCapturing();
}

/** Converts what is left when the editor closes. */
export const finishEquations = (view: EditorView) => convert(view, true);

const typedMath = () =>
	new Plugin<Typing>({
		key: typingKey,
		state: {
			init: () => ({ blocks: [], count: 0 }),
			apply(tr, typing, _, state) {
				if (!tr.docChanged) return typing;
				const blocks = typing.blocks.map((pos) => tr.mapping.map(pos));
				if (tr.getMeta(ySyncPluginKey)) {
					const { $from } = state.selection;
					if (holdsMath($from.parent)) {
						const text = textOf($from.parent);
						for (const { from, to } of findTypedMath(text)) refused.add(text.slice(from, to));
					}
					return { blocks, count: typing.count };
				}
				const { $from } = state.selection;
				if ($from.depth > 0) blocks.push($from.before());
				return { blocks: [...new Set(blocks)], count: typing.count + 1 };
			}
		},
		view: () => ({
			update(view, before) {
				if (typingKey.getState(view.state)!.count === typingKey.getState(before)?.count) return;
				// After this update, so that sync has stored what was typed first.
				queueMicrotask(() => convert(view, false));
			}
		})
	});

const typesetMath = () => {
	let last: { state: EditorState; set: DecorationSet } | null = null;
	return new Plugin({
		props: {
			transformPastedHTML: keepMath,
			decorations(state) {
				if (!last || !last.state.doc.eq(state.doc) || !last.state.selection.eq(state.selection)) {
					last = { state, set: decorate(state) };
				}
				return last.set;
			}
		}
	});
};

export const Equations = Extension.create({
	name: 'equations',
	addProseMirrorPlugins: () => [typesetMath(), typedMath()],
	addKeyboardShortcuts() {
		return {
			/** The key for an equation in Word and OneNote. */
			'Alt-=': ({ editor }) => {
				const { from, to, $from, $to } = editor.state.selection;
				if (!holdsMath($from.parent) || !$from.sameParent($to)) return false;
				const marked = editor.state.doc.textBetween(from, to).trim();
				const tex = marked && toLatex(marked);
				return editor.commands.command(({ tr }) => {
					tr.insertText(`$${tex}$`, from, to);
					tr.setSelection(TextSelection.create(tr.doc, from + 1 + tex.length));
					return true;
				});
			}
		};
	}
});

/** Replaces the LaTeX in finished text with typeset equations. */
export function typesetBlocks(host: HTMLElement): void {
	for (const block of host.querySelectorAll('p, h1, h2, h3, h4, h5, h6')) {
		const pieces: { node: Text; at: number }[] = [];
		let text = '';
		const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (node instanceof Text) {
				if (node.parentElement!.closest('code, a')) text += GAP;
				else {
					pieces.push({ node, at: text.length });
					text += node.data;
				}
			} else if (node.nodeName === 'BR') text += GAP;
		}
		if (!/[$\\]/.test(text)) continue;
		const place = (at: number, last: boolean) => {
			const piece = pieces.findLast((p) => (last ? p.at < at : p.at <= at))!;
			return [piece.node, at - piece.at] as const;
		};
		// From the end, so that earlier places stay right.
		for (const { from, to, tex, display } of findEquations(text).reverse()) {
			const range = document.createRange();
			range.setStart(...place(from, false));
			range.setEnd(...place(to, true));
			range.deleteContents();
			range.insertNode(mathElement(tex, display));
		}
	}
}
