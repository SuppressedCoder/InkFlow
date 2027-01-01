<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FilePlus from '@lucide/svelte/icons/file-plus-2';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import PanelLeft from '@lucide/svelte/icons/panel-left-close';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Dots from '@lucide/svelte/icons/ellipsis';
	import Plus from '@lucide/svelte/icons/plus';
	import Star from '@lucide/svelte/icons/star';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { tick, type Snippet } from 'svelte';
	import { library, SECTION_COLORS } from '#lib/library.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Menu, { type MenuAt, type MenuItem } from '#lib/ui/Menu.svelte';
	import { reorder, slideIn, slideOut, unfold } from '#lib/ui/motion.ts';
	import { attempt, toasts } from '#lib/ui/toast.svelte.ts';
	import { buildRows, dropOn, nextAfter, type Drop, type Row } from './rows.ts';

	let {
		onnewpage,
		onhide,
		top,
		study,
		foot
	}: {
		onnewpage: (section: string, parent?: string) => void;
		onhide: () => void;
		top?: Snippet;
		study?: Snippet;
		foot?: Snippet;
	} =
		$props();

	const folded = $derived(new Set(settings.get('ui.folded')));
	const rows = $derived(buildRows(library, library.sectionId, folded));

	let list: HTMLElement;
	/** Without the rows that are still folding away. */
	const rowElements = () => [...list.querySelectorAll<HTMLElement>('[data-row]:not([inert])')];

	$effect.pre(() => {
		void rows;
		if (list) void tick().then(reorder(rowElements));
	});

	let menu = $state.raw<MenuAt | null>(null);
	let renaming = $state<string | null>(null);

	const nameOf = (row: Row) =>
		row.table === 'page' ? row.item.title || 'Untitled page' : row.item.name || 'Untitled';

	function fold(id: string, shut = !folded.has(id)) {
		const next = settings.get('ui.folded').filter((f) => f !== id);
		settings.set('ui.folded', shut ? [...next, id] : next);
	}

	function press(row: Row) {
		if (row.table === 'page') library.open(row.id);
		else if (row.table === 'section') library.showSection(row.id);
		else fold(row.id);
	}

	function rename(row: Row, value: string) {
		// Escape has already closed the field, and losing the focus must not save it.
		if (renaming !== row.id) return;
		renaming = null;
		const name = value.trim();
		if (!name || name === (row.table === 'page' ? row.item.title : row.item.name)) return;
		if (row.table === 'page') attempt(library.patch('page', row.id, { title: name }));
		else attempt(library.patch(row.table, row.id, { name }));
	}

	const NOUN = { notebook: 'Notebook', section_group: 'Group', section: 'Section', page: 'Page' };

	function remove(row: Row) {
		attempt(
			library.remove(row.table, row.id).then((undo) => {
				toasts.show(`${NOUN[row.table]} “${nameOf(row)}” moved to the trash`, {
					action: { label: 'Undo', run: () => attempt(undo()) }
				});
			})
		);
	}

	async function add(make: Promise<{ id: string }>) {
		const { id } = await make;
		renaming = id;
	}

	function newSection(notebook: string, group: string | null) {
		fold(group ?? notebook, false);
		attempt(
			add(
				library.addSection(notebook, group, 'New section').then((s) => {
					library.showSection(s.id);
					return s;
				})
			)
		);
	}

	function openMenu(row: Row, x: number, y: number) {
		const items: MenuItem[] = [];
		const section = (notebook: string, group: string | null) =>
			items.push({ label: 'New section', icon: Plus, run: () => newSection(notebook, group) });
		switch (row.table) {
			case 'notebook':
				section(row.id, null);
				items.push({
					label: 'New section group',
					icon: FolderPlus,
					run: () => attempt(add(library.addGroup(row.id, 'New group')))
				});
				break;
			case 'section_group':
				section(row.item.notebook_id, row.id);
				break;
			case 'section':
				items.push({ label: 'New page', icon: FilePlus, run: () => onnewpage(row.id) });
				break;
			case 'page':
				items.push({
					label: 'New subpage',
					icon: FilePlus,
					run: () => onnewpage(row.item.section_id, row.id)
				});
				items.push({
					label: row.item.favorite ? 'Remove from favorites' : 'Add to favorites',
					icon: Star,
					run: () =>
						attempt(library.patch('page', row.id, { favorite: row.item.favorite ? 0 : 1 }))
				});
				break;
		}
		items.push({ label: 'Rename', icon: Pencil, run: () => (renaming = row.id) });
		items.push({ label: 'Move to trash', icon: Trash, danger: true, run: () => remove(row) });
		const colored = row.table === 'section' || row.table === 'notebook' ? row : null;
		menu = {
			x,
			y,
			items,
			colors: colored
				? {
						list: SECTION_COLORS,
						current: colored.item.color,
						pick: (color) => attempt(library.patch(colored.table, row.id, { color }))
					}
				: undefined,
			paper:
				row.table === 'page'
					? {
							size: row.item.paper_size,
							resize: (paper_size) => attempt(library.patch('page', row.id, { paper_size })),
							current: row.item.template,
							pick: (template) => attempt(library.patch('page', row.id, { template }))
						}
					: undefined
		};
	}

	// Dragging. Built on pointer events, so a pen and a finger can drag too.

	let start: { row: Row; x: number; y: number; id: number } | null = null;
	let dragged = $state.raw<Row | null>(null);
	let ghost = $state.raw({ x: 0, y: 0 });
	let drop = $state.raw<Drop | null>(null);
	let justDragged = false;

	function pointerdown(e: PointerEvent, row: Row) {
		if (e.button !== 0 || renaming === row.id) return;
		start = { row, x: e.clientX, y: e.clientY, id: e.pointerId };
		justDragged = false;
	}
	function pointermove(e: PointerEvent) {
		if (!start || e.pointerId !== start.id) return;
		if (!dragged) {
			// A finger scrolls the list, so it has to pull sideways first to drag.
			const far = Math.hypot(e.clientX - start.x, e.clientY - start.y);
			if (far < 6) return;
			dragged = start.row;
			list.setPointerCapture(e.pointerId);
		}
		ghost = { x: e.clientX, y: e.clientY };
		const target = document
			.elementsFromPoint(e.clientX, e.clientY)
			.find((el) => el instanceof HTMLElement && el.dataset.row) as HTMLElement | undefined;
		const row = target && rows.find((r) => r.id === target.dataset.row);
		if (!row || !target) {
			drop = null;
			return;
		}
		const box = target.getBoundingClientRect();
		const indent = e.clientX - start.x > 18;
		drop = dropOn(rows, dragged, row, (e.clientY - box.top) / box.height, indent);
	}
	function pointerup() {
		const [row, target] = [dragged, drop];
		justDragged = dragged !== null;
		start = null;
		dragged = null;
		drop = null;
		if (row && target) attempt(land(row, target));
	}
	function pointercancel() {
		start = null;
		dragged = null;
		drop = null;
	}

	async function land(row: Row, { row: target, edge }: Drop) {
		const before = (siblings: readonly { id: string }[]) =>
			edge === 'before' ? target.id : nextAfter(siblings, target.id);
		if (row.table === 'page') {
			if (target.table === 'section') {
				await library.movePage(row.id, { section: target.id, parent: null, before: null });
			} else if (target.table === 'page') {
				const { section_id: section, parent_page_id } = target.item;
				const place =
					edge === 'inside'
						? { parent: target.id, before: null }
						: { parent: parent_page_id, before: before(library.siblings(target.item)) };
				await library.movePage(row.id, { section, ...place });
			}
		} else if (row.table === 'section') {
			if (target.table === 'section') {
				const { notebook_id: notebook, group_id: group } = target.item;
				const place = before(library.sectionsIn(notebook, group));
				await library.moveSection(row.id, { notebook, group, before: place });
			} else if (target.table === 'section_group') {
				const notebook = target.item.notebook_id;
				await library.moveSection(row.id, { notebook, group: target.id, before: null });
			} else {
				await library.moveSection(row.id, { notebook: target.id, group: null, before: null });
			}
		} else if (row.table === 'section_group') {
			if (target.table === 'section_group') {
				const notebook = target.item.notebook_id;
				await library.moveGroup(row.id, { notebook, before: before(library.groupsOf(notebook)) });
			} else await library.moveGroup(row.id, { notebook: target.id, before: null });
		} else await library.moveNotebook(row.id, before(library.notebooks));
	}

	function keydown(e: KeyboardEvent, row: Row) {
		if (renaming) return;
		const buttons = rowElements().map((el) => el.querySelector<HTMLElement>('.main')!);
		const index = buttons.indexOf(e.currentTarget as HTMLElement);
		if (e.key === 'ArrowDown') buttons[index + 1]?.focus();
		else if (e.key === 'ArrowUp') buttons[index - 1]?.focus();
		else if (e.key === 'F2') renaming = row.id;
		else if (e.key === 'Delete') remove(row);
		else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
			const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
			openMenu(row, box.left + 24, box.bottom);
		} else return;
		e.preventDefault();
		e.stopPropagation();
	}

	function focusField(input: HTMLInputElement) {
		input.focus();
		input.select();
	}

	// Width

	let resizing: { x: number; w: number } | null = null;
	let width = $state(settings.get('ui.railWidth'));
</script>

<nav
	aria-label="Notebooks"
	style="width:{width}px"
	in:slideIn
	out:slideOut
>
	<header>
		{@render top?.()}
		<button
			class="icon"
			title="Hide the sidebar (Ctrl+\)"
			aria-label="Hide the sidebar"
			onclick={onhide}
		>
			<PanelLeft size={18} />
		</button>
	</header>
	{@render study?.()}

	<div
		class="list"
		role="tree"
		tabindex="-1"
		aria-label="Notebooks, sections, and pages"
		bind:this={list}
		onpointermove={pointermove}
		onpointerup={pointerup}
		onpointercancel={pointercancel}
	>
		{#each rows as row (row.id)}
			<div
				class={[
					'row',
					row.table,
					drop?.row.id === row.id && drop.edge,
					!library.dashboard &&
						(row.id === library.pageId || row.id === library.sectionId) &&
						'current',
					dragged?.id === row.id && 'dragging'
				]}
				role="treeitem"
				tabindex="-1"
				aria-selected={!library.dashboard && row.id === library.pageId}
				aria-expanded={row.table === 'page' ? undefined : !folded.has(row.id)}
				data-row={row.id}
				transition:unfold
				onintroend={(e) => {
					// It had no height yet when the field took the focus and was scrolled to.
					if (renaming === row.id) e.currentTarget.scrollIntoView({ block: 'nearest' });
				}}
				style="--depth:{row.depth};--tab:var(--tab-{row.table === 'section' ||
				row.table === 'notebook'
					? row.item.color
					: (library.section?.color ?? 'slate')})"
				oncontextmenu={(e) => {
					e.preventDefault();
					openMenu(row, e.clientX, e.clientY);
				}}
			>
				{#if renaming === row.id}
					<input
						aria-label="Name"
						value={row.table === 'page' ? row.item.title : row.item.name}
						{@attach focusField}
						onblur={(e) => rename(row, e.currentTarget.value)}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') e.currentTarget.blur();
							if (e.key === 'Escape') renaming = null;
						}}
					/>
				{:else}
					<button
						class="main"
						onpointerdown={(e) => pointerdown(e, row)}
						onclick={() => !justDragged && press(row)}
						ondblclick={() => (renaming = row.id)}
						onkeydown={(e) => keydown(e, row)}
					>
						{#if row.table === 'notebook' || row.table === 'section_group'}
							<span class={['chevron', { open: !folded.has(row.id) }]}><ChevronRight size={14} /></span>
						{/if}
						<span class="name">{nameOf(row)}</span>
						{#if row.table === 'page' && row.item.favorite}
							<Star size={13} fill="currentColor" aria-label="Favorite" />
						{/if}
					</button>
					<button
						class="icon add more"
						aria-label="Options for {nameOf(row)}"
						onclick={(e) => openMenu(row, e.clientX, e.clientY)}><Dots size={16} /></button
					>
					{#if row.table === 'section' && row.id === library.sectionId}
						<button
							class="icon add"
							title="New page (Ctrl+N)"
							aria-label="New page in {nameOf(row)}"
							onclick={() => onnewpage(row.id)}><Plus size={16} /></button
						>
					{:else if row.table === 'notebook' || row.table === 'section_group'}
						<button
							class="icon add quiet"
							title="New section"
							aria-label="New section in {nameOf(row)}"
							onclick={() =>
								row.table === 'notebook'
									? newSection(row.id, null)
									: newSection(row.item.notebook_id, row.id)}><Plus size={16} /></button
						>
					{/if}
				{/if}
			</div>
		{/each}
		<button
			class="new-notebook"
			onclick={() =>
				attempt(
					add(
						library.addNotebook('New notebook', 'slate').then(async (n) => {
							await library.addSection(n.id, null, 'Notes');
							return n;
						})
					)
				)}
		>
			<Plus size={15} /> New notebook
		</button>
	</div>

	{#if foot}<footer>{@render foot()}</footer>{/if}

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="edge"
		onpointerdown={(e) => {
			resizing = { x: e.clientX, w: width };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={(e) => {
			if (resizing) width = Math.max(200, Math.min(440, resizing.w + e.clientX - resizing.x));
		}}
		onpointerup={() => {
			resizing = null;
			settings.set('ui.railWidth', width);
		}}
	></div>
</nav>

{#if dragged}
	<div class="ghost" style="left:{ghost.x + 12}px;top:{ghost.y + 8}px">{nameOf(dragged)}</div>
{/if}
{#if menu}
	<Menu at={menu} onclose={() => (menu = null)} />
{/if}

<style>
	nav {
		position: relative;
		display: flex;
		flex: none;
		flex-direction: column;
		height: 100%;
		background: var(--rail);
	}
	/* On its way out, over the page. */
	nav:global([inert]) {
		position: absolute;
		z-index: 12;
	}
	header {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 10px 6px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	.icon:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.list {
		flex: 1;
		padding: 0 0 12px;
		overflow: hidden auto;
		outline: none;
		scrollbar-width: thin;
		scrollbar-color: var(--line) transparent;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		height: 32px;
		padding-right: 8px;
	}
	.main {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 6px;
		min-width: 0;
		height: 100%;
		text-align: left;
		touch-action: pan-y;
	}
	.main:focus-visible {
		outline-offset: -2px;
		border-radius: 6px;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.row input {
		/* Above the paper behind the open page. */
		position: relative;
		z-index: 1;
		flex: 1;
		min-width: 0;
		height: 26px;
		margin: 0 4px 0 calc(24px + var(--depth) * 16px);
		padding: 0 6px;
		border: 0;
		border-radius: 6px;
		background: var(--raised);
		outline: 2px solid var(--accent);
	}

	.notebook {
		height: 36px;
		margin-top: 8px;
		font-weight: 650;
	}
	.notebook .main,
	.section_group .main {
		padding-left: 8px;
	}
	.section_group {
		color: var(--ink-soft);
	}
	.chevron {
		display: grid;
		color: var(--ink-faint);
		transition: rotate 140ms var(--ease);
	}
	.chevron.open {
		rotate: 90deg;
	}

	/* A section is a binder tab. Opening it runs its color down the edge of its pages. */
	.section .main {
		padding-left: calc(26px + var(--depth) * 14px);
	}
	.section::before {
		content: '';
		position: absolute;
		top: 6px;
		bottom: 6px;
		left: calc(8px + var(--depth) * 14px);
		width: 8px;
		border-radius: 3px;
		background: var(--tab);
	}
	.section.current {
		font-weight: 600;
	}
	.section.current::before {
		top: 0;
		bottom: 0;
		left: 0;
		width: 6px;
		border-radius: 0 5px 0 0;
	}
	.section.current,
	.page {
		background: color-mix(in srgb, var(--tab) 9%, transparent);
	}
	.page::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		width: 6px;
		background: var(--tab);
	}
	.page .main {
		padding-left: calc(26px + var(--depth) * 16px);
		color: var(--ink-soft);
	}
	.page:hover .main,
	.section:hover .main {
		color: var(--ink);
	}
	.page.current .main {
		color: var(--ink);
		font-weight: 550;
	}
	.page.current::after {
		content: '';
		position: absolute;
		z-index: 0;
		inset: 1px 0 1px 6px;
		background: var(--paper);
	}
	.page.current .main {
		z-index: 1;
	}

	.add {
		/* Above the paper behind the open page. */
		position: relative;
		z-index: 1;
		width: 26px;
		height: 26px;
	}
	.add.quiet {
		opacity: 0;
	}
	.row:hover .add.quiet,
	.add.quiet:focus-visible {
		opacity: 1;
	}

	/* A right-click does this, but a pen or finger may have none. */
	.more {
		display: none;
	}
	:global(:where([data-large])) {
		.icon {
			width: 40px;
			height: 40px;
		}
		.row,
		.notebook {
			height: 44px;
		}
		.row input {
			height: 34px;
		}
		.more {
			display: grid;
		}
		.add.quiet {
			opacity: 1;
		}
		.new-notebook {
			min-height: 40px;
		}
	}

	.dragging {
		opacity: 0.45;
	}
	.row.inside {
		box-shadow: inset 0 0 0 2px var(--accent);
		border-radius: 6px;
	}
	.row.before .main::before,
	.row.after .main::before {
		content: '';
		position: absolute;
		z-index: 2;
		right: 8px;
		left: calc(24px + var(--depth) * 16px);
		height: 2px;
		border-radius: 1px;
		background: var(--accent);
	}
	.row.before .main::before {
		top: -1px;
	}
	.row.after .main::before {
		bottom: -1px;
	}
	.ghost {
		position: fixed;
		z-index: 70;
		max-width: 220px;
		padding: 5px 10px;
		overflow: hidden;
		border-radius: 8px;
		background: var(--raised);
		box-shadow: var(--shadow);
		text-overflow: ellipsis;
		white-space: nowrap;
		pointer-events: none;
	}

	.new-notebook {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 14px 8px 0;
		padding: 6px 10px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	.new-notebook:hover {
		background: var(--hover);
		color: var(--ink);
	}
	footer {
		display: flex;
		gap: 2px;
		padding: 6px 8px 8px;
	}
	.edge {
		position: absolute;
		inset: 0 -4px 0 auto;
		z-index: 5;
		width: 8px;
		cursor: ew-resize;
		touch-action: none;
	}
	:global(:where([data-large])) {
		.edge {
			width: 16px;
		}
	}
</style>
