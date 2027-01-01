<script lang="ts">
	import type { Card } from '#lib/ipc.ts';
	import { library } from '#lib/library.svelte.ts';

	/** Says what a card is about without giving its answer away, as the name of its page could. */
	let { card }: { card: Card } = $props();

	const notebook = $derived.by(() => {
		const section = library.getSection(library.getPage(card.page_id)?.section_id ?? '');
		return library.getNotebook(section?.notebook_id ?? '');
	});
</script>

<span>
	<i style="background:var(--tab-{notebook?.color ?? 'slate'})"></i>
	{notebook?.name || card.notebook || 'Untitled notebook'}
</span>

<style>
	span {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 24px;
		overflow: hidden;
		color: var(--ink-soft);
		font-size: 13px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	i {
		flex: none;
		width: 6px;
		height: 14px;
		border-radius: 2px;
	}
</style>
