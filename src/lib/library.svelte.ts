import { generateKeyBetween } from 'fractional-indexing';
import {
	call,
	type Notebook,
	type Page,
	type RowOf,
	type Section,
	type SectionGroup,
	type TableName
} from './ipc.ts';
import { settings, type Template } from './settings.svelte.ts';

type Sortable = { id: string; sort_key: string };

/** Sort keys compare by character code, exactly as SQLite compares them. */
const byKey = (a: Sortable, b: Sortable) =>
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

/** The tree of notebooks, sections, and pages, held in memory and saved on every change. */
class Library {
	private rows = $state<{ [K in TableName]: RowOf[K][] }>({
		notebook: [],
		section_group: [],
		section: [],
		page: []
	});
	pageId = $state<string | null>(null);
	/** The section shown in the rail, which can be empty of pages. */
	sectionId = $state<string | null>(null);
	loaded = $state(false);

	notebooks = $derived(this.rows.notebook.toSorted(byKey));
	private sectionById = $derived(new Map(this.rows.section.map((s) => [s.id, s])));
	private notebookById = $derived(new Map(this.rows.notebook.map((n) => [n.id, n])));
	private pageById = $derived(new Map(this.rows.page.map((p) => [p.id, p])));

	page = $derived(this.pageId ? (this.pageById.get(this.pageId) ?? null) : null);
	section = $derived(this.sectionId ? (this.sectionById.get(this.sectionId) ?? null) : null);
	notebook = $derived(this.section ? (this.notebookById.get(this.section.notebook_id) ?? null) : null);

	async load(): Promise<void> {
		const tree = await call('tree_load', {});
		this.rows = tree;
		if (tree.notebook.length === 0) await this.createStarter();
		this.loaded = true;
		const last = settings.get('page.last');
		const start = (last && this.reachable(last)) || this.firstPage();
		if (start) this.open(start);
		else this.sectionId = this.notebooks.flatMap((n) => this.sectionsOf(n.id))[0]?.id ?? null;
	}

	/** Reads the tree again after something outside the UI changed it. */
	async reload(): Promise<void> {
		this.rows = await call('tree_load', {});
	}

	private async createStarter(): Promise<void> {
		const notebook = await this.addNotebook('My notebook', 'blue');
		const section = await this.addSection(notebook.id, null, 'Notes');
		await this.addPage(section.id);
	}

	private firstPage(): string | undefined {
		for (const n of this.notebooks) {
			for (const s of this.sectionsOf(n.id)) {
				const page = this.pagesOf(s.id)[0];
				if (page) return page.page.id;
			}
		}
		return undefined;
	}

	/** The id, if the page and everything it sits in still exist. */
	private reachable(id: string): string | undefined {
		const section = this.sectionById.get(this.pageById.get(id)?.section_id ?? '');
		return section && this.notebookById.has(section.notebook_id) ? id : undefined;
	}

	open(id: string): void {
		const page = this.pageById.get(id);
		if (!page) return;
		this.pageId = id;
		this.sectionId = page.section_id;
		settings.set('page.last', id);
	}

	showSection(id: string): void {
		this.sectionId = id;
		const first = this.pagesOf(id)[0];
		if (first) this.open(first.page.id);
		else this.pageId = null;
	}

	getPage(id: string): Page | undefined {
		return this.reachable(id) ? this.pageById.get(id) : undefined;
	}

	getSection(id: string): Section | undefined {
		return this.sectionById.get(id);
	}

	getNotebook(id: string): Notebook | undefined {
		return this.notebookById.get(id);
	}

	/** Every page that can be opened. */
	get allPages(): Page[] {
		return this.rows.page.filter((p) => this.reachable(p.id));
	}

	groupsOf(notebook: string, parent: string | null = null): SectionGroup[] {
		return this.rows.section_group
			.filter((g) => g.notebook_id === notebook && g.parent_group_id === parent)
			.sort(byKey);
	}

	/** Sections directly in a notebook, or in one of its groups. */
	sectionsIn(notebook: string, group: string | null): Section[] {
		return this.rows.section
			.filter((s) => s.notebook_id === notebook && s.group_id === group)
			.sort(byKey);
	}

	/** Every section of a notebook, whichever group it is in. */
	sectionsOf(notebook: string): Section[] {
		return this.rows.section.filter((s) => s.notebook_id === notebook).sort(byKey);
	}

	/** Pages of a section as an indented list, each page followed by its subpages. */
	pagesOf(section: string): { page: Page; depth: number }[] {
		const pages = this.rows.page.filter((p) => p.section_id === section).sort(byKey);
		const ids = new Set(pages.map((p) => p.id));
		const children = Map.groupBy(pages, (p) =>
			// A subpage whose parent was deleted or moved away shows at the top level.
			p.parent_page_id && ids.has(p.parent_page_id) ? p.parent_page_id : null
		);
		const out: { page: Page; depth: number }[] = [];
		const visit = (parent: string | null, depth: number) => {
			for (const page of children.get(parent) ?? []) {
				out.push({ page, depth });
				visit(page.id, depth + 1);
			}
		};
		visit(null, 0);
		return out;
	}

	siblings(page: Page): Page[] {
		return this.rows.page
			.filter((p) => p.section_id === page.section_id && p.parent_page_id === page.parent_page_id)
			.sort(byKey);
	}

	private async create<K extends TableName>(
		table: K,
		fields: Record<string, string | number | null>
	): Promise<RowOf[K]> {
		const row = (await call('node_create', { table, fields })) as RowOf[K];
		(this.rows[table] as RowOf[K][]).push(row);
		return row;
	}

	/** Shows a change at once and takes it back if it can't be saved. */
	async patch<K extends TableName>(
		table: K,
		id: string,
		fields: Partial<Omit<RowOf[K], 'id' | 'created_at' | 'updated_at'>>
	): Promise<void> {
		const row = (this.rows[table] as RowOf[K][]).find((r) => r.id === id);
		if (!row) return;
		const before = Object.fromEntries(
			Object.keys(fields).map((k) => [k, row[k as keyof RowOf[K]]])
		);
		Object.assign(row, fields);
		try {
			await call('node_patch', { table, id, fields: fields as Record<string, string | null> });
		} catch (e) {
			Object.assign(row, before);
			throw e;
		}
	}

	addNotebook(name: string, color: string): Promise<Notebook> {
		return this.create('notebook', { name, color, sort_key: keyBefore(this.notebooks, null) });
	}

	addGroup(notebook_id: string, name: string): Promise<SectionGroup> {
		const sort_key = keyBefore(this.groupsOf(notebook_id), null);
		return this.create('section_group', { notebook_id, name, sort_key });
	}

	addSection(notebook_id: string, group_id: string | null, name: string): Promise<Section> {
		const list = this.sectionsIn(notebook_id, group_id);
		const used = this.sectionsOf(notebook_id).length;
		const color = SECTION_COLORS[used % SECTION_COLORS.length]!;
		const sort_key = keyBefore(list, null);
		return this.create('section', { notebook_id, group_id, name, color, sort_key });
	}

	async addPage(section_id: string, parent_page_id: string | null = null): Promise<Page> {
		const list = this.rows.page
			.filter((p) => p.section_id === section_id && p.parent_page_id === parent_page_id)
			.sort(byKey);
		const template: Template = settings.get('page.template');
		const sort_key = keyBefore(list, null);
		return this.create('page', { section_id, parent_page_id, template, sort_key });
	}

	/** Deletes softly, so it can be brought back. Returns how to undo it. */
	async remove(table: TableName, id: string): Promise<() => Promise<void>> {
		await call('node_patch', { table, id, fields: { deleted_at: Date.now() } });
		const wasOpen = this.pageId;
		await this.reload();
		if (this.pageId && !this.reachable(this.pageId)) {
			const section = this.sectionById.get(this.sectionId ?? '');
			const near = section && this.pagesOf(section.id)[0]?.page.id;
			const next = near ?? this.firstPage();
			if (next) this.open(next);
			else this.pageId = null;
		}
		if (this.sectionId && !this.sectionById.has(this.sectionId)) {
			this.sectionId = this.rows.section[0]?.id ?? null;
		}
		return async () => {
			await this.restore(table, id);
			if (wasOpen) this.open(wasOpen);
		};
	}

	async restore(table: TableName, id: string): Promise<void> {
		await call('node_patch', { table, id, fields: { deleted_at: null } });
		await this.reload();
	}
}

/** Names only; each theme gives them its own shade in `app.css`. */
export const SECTION_COLORS = [
	'blue', 'teal', 'amber', 'rose', 'violet', 'green',
	'orange', 'sky', 'plum', 'olive', 'brick', 'slate'
] as const;

export const library = new Library();
