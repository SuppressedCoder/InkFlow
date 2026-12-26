import type { Notebook, Page, Section, SectionGroup, TableName } from '#lib/ipc.ts';

/** One line of the rail. The tree is shown as a flat list so that dragging is simple. */
export type Row =
	| { table: 'notebook'; id: string; depth: number; item: Notebook }
	| { table: 'section_group'; id: string; depth: number; item: SectionGroup }
	| { table: 'section'; id: string; depth: number; item: Section }
	| { table: 'page'; id: string; depth: number; item: Page };

/** The parts of the library that the rail reads. */
export interface Tree {
	notebooks: readonly Notebook[];
	groupsOf(notebook: string): SectionGroup[];
	sectionsIn(notebook: string, group: string | null): Section[];
	pagesOf(section: string): { page: Page; depth: number }[];
}

export function buildRows(tree: Tree, openSection: string | null, folded: ReadonlySet<string>): Row[] {
	const rows: Row[] = [];
	const addSection = (item: Section, depth: number) => {
		rows.push({ table: 'section', id: item.id, depth, item });
		if (item.id !== openSection) return;
		for (const { page, depth: inner } of tree.pagesOf(item.id)) {
			rows.push({ table: 'page', id: page.id, depth: inner, item: page });
		}
	};
	for (const notebook of tree.notebooks) {
		rows.push({ table: 'notebook', id: notebook.id, depth: 0, item: notebook });
		if (folded.has(notebook.id)) continue;
		for (const section of tree.sectionsIn(notebook.id, null)) addSection(section, 0);
		for (const group of tree.groupsOf(notebook.id)) {
			rows.push({ table: 'section_group', id: group.id, depth: 0, item: group });
			if (folded.has(group.id)) continue;
			for (const section of tree.sectionsIn(notebook.id, group.id)) addSection(section, 1);
		}
	}
	return rows;
}

export type Edge = 'before' | 'after' | 'inside';
export interface Drop {
	row: Row;
	edge: Edge;
}

/** Whether `row` is the dragged item or something inside it. */
function within(rows: readonly Row[], dragged: Row, row: Row): boolean {
	if (row.id === dragged.id) return true;
	if (dragged.table !== 'page' || row.table !== 'page') return false;
	const parents = new Map(
		rows.flatMap((r) => (r.table === 'page' ? [[r.id, r.item.parent_page_id] as const] : []))
	);
	for (let id = parents.get(row.id); id; id = parents.get(id)) if (id === dragged.id) return true;
	return false;
}

/**
 * Where an item would land if released over `row`. `fraction` is how far down the row the
 * pointer is, from 0 to 1, and `indent` whether it has been pulled to the right.
 */
export function dropOn(
	rows: readonly Row[],
	dragged: Row,
	row: Row,
	fraction: number,
	indent: boolean
): Drop | null {
	if (within(rows, dragged, row)) return null;
	const half: Edge = fraction < 0.5 ? 'before' : 'after';
	switch (dragged.table) {
		case 'page':
			if (row.table === 'section') return { row, edge: 'inside' };
			if (row.table !== 'page') return null;
			return { row, edge: half === 'after' && indent ? 'inside' : half };
		case 'section':
			if (row.table === 'section') return { row, edge: half };
			return row.table === 'page' ? null : { row, edge: 'inside' };
		case 'section_group':
			if (row.table === 'section_group') return { row, edge: half };
			return row.table === 'notebook' ? { row, edge: 'inside' } : null;
		case 'notebook':
			return row.table === 'notebook' ? { row, edge: half } : null;
	}
}

/** The id that a new sibling should go before, given the ordered siblings. */
export function nextAfter(siblings: readonly { id: string }[], id: string): string | null {
	return siblings[siblings.findIndex((s) => s.id === id) + 1]?.id ?? null;
}

export type Selected = { table: TableName; id: string };
