import {
	call,
	type Notebook,
	type Page,
	type Row,
	type RowOf,
	type Section,
	type SectionGroup,
	type TableName
} from './ipc.ts';
import { settings, type Template } from './settings.svelte.ts';
import { byKey, keyBefore, type Place } from './sort-key.ts';
import { cards } from './study/cards.svelte.ts';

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
	/** The title of the open page while it is being typed. It is saved once the typing ends. */
	naming = $state<string | null>(null);
	/** The page that was open last in each section. */
	private lastIn = new Map<string, string>();
	/** Whether the study dashboard is shown in place of a page. */
	dashboard = $state(false);

	notebooks = $derived(this.rows.notebook.toSorted(byKey));
	private sectionById = $derived(new Map(this.rows.section.map((s) => [s.id, s])));
	private notebookById = $derived(new Map(this.rows.notebook.map((n) => [n.id, n])));
	private pageById = $derived(new Map(this.rows.page.map((p) => [p.id, p])));

	favorites = $derived(this.rows.page.filter((p) => p.favorite && this.reachable(p.id)));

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
		// The open page may have been deleted on another device.
		if (this.pageId && !this.reachable(this.pageId)) {
			const near = this.section && this.pagesOf(this.section.id)[0]?.page.id;
			const next = (near && this.reachable(near)) || this.firstPage();
			if (next && !this.dashboard) this.open(next);
			else this.pageId = next ?? null;
		}
		// New pages go into this section, so it must not be one that was deleted.
		if (!this.section || !this.notebook) {
			this.sectionId =
				this.page?.section_id ?? this.notebooks.flatMap((n) => this.sectionsOf(n.id))[0]?.id ?? null;
		}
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
		this.dashboard = false;
		this.pageId = id;
		this.sectionId = page.section_id;
		this.lastIn.set(page.section_id, id);
		if (id === settings.get('page.last')) return;
		settings.set('page.last', id);
		// Opened by a search or a link, its place may be folded shut in the sidebar.
		const shut = settings.get('ui.folded');
		const around = [this.section?.notebook_id, this.section?.group_id];
		if (shut.some((f) => around.includes(f))) {
			settings.set('ui.folded', shut.filter((f) => !around.includes(f)));
		}
	}

	/** Opens a section at the page that was open in it last. */
	showSection(id: string): void {
		this.dashboard = false;
		this.sectionId = id;
		const last = this.getPage(this.lastIn.get(id) ?? '');
		const next = last?.section_id === id ? last : this.pagesOf(id)[0]?.page;
		if (next) this.open(next.id);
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
		return this.create('page', { section_id, parent_page_id, template, paper_size: settings.get('page.size'), sort_key });
	}

	/** Moves a page, with its subpages, next to or under another page. */
	async movePage(id: string, to: Place & { section: string; parent: string | null }): Promise<void> {
		const page = this.pageById.get(id);
		if (!page) return;
		const list = this.rows.page
			.filter((p) => p.section_id === to.section && p.parent_page_id === to.parent)
			.sort(byKey);
		const changesSection = page.section_id !== to.section;
		const below = changesSection ? this.descendants(id) : [];
		const fields = {
			section_id: to.section,
			parent_page_id: to.parent,
			sort_key: keyBefore(list, to.before, id)
		};
		await this.patch('page', id, fields);
		for (const child of below) await this.patch('page', child, { section_id: to.section });
		if (this.pageId && [id, ...below].includes(this.pageId)) this.sectionId = to.section;
	}

	private descendants(page: string): string[] {
		const direct = this.rows.page.filter((p) => p.parent_page_id === page).map((p) => p.id);
		return direct.flatMap((id) => [id, ...this.descendants(id)]);
	}

	async moveSection(id: string, to: Place & { notebook: string; group: string | null }): Promise<void> {
		const sort_key = keyBefore(this.sectionsIn(to.notebook, to.group), to.before, id);
		await this.patch('section', id, { notebook_id: to.notebook, group_id: to.group, sort_key });
	}

	async moveGroup(id: string, to: Place & { notebook: string }): Promise<void> {
		const group = this.rows.section_group.find((g) => g.id === id);
		if (!group) return;
		const inside = this.sectionsIn(group.notebook_id, id);
		const sort_key = keyBefore(this.groupsOf(to.notebook), to.before, id);
		const moved = group.notebook_id !== to.notebook;
		await this.patch('section_group', id, { notebook_id: to.notebook, sort_key });
		if (!moved) return;
		for (const s of inside) await this.patch('section', s.id, { notebook_id: to.notebook });
	}

	async moveNotebook(id: string, before: string | null): Promise<void> {
		await this.patch('notebook', id, { sort_key: keyBefore(this.notebooks, before, id) });
	}

	/** Deletes softly, so it can be brought back. Returns how to undo it. */
	async remove(table: TableName, id: string): Promise<() => Promise<void>> {
		const wasOpen = this.pageId;
		await this.setDeleted(table, id, Date.now());
		return async () => {
			await this.restore(table, id);
			if (wasOpen) this.open(wasOpen);
		};
	}

	/** Brings something back, along with what it is in: if that is in the trash too, it would show nowhere. */
	async restore(table: TableName, id: string): Promise<void> {
		const row: Partial<Page & Section> = await this.setDeleted(table, id, null);
		const around = { section: row.section_id, section_group: row.group_id, notebook: row.notebook_id };
		for (const [table, id] of Object.entries(around) as [TableName, string | null | undefined][]) {
			if (id && !this.rows[table].some((r) => r.id === id)) await this.restore(table, id);
		}
	}

	private async setDeleted(table: TableName, id: string, deleted_at: number | null): Promise<Row> {
		const row = await call('node_patch', { table, id, fields: { deleted_at } });
		// Cards go to the trash with their page, and come back with it.
		await Promise.all([this.reload(), cards.reload()]);
		return row;
	}
}

/** Names only; each theme gives them its own shade in `app.css`. */
export const SECTION_COLORS = [
	'blue', 'teal', 'amber', 'rose', 'violet', 'green',
	'orange', 'sky', 'plum', 'olive', 'brick', 'slate'
] as const;

export const library = new Library();
