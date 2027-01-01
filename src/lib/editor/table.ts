import { Extension, type Editor } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import type { Node } from '@tiptap/pm/model';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import * as Y from 'yjs';

export const NEW_COLUMN = 140;
const LEAST_COLUMN = 40;
/** How close to a line between columns a press takes hold of it, in screen pixels. */
const REACH = { mouse: 5, pen: 8, touch: 12 };

/** What tables are made of. The wrapper keeps finished text and the editor laid out the same. */
export const tableNodes = [
	Table.configure({ renderWrapper: true, cellMinWidth: LEAST_COLUMN }),
	TableRow,
	TableHeader,
	TableCell
];

/** The content of a text box that holds an empty table, with columns this wide. */
export function emptyTable(rows: number, columns: number, width = NEW_COLUMN): Record<string, unknown> {
	const cell = (type: string) => ({
		type,
		attrs: { colwidth: [width] },
		content: [{ type: 'paragraph' }]
	});
	const row = (type: string) => ({
		type: 'tableRow',
		content: Array.from({ length: columns }, () => cell(type))
	});
	const rest = Array.from({ length: rows - 1 }, () => row('tableCell'));
	return { type: 'doc', content: [{ type: 'table', content: [row('tableHeader'), ...rest] }] };
}

export const hasTable = (body: Y.XmlFragment) =>
	body.toArray().some((block) => block instanceof Y.XmlElement && block.nodeName === 'table');

/** Makes every column with a width of its own wider or narrower. */
export function scaleTables(node: Y.XmlFragment | Y.XmlElement, scale: number): void {
	for (const child of node.toArray()) {
		if (!(child instanceof Y.XmlElement)) continue;
		// Attributes are typed as text, but a column width is stored as a list of numbers.
		const cell = child as Y.XmlElement<{ colwidth: number[] | null }>;
		const widths = cell.getAttribute('colwidth');
		if (Array.isArray(widths)) {
			cell.setAttribute('colwidth', widths.map((w) => w && Math.max(LEAST_COLUMN, Math.round(w * scale))));
		}
		scaleTables(child, scale);
	}
}

/** The width of each column, or 0 for one that fits its content. */
function columnWidths(table: Node): number[] {
	const map = TableMap.get(table);
	const widths = new Array<number>(map.width).fill(0);
	map.map.forEach((pos, i) => {
		const column = i % map.width;
		const own = table.nodeAt(pos)?.attrs.colwidth as number[] | null;
		widths[column] ||= own?.[column - map.colCount(pos)] ?? 0;
	});
	return widths;
}

/** Makes columns narrower that are wider than `room` together. */
export function fitColumns(widths: number[], room: number): number[] {
	const total = widths.reduce((sum, w) => sum + w, 0);
	return total <= room ? widths : widths.map((w) => Math.max(LEAST_COLUMN, Math.floor((w * room) / total)));
}

function setColumnWidths(tr: Transaction, tablePos: number, widths: number[]): void {
	const table = tr.doc.nodeAt(tablePos)!;
	const map = TableMap.get(table);
	for (const pos of new Set(map.map)) {
		const cell = table.nodeAt(pos)!;
		const first = map.colCount(pos);
		const colwidth = widths.slice(first, first + (cell.attrs.colspan as number));
		tr.setNodeMarkup(tablePos + 1 + pos, null, { ...cell.attrs, colwidth });
	}
}

/** What the buttons beside a table do. Taking away the only row or column takes the table. */
export const tableActions = {
	addRow: (editor: Editor) => editor.chain().focus().addRowAfter().run(),
	/** On paper, which leaves `room` for the table, the other columns make place for the new one. */
	addColumn: (editor: Editor, room: number) =>
		editor
			.chain()
			.focus()
			.addColumnAfter()
			.command(({ tr }) => {
				const { $from } = tr.selection;
				for (let depth = $from.depth; depth > 0; depth--) {
					if ($from.node(depth).type.name !== 'table') continue;
					const widths = columnWidths($from.node(depth));
					const set = widths.filter((w) => w > 0);
					// Where columns have set widths, a new one has too. Elsewhere all fit their content.
					if (set.length > 0) {
						const usual = Math.min(NEW_COLUMN, Math.round(set.reduce((a, b) => a + b) / set.length));
						setColumnWidths(tr, $from.before(depth), fitColumns(widths.map((w) => w || usual), room));
					}
					break;
				}
				return true;
			})
			.run(),
	deleteRow: (editor: Editor) =>
		editor.chain().focus().deleteRow().run() || editor.chain().focus().deleteTable().run(),
	deleteColumn: (editor: Editor) =>
		editor.chain().focus().deleteColumn().run() || editor.chain().focus().deleteTable().run(),
	toggleHeader: (editor: Editor) => editor.chain().focus().toggleHeaderRow().run(),
	deleteTable: (editor: Editor) => editor.chain().focus().deleteTable().run()
};

/**
 * Lets a mouse, pen, or finger drag the line after a column, at any zoom. `step` runs a change
 * as one step for undo.
 */
export const columnDragging = (zoom: () => number, step: (change: () => void) => void) =>
	Extension.create({
		name: 'columnDragging',
		addProseMirrorPlugins: () => [
			new Plugin({
				props: {
					handleDOMEvents: {
						pointermove(view, e) {
							view.dom.classList.toggle('on-line', !!lineAt(e, zoom()));
							return false;
						},
						pointerdown(view, e) {
							const line = e.button === 0 && lineAt(e, zoom());
							if (!line) return false;
							// Without this the press would also start marking cells.
							e.preventDefault();
							dragLine(view, e, line, zoom(), step);
							return true;
						}
					}
				}
			})
		]
	});

interface Line {
	table: HTMLTableElement;
	column: number;
}

/** The line between columns under the pointer. */
function lineAt(e: PointerEvent, zoom: number): Line | null {
	const cell = (e.target as Element).closest<HTMLTableCellElement>('td, th');
	const table = cell?.closest('table');
	if (!cell || !table) return null;
	const reach = REACH[e.pointerType as keyof typeof REACH] ?? REACH.mouse;
	const { left, right } = cell.getBoundingClientRect();
	const lefts = measure(table);
	const at = (x: number) => {
		const from = table.getBoundingClientRect().left;
		// The line nearest to this side of the cell, whatever cells above it are merged.
		let best = 0;
		lefts.forEach((l, i) => {
			if (Math.abs(from + l * zoom - x) < Math.abs(from + lefts[best]! * zoom - x)) best = i;
		});
		return best;
	};
	const column = right - e.clientX <= reach ? at(right) - 1 : e.clientX - left <= reach ? at(left) - 1 : -1;
	return column >= 0 ? { table, column } : null;
}

/** Where each column starts and the last one ends, in the table's own pixels. */
function measure(table: HTMLTableElement): number[] {
	const edges = new Set<number>([0]);
	for (const row of table.rows) for (const cell of row.cells) edges.add(cell.offsetLeft + cell.offsetWidth);
	// Lines of neighboring rows can be a pixel apart where borders meet.
	const sorted = [...edges].sort((a, b) => a - b);
	return sorted.filter((edge, i) => i === 0 || edge - sorted[i - 1]! > 2);
}

function dragLine(
	view: EditorView, start: PointerEvent, { table, column }: Line, zoom: number, step: (change: () => void) => void
): void {
	const edges = measure(table);
	const cols = [...table.querySelectorAll('col')];
	// Columns that fit their content take the width they have now.
	const widths = cols.map((col, i) => Math.round(parseFloat(col.style.width) || edges[i + 1]! - edges[i]!));
	const before = widths[column]!;
	const stop = new AbortController();
	view.dom.setPointerCapture(start.pointerId);
	const on = (type: 'pointermove' | 'pointerup' | 'pointercancel', run: (e: PointerEvent) => void) =>
		view.dom.addEventListener(type, run, { signal: stop.signal });
	on('pointermove', (e) => {
		widths[column] = Math.max(LEAST_COLUMN, Math.round(before + (e.clientX - start.clientX) / zoom));
		cols.forEach((col, i) => (col.style.width = `${widths[i]}px`));
		table.style.width = `${widths.reduce((a, b) => a + b, 0)}px`;
	});
	on('pointercancel', () => stop.abort());
	on('pointerup', () => {
		stop.abort();
		if (widths[column] === before || !table.isConnected) return;
		// Inside the table's first row, whose parent is the table.
		const $at = view.state.doc.resolve(view.posAtDOM(table.rows[0]!, 0));
		const tr = view.state.tr;
		setColumnWidths(tr, $at.before($at.depth - 1), widths);
		step(() => view.dispatch(tr));
	});
}
