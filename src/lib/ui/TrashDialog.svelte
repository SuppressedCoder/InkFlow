<script lang="ts">
	import { call, type TrashItem } from '#lib/ipc.ts';
	import { library } from '#lib/library.svelte.ts';
	import Dialog from './Dialog.svelte';
	import { attempt } from './toast.svelte.ts';

	let { onclose }: { onclose: () => void } = $props();

	const NOUN = { notebook: 'Notebook', section_group: 'Group', section: 'Section', page: 'Page' };
	let items = $state.raw<TrashItem[] | null>(null);

	const load = async () => (items = await call('tree_trash', {}));
	attempt(load());

	async function restore(item: TrashItem) {
		await library.restore(item.table, item.id);
		await load();
		if (item.table === 'page' && library.getPage(item.id)) library.open(item.id);
	}
</script>

<Dialog title="Trash" {onclose}>
	{#if items?.length === 0}
		<p>Nothing here. Pages, sections, and notebooks you delete can be restored from this list.</p>
	{:else if items}
		<ul>
			{#each items as item (item.id)}
				<li>
					<span class="name">{item.name || 'Untitled page'}</span>
					<span class="when">
						{NOUN[item.table]}, deleted {new Date(item.deleted_at).toLocaleDateString()}
					</span>
					<button onclick={() => attempt(restore(item))}>Restore</button>
				</li>
			{/each}
		</ul>
	{/if}
</Dialog>

<style>
	p {
		margin: 0;
		color: var(--ink-soft);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.when {
		grid-row: 2;
		color: var(--ink-soft);
		font-size: 13px;
	}
	button {
		grid-row: 1 / 3;
		grid-column: 2;
		min-height: var(--press-inner);
		padding: 0 12px;
		border-radius: 7px;
		background: var(--hover);
	}
	button:hover {
		background: var(--pressed);
	}
</style>
