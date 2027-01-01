<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface Command {
		label: string;
		icon: Component<{ size?: number }>;
		keys?: string;
		run: () => void;
	}
</script>

<script lang="ts">
	import FileText from '@lucide/svelte/icons/file-text';
	import NotebookText from '@lucide/svelte/icons/notebook-text';
	import Search from '@lucide/svelte/icons/search';
	import Star from '@lucide/svelte/icons/star';
	import Type from '@lucide/svelte/icons/type';
	import { splitEquations } from '#lib/math/equations.ts';
	import MathText from '#lib/math/MathText.svelte';
	import { call, type Page, type SearchHit } from '#lib/ipc.ts';
	import { library } from '#lib/library.svelte.ts';
	import { cancelDialog, dialogIn, dialogOut, showDialog } from './motion.ts';
	import { attempt } from './toast.svelte.ts';

	let {
		commands,
		onopen,
		onclose
	}: {
		commands: Command[];
		onopen: (page: string, object: string | null, words?: string) => void;
		onclose: () => void;
	} = $props();

	interface Item {
		key: string;
		icon: Component<{ size?: number }>;
		title: string;
		/** The matching words, with matches wrapped in U+0002 and U+0003. */
		snippet?: string;
		where?: string;
		run: () => void;
	}
	interface Group {
		name: string;
		items: Item[];
	}

	let query = $state('');
	let hits = $state.raw<SearchHit[]>([]);
	let searched = $state('');
	let recent = $state.raw<string[]>([]);
	let index = $state(0);
	let list = $state<HTMLElement>();

	attempt(call('page_recent', { limit: 8 }).then((ids) => (recent = ids)));

	$effect(() => {
		const text = query.trim();
		if (!text) {
			hits = [];
			searched = '';
			return;
		}
		let stale = false;
		const timer = setTimeout(() => {
			attempt(
				call('search', { query: text, limit: 60 }).then((found) => {
					if (stale) return;
					hits = found;
					searched = text;
					index = 0;
				})
			);
		}, 60);
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	});

	const pageItem = (page: Page, icon: Item['icon']): Item => {
		const section = library.getSection(page.section_id);
		const notebook = section && library.getNotebook(section.notebook_id);
		return {
			key: `page-${page.id}`,
			icon,
			title: page.title || 'Untitled page',
			where: [notebook?.name, section?.name].filter(Boolean).join(', '),
			run: () => onopen(page.id, null)
		};
	};
	const hitItem = (hit: SearchHit): Item => ({
		key: `${hit.page_id}-${hit.object_id}`,
		icon: hit.kind === 'pdf' ? NotebookText : hit.kind === 'title' ? FileText : Type,
		title: hit.title || 'Untitled page',
		snippet: hit.kind === 'title' ? undefined : hit.snippet,
		where: `${hit.notebook}, ${hit.section}`,
		run: () => onopen(hit.page_id, hit.object_id || null, searched)
	});
	const commandItem = (c: Command): Item => ({
		key: c.label,
		icon: c.icon,
		title: c.label,
		where: c.keys,
		run: c.run
	});

	const groups = $derived.by((): Group[] => {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		const matching = commands
			.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)))
			.map(commandItem);
		const all: Group[] = words.length
			? [
					{ name: 'Pages', items: hits.filter((h) => h.kind === 'title').map(hitItem) },
					{ name: 'In your notes', items: hits.filter((h) => h.kind !== 'title').map(hitItem) },
					{ name: 'Actions', items: matching }
				]
			: [
					{ name: 'Favorites', items: library.favorites.map((p) => pageItem(p, Star)) },
					{
						name: 'Recent',
						items: recent
							.filter((id) => id !== library.pageId)
							.map((id) => library.getPage(id))
							.filter((p) => !!p && !p.favorite)
							.map((p) => pageItem(p!, FileText))
					},
					{ name: 'Actions', items: matching }
				];
		return all.filter((g) => g.items.length > 0);
	});
	const flat = $derived(groups.flatMap((g) => g.items));
	const current = $derived(flat[Math.min(index, flat.length - 1)]);

	function choose(item: Item | undefined) {
		if (!item) return;
		onclose();
		item.run();
	}

	function keydown(e: KeyboardEvent) {
		e.stopPropagation();
		if (e.key === 'ArrowDown') index = (index + 1) % Math.max(1, flat.length);
		else if (e.key === 'ArrowUp') index = (index - 1 + flat.length) % Math.max(1, flat.length);
		else if (e.key === 'Enter') choose(current);
		else return;
		e.preventDefault();
		requestAnimationFrame(() =>
			list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
		);
	}

	/** Splits a snippet into plain and matching parts. */
	const marks = (text: string) =>
		text
			.split('\u0002')
			.flatMap((piece, i) => {
				if (i === 0) return [{ text: piece, match: false }];
				const [match = '', rest = ''] = piece.split('\u0003');
				return [
					{ text: match, match: true },
					{ text: rest, match: false }
				];
			});

	/** The same, with equations whole. One that has a match in it counts as matching. */
	const parts = (snippet: string) =>
		splitEquations(snippet.replace(/\s+/g, ' ')).flatMap(
			(part): { text: string; match: boolean; math?: boolean }[] => {
				if (typeof part === 'string') return marks(part);
				const tex = part.tex.replace(/[\u0002\u0003]/g, '');
				return [{ text: `$${tex}$`, match: tex !== part.tex, math: true }];
			}
		);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	aria-label="Search"
	{@attach showDialog}
	in:dialogIn
	out:dialogOut
	oncancel={(e) => cancelDialog(e, onclose)}
	onclick={(e) => e.target === e.currentTarget && onclose()}
	onkeydown={keydown}
>
	<label class="field">
		<Search size={18} />
		<input
			bind:value={query}
			placeholder="Search your notes and PDFs, or type an action"
			aria-label="Search"
			role="combobox"
			aria-expanded="true"
			aria-controls="found"
			aria-activedescendant={current ? `found-${flat.indexOf(current)}` : undefined}
			autocomplete="off"
			spellcheck="false"
			{@attach (input: HTMLInputElement) => input.focus()}
		/>
	</label>
	<div class="found" id="found" role="listbox" aria-label="Results" bind:this={list}>
		{#each groups as group (group.name)}
			<h3>{group.name}</h3>
			{#each group.items as item (item.key)}
				<div
					class="item"
					id="found-{flat.indexOf(item)}"
					role="option"
					tabindex="-1"
					aria-selected={item === current}
					onpointermove={() => (index = flat.indexOf(item))}
					onclick={() => choose(item)}
				>
					<item.icon size={16} />
					<span class="text">
						<span class="title">{item.title}</span>
						{#if item.where}<span class="where">{item.where}</span>{/if}
						{#if item.snippet}
							<span class="snippet">
								{#each parts(item.snippet) as part, i (i)}{#if part.match}<mark><MathText text={part.text} /></mark
										>{:else if part.math}<MathText text={part.text} />{:else}{part.text}{/if}{/each}
							</span>
						{/if}
					</span>
				</div>
			{/each}
		{:else}
			{#if searched === query.trim()}
				<p>Nothing matches “{query.trim()}”. Handwriting can’t be searched yet.</p>
			{/if}
		{/each}
	</div>
</dialog>

<style>
	dialog {
		width: min(620px, calc(100vw - 32px));
		max-height: min(560px, calc(100vh - 120px));
		margin: 72px auto auto;
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: 14px;
		background: var(--raised);
		color: var(--ink);
		box-shadow: var(--shadow);
	}
	dialog[open] {
		display: flex;
	}
	dialog {
		flex-direction: column;
	}
	dialog::backdrop {
		background: rgb(20 23 30 / 0.22);
	}
	.field {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 16px;
		border-bottom: 1px solid var(--line);
		color: var(--ink-faint);
	}
	input {
		flex: 1;
		min-width: 0;
		height: 48px;
		border: 0;
		outline: none;
		background: none;
		color: var(--ink);
		font-size: 16px;
	}
	input::placeholder {
		color: var(--ink-faint);
	}
	.found {
		overflow: hidden auto;
		padding: 6px;
	}
	h3 {
		margin: 8px 10px 3px;
		color: var(--ink-faint);
		font-size: 12px;
		font-weight: 550;
	}
	.item {
		display: flex;
		gap: 11px;
		padding: 7px 10px;
		border-radius: 8px;
	}
	.item > :global(svg) {
		flex: none;
		margin-top: 2.5px;
		color: var(--ink-soft);
	}
	.item[aria-selected='true'] {
		background: var(--accent-soft);
	}
	.text {
		display: grid;
		flex: 1;
		grid-template-columns: minmax(0, 1fr) fit-content(45%);
		column-gap: 12px;
		align-items: baseline;
		min-width: 0;
	}
	.title,
	.where {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* All of it can be read, as the words that were searched for may be at its end. */
	.snippet {
		grid-column: 1 / -1;
		color: var(--ink-soft);
		font-size: 13px;
		overflow-wrap: anywhere;
	}
	mark {
		border-radius: 2px;
		background: rgb(242 196 0 / 0.32);
		color: var(--ink);
	}
	.where {
		color: var(--ink-soft);
		font-size: 12px;
	}
	p {
		margin: 10px;
		color: var(--ink-soft);
	}
</style>
