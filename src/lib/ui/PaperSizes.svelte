<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down-to-line';
	import File from '@lucide/svelte/icons/file';
	import Infinite from '@lucide/svelte/icons/infinity';
	import type { PaperSize } from '#lib/canvas/paper.ts';

	let {
		current,
		role = 'radio',
		onpick
	}: {
		current: string | null;
		role?: 'radio' | 'menuitemradio';
		onpick: (size: PaperSize | null) => void;
	} = $props();

	const SIZES = [
		{ id: null, name: 'Infinite', full: 'Infinite canvas', icon: Infinite },
		{ id: 'scroll', name: 'Scroll', full: 'Endless page that scrolls down', icon: ArrowDown },
		{ id: 'letter', name: 'Letter', full: 'Letter sheets', icon: File },
		{ id: 'a4', name: 'A4', full: 'A4 sheets', icon: File }
	] as const;
</script>

<div class="sizes">
	{#each SIZES as size (size.id)}
		<button
			{role}
			aria-checked={current === size.id}
			aria-label={size.full}
			title={size.full}
			onclick={() => onpick(size.id)}
		>
			<size.icon size={16} />
			{size.name}
		</button>
	{/each}
</div>

<style>
	.sizes {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 4px;
	}
	button {
		display: grid;
		justify-items: center;
		gap: 3px;
		min-width: 50px;
		padding: 6px 5px;
		border-radius: 8px;
		color: var(--ink-soft);
		font-size: 12px;
	}
	button:hover,
	button:focus-visible {
		background: var(--hover);
	}
	button[aria-checked='true'] {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 550;
	}
	:global(:where([data-large])) {
		button {
			min-height: 48px;
		}
	}
</style>
