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
	import { tick, untrack, type Snippet } from 'svelte';
	import { library, SECTION_COLORS } from '#lib/library.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Menu, { type MenuAt, type MenuItem } from '#lib/ui/Menu.svelte';
	import { keepInSight, reorder, slideIn, slideOut, unfold } from '#lib/ui/motion.ts';
	import Scrollbar from '#lib/ui/Scrollbar.svelte';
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
	/**
	 * Sections that were open before something was pressed here. They fold once the sidebar is no
	 * longer pointed at, so that what was pressed stays in place, even for a second press.
	 */
	let held = $state.raw<readonly (string | null)[]>([]);
	const open = $derived(new Set([library.sectionId, ...held]));
	const rows = $derived(buildRows(library, open, folded));

	/** Whether the page that is open is this one, or is in it. */
	const holdsPage = ({ id }: Row) =>
		!library.dashboard &&
		[library.pageId, library.sectionId, library.section?.group_id, library.section?.notebook_id].includes(id);

	let list = $state<HTMLElement>()!;
	/** Without the rows that are still folding away. */
	const rowElements = () => [...list.querySelectorAll<HTMLElement>('[data-row]:not([inert])')];

	$effect.pre(() => {
		void rows;
		if (list) void tick().then(reorder(rowElements));
	});

	const rowOf = (id: string | null) => list.querySelector(`[data-row="${id}"]`);
	/** Where the section that was pressed is in the window. */
	let pressedAt: number | undefined;
	// A section that was pressed shows its pages, and a page opened from somewhere else shows up.
	$effect(() => {
		const { dashboard, pageId, sectionId } = library;
		const top = pressedAt;
		pressedAt = undefined;
		if (dashboard || !list) return;
		return untrack(() => {
			const [section, page] = [rowOf(sectionId), rowOf(pageId)];
			if (section && top !== undefined) {
				const end = list.querySelector(`[data-row="${sectionId}"] ~ .add-page`);
				return keepInSight(list, section, end ?? section, top);
			}
			if (page) return keepInSight(list, page);
		});
	});

	let menu = $state.raw<MenuAt | null>(null);
	let renaming = $state<string | null>(null);

	let pointed = $state(false);
	$effect(() => {
		if (pointed || menu || renaming || held.length === 0) return;
		// A finger leaves between the two taps of a double tap.
		const wait = setTimeout(() => {
			held = [];
			const section = rowOf(library.sectionId);
			if (section) keepInSight(list, section, section, section.getBoundingClientRect().top);
		}, 400);
		return () => clearTimeout(wait);
	});

	const colorOf = ({ table, item }: Row) => {
		if (table === 'section_group') return 'slate';
		return (table === 'page' ? library.getSection(item.section_id) : item)?.color ?? 'slate';
	};
	const nameOf = (row: Row) => {
		if (row.table !== 'page') return row.item.name || 'Untitled';
		return (row.id === library.pageId ? (library.naming ?? row.item.title) : row.item.title) || 'Untitled page';
	};

	function fold(id: string, shut = !folded.has(id)) {
		const next = settings.get('ui.folded').filter((f) => f !== id);
		settings.set('ui.folded', shut ? [...next, id] : next);
	}

	function press(row: Row) {
		if (row.table === 'page') library.open(row.id);
		else if (row.table === 'section') {
			pressedAt = rowOf(row.id)?.getBoundingClientRect().top;
			library.showSection(row.id);
		} else fold(row.id);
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
	/** A finger scrolls the list, so it has to pull sideways first to drag. A pen can go anywhere. */
	let pen = $state(false);

	function pointerdown(e: PointerEvent, row: Row) {
		if (e.button !== 0 || renaming === row.id) return;
		start = { row, x: e.clientX, y: e.clientY, id: e.pointerId };
		justDragged = false;
	}
	function pointermove(e: PointerEvent) {
		// It comes near before it presses, and only then can the browser still be told not to scroll.
		pen = e.pointerType === 'pen';
		if (!start || e.pointerId !== start.id) return;
		if (!dragged) {
			const far = Math.hypot(e.clientX - start.x, e.clientY - start.y);
			// The tip of a pen slides a little while it presses.
			if (far < (e.pointerType === 'mouse' ? 6 : 12)) return;
			dragged = start.row;
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		}
		ghost = { x: e.clientX, y: e.clientY };
		aim();
	}
	/** Finds where what is dragged would land now. */
	function aim() {
		const { x, y } = ghost;
		const target = document
			.elementsFromPoint(x, y)
			.find((el) => el instanceof HTMLElement && (el.dataset.row ?? el.dataset.end)) as HTMLElement | undefined;
		const row = target && rows.find((r) => r.id === (target.dataset.row ?? target.dataset.end));
		if (!row || !target || !dragged || !start) {
			drop = null;
			return;
		}
		const box = target.getBoundingClientRect();
		const fraction = target.dataset.end ? 1 : (y - box.top) / box.height;
		const to = dropOn(rows, dragged, row, fraction, x - start.x > 18);
		drop = to && moves(dragged, spotAt(to)) ? to : null;
	}
	// The list goes on near its ends, to reach what is out of sight.
	$effect(() => {
		if (!dragged) return;
		let frame = requestAnimationFrame(function step() {
			const { top, bottom } = list.getBoundingClientRect();
			const past = Math.min(0, ghost.y - top - 36) || Math.max(0, ghost.y - bottom + 36);
			const before = list.scrollTop;
			list.scrollTop += Math.max(-9, Math.min(9, past / 4));
			if (list.scrollTop !== before) aim();
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	});
	function pointerup() {
		const [row, target] = [dragged, drop];
		justDragged = dragged !== null;
		start = null;
		dragged = null;
		drop = null;
		if (row && target) attempt(land(row, spotAt(target)));
	}
	function pointercancel() {
		start = null;
		dragged = null;
		drop = null;
	}

	/** A place for something: the ids of what it is in, and what comes after it. */
	interface Spot {
		in: [string, string | null];
		before: string | null;
	}
	function spotOf(row: Row): Spot {
		const after = (siblings: readonly { id: string }[]) => nextAfter(siblings, row.id);
		if (row.table === 'page') {
			const { section_id, parent_page_id } = row.item;
			return { in: [section_id, parent_page_id], before: after(library.siblings(row.item)) };
		}
		if (row.table === 'notebook') return { in: ['', null], before: after(library.notebooks) };
		const { notebook_id } = row.item;
		if (row.table === 'section_group') return { in: [notebook_id, null], before: after(library.groupsOf(notebook_id)) };
		const { group_id } = row.item;
		return { in: [notebook_id, group_id], before: after(library.sectionsIn(notebook_id, group_id)) };
	}
	function spotAt({ row, edge }: Drop): Spot {
		if (edge === 'before') return { ...spotOf(row), before: row.id };
		if (edge === 'after') return spotOf(row);
		if (row.table === 'page') return { in: [row.item.section_id, row.id], before: null };
		if (row.table === 'section_group') return { in: [row.item.notebook_id, row.id], before: null };
		return { in: [row.id, null], before: null };
	}
	/** Whether something would be somewhere else than now. */
	function moves(row: Row, to: Spot): boolean {
		const now = spotOf(row);
		return String(to.in) !== String(now.in) || ![now.before, row.id].includes(to.before);
	}
	function move({ table, id }: Row, { in: [first, second], before }: Spot): Promise<void> {
		if (table === 'page') return library.movePage(id, { section: first, parent: second, before });
		if (table === 'section') return library.moveSection(id, { notebook: first, group: second, before });
		if (table === 'section_group') return library.moveGroup(id, { notebook: first, before });
		return library.moveNotebook(id, before);
	}
	async function land(row: Row, to: Spot) {
		const from = spotOf(row);
		await move(row, to);
		toasts.show(`${NOUN[row.table]} “${nameOf(row)}” moved`, {
			action: { label: 'Undo', run: () => attempt(move(row, from)) }
		});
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

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<nav
	aria-label="Notebooks"
	style="width:{width}px"
	onpointerenter={() => (pointed = true)}
	onpointerleave={() => (pointed = false)}
	onclick={(e) => {
		// After a press the keys are for the page. Enter and Space, which have no `detail`, leave them here.
		const { activeElement } = document;
		if (e.detail > 0 && activeElement?.matches('nav button')) (activeElement as HTMLElement).blur();
	}}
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

	<div class="list" bind:this={list}>
		<div
			role="tree"
			tabindex="-1"
			aria-label="Notebooks, sections, and pages"
			class={{ pen }}
			onpointerdown={() => (held = [...open])}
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
						open.has(row.id) && 'open',
						holdsPage(row) && 'current',
						dragged?.id === row.id && 'dragging'
					]}
					role="treeitem"
					tabindex="-1"
					aria-selected={!library.dashboard && row.id === library.pageId}
					aria-expanded={row.table === 'page'
						? undefined
						: row.table === 'section'
							? open.has(row.id)
							: !folded.has(row.id)}
					data-row={row.id}
					transition:unfold
					onintroend={(e) => {
						// It had no height yet when the field took the focus and was scrolled to.
						if (renaming === row.id) e.currentTarget.scrollIntoView({ block: 'nearest' });
					}}
					style="--depth:{row.depth};--tab:var(--tab-{colorOf(row)})"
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
							<span class="name">{nameOf(row)}</span>
							{#if row.table === 'notebook' || row.table === 'section_group'}
								<span class={['chevron', { open: !folded.has(row.id) }]}><ChevronRight size={14} /></span>
							{/if}
							{#if row.table === 'page' && row.item.favorite}
								<Star size={13} fill="currentColor" aria-label="Favorite" />
							{/if}
						</button>
						{#if row.table === 'notebook' || row.table === 'section_group'}
							<button
								class="icon act"
								title="New section"
								aria-label="New section in {nameOf(row)}"
								onclick={() =>
									row.table === 'notebook'
										? newSection(row.id, null)
										: newSection(row.item.notebook_id, row.id)}><Plus size={16} /></button
							>
						{/if}
						<button
							class="icon act more"
							title="Options"
							aria-label="Options for {nameOf(row)}"
							onclick={(e) => openMenu(row, e.clientX, e.clientY)}><Dots size={16} /></button
						>
					{/if}
				</div>
				{#if row.ends}
					{const { id, name, color } = $derived(row.ends)}
					<button
						class="add-page"
						data-end={row.id}
						style="--tab:var(--tab-{color})"
						title="New page (Ctrl+N)"
						aria-label="New page in {name || 'Untitled'}"
						transition:unfold
						onclick={() => onnewpage(id)}
					>
						<Plus size={15} /> New page
					</button>
				{/if}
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
	</div>
	<Scrollbar of={list} />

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
	<div class="ghost" style="left:{ghost.x + 14}px;top:{ghost.y + 20}px">{nameOf(dragged)}</div>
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
		background: var(--frame);
	}
	/* On its way out, over the page. */
	nav:global([inert]) {
		position: absolute;
		z-index: 12;
	}
	/* As tall as the row of tools beside it. */
	header {
		display: flex;
		align-items: center;
		gap: 2px;
		height: 52px;
		padding: 0 6px 0 10px;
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
		overflow: hidden auto;
		scrollbar-width: none;
	}
	[role='tree'] {
		padding-bottom: 12px;
		outline: none;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		height: 32px;
		padding-right: 6px;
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
	.pen .main {
		touch-action: none;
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
		margin: 0 2px 0 calc(22px + var(--depth) * 14px);
		padding: 0 7px;
		border: 0;
		border-radius: 6px;
		background: var(--raised);
		outline: 2px solid var(--accent);
	}
	:is(.notebook, .section_group) input {
		margin-left: 12px;
	}

	.notebook {
		margin-top: 12px;
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 600;
	}
	.notebook .main,
	.section_group .main {
		padding-left: 20px;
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
		padding-left: calc(30px + var(--depth) * 14px);
		font-weight: 500;
	}
	.section::before {
		content: '';
		position: absolute;
		top: calc(50% - 9px);
		left: calc(13px + var(--depth) * 14px);
		width: 6px;
		height: 18px;
		border-radius: 3px;
		background: var(--tab);
	}
	.section.current {
		font-weight: 600;
	}
	.section.open::before {
		top: 0;
		left: 0;
		height: 100%;
		border-radius: 0 4px 0 0;
	}
	.section.open,
	.page,
	.add-page {
		background: color-mix(in srgb, var(--tab) 13%, transparent);
	}
	.page::before,
	.add-page::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		width: 6px;
		background: var(--tab);
	}
	.page .main {
		z-index: 1;
		padding-left: calc(30px + var(--depth) * 16px);
		color: var(--ink-soft);
	}
	.page:hover .main,
	.section:hover .main {
		color: var(--ink);
	}
	/* The open page is one piece with the page beside it. */
	.page.current .main {
		color: var(--ink);
		font-weight: 600;
	}
	.page.current::after {
		content: '';
		position: absolute;
		z-index: 0;
		inset: 0 0 0 14px;
		border-radius: 9px 0 0 9px;
		background: var(--paper);
	}

	/* Only the row that is pointed at shows its buttons. */
	.act {
		position: relative;
		z-index: 1;
		width: 26px;
		height: 26px;
		opacity: 0;
	}
	.row:hover .act,
	.act:focus-visible {
		opacity: 1;
	}
	/* A pen and a finger can't always point, so the rows of the open page keep theirs. */
	:global(:where([data-large])) .current .act {
		opacity: 1;
	}
	/* A finger never does, and it may have no other way to the menu. */
	@media (hover: none) {
		.act {
			opacity: 1;
			color: var(--ink-faint);
		}
	}

	.add-page {
		position: relative;
		display: flex;
		align-items: center;
		gap: 7px;
		width: 100%;
		height: 32px;
		padding-left: 27px;
		color: var(--ink-soft);
		text-align: left;
	}
	.add-page:hover {
		background: color-mix(in srgb, var(--tab) 20%, transparent);
		color: var(--ink);
	}

	:global(:where([data-large])) {
		.icon {
			width: 40px;
			height: 40px;
		}
		.row,
		.add-page {
			height: 42px;
		}
		.row input {
			height: 34px;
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
		gap: 7px;
		margin: 14px 8px 0 6px;
		padding: 6px 12px 6px 13px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	.new-notebook:hover {
		background: var(--hover);
		color: var(--ink);
	}
	footer {
		display: flex;
		/* What doesn't fit beside the icons goes above them, so they stay in place. */
		flex-wrap: wrap-reverse;
		gap: 2px;
		padding: 6px 8px 8px;
	}
	/* Within the sidebar, as the page beside it is there to be written on. */
	.edge {
		position: absolute;
		inset: 0 0 0 auto;
		z-index: 5;
		width: 6px;
		cursor: ew-resize;
		touch-action: none;
	}
	.edge::after {
		content: '';
		position: absolute;
		inset: 0 0 0 auto;
		width: 2px;
		background: var(--accent);
		opacity: 0;
		transition: opacity 120ms;
	}
	.edge:is(:hover, :active)::after {
		opacity: 1;
	}
</style>
