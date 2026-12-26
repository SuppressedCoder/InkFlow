<script lang="ts" module>
	export type Side = 'claude' | 'cards' | 'quizzes' | 'practice';

	/** Whether a panel is on screen already, so that changing tabs doesn't slide in another. */
	const shown = { now: false };
</script>

<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import { slideIn, slideOut } from './motion.ts';

	let {
		side = $bindable(),
		actions,
		children
	}: { side: Side | null; actions?: Snippet; children: Snippet } = $props();

	const tabs = $derived<{ id: Side; name: string }[]>([
		...(settings.get('ai.on') ? [{ id: 'claude' as const, name: 'Ask Claude' }] : []),
		{ id: 'cards', name: 'Flashcards' },
		...(settings.get('ai.on') 
			? [
					{ id: 'quizzes' as const, name: 'Quizzes' },
					{ id: 'practice' as const, name: 'Practice' }
				]
			: [])
	]);
	const title = $derived(tabs.find((t) => t.id === side)?.name ?? '');

	let resizing: { x: number; w: number } | null = null;
	// svelte-ignore state_referenced_locally
	let width = $state(settings.get('ui.claudeWidth'));
</script>

<aside
	class="panel"
	aria-label={title}
	style="width:{width}px"
	in:slideIn|global={{ edge: 'right', skip: shown.now }}
	onintrostart={() => (shown.now = true)}
	out:slideOut|global={{ edge: 'right', skip: side !== null }}
	onoutrostart={() => (shown.now = side !== null)}
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="edge"
		onpointerdown={(e) => {
			resizing = { x: e.clientX, w: width };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={(e) => {
			if (resizing) width = Math.max(300, Math.min(720, resizing.w + resizing.x - e.clientX));
		}}
		onpointerup={() => {
			resizing = null;
			settings.set('ui.claudeWidth', width);
		}}
	></div>
	<header>
		<div role="tablist">
			{#each tabs as tab (tab.id)}
				<button role="tab" aria-selected={tab.id === side} onclick={() => (side = tab.id)}
					>{tab.name}</button
				>
			{/each}
		</div>
		{@render actions?.()}
		<button class="icon" title="Close" aria-label="Close {title}" onclick={() => (side = null)}>
			<X size={18} />
		</button>
	</header>
	{@render children()}
</aside>

<style>
	.panel {
		position: relative;
		display: flex;
		flex: none;
		flex-direction: column;
		max-width: 60vw;
		border-left: 1px solid var(--line);
		background: var(--rail);
	}
	/* On its way out, over the page. */
	.panel:global([inert]) {
		position: absolute;
		z-index: 15;
		inset-block: 0;
		right: 0;
	}
	@media (max-width: 600px) {
		.panel {
			position: absolute;
			z-index: 15;
			inset: 0;
			width: auto !important;
			max-width: none;
			border: 0;
		}
		.edge {
			display: none;
		}
	}
	.edge {
		position: absolute;
		z-index: 2;
		inset: 0 auto 0 -4px;
		width: 8px;
		cursor: ew-resize;
		touch-action: none;
	}
	header {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 10px 6px 8px;
	}
	[role='tablist'] {
		display: flex;
		flex: 1;
		min-width: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}
	[role='tab'] {
		flex: none;
		height: 32px;
		padding: 0 6px;
		border-radius: 8px;
		color: var(--ink-soft);
		font-size: 14px;
		font-weight: 550;
	}
	[role='tab']:hover {
		color: var(--ink);
	}
	[role='tab'][aria-selected='true'] {
		color: var(--ink);
		font-weight: 650;
	}
	header :global(.icon) {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	@media (pointer: coarse) {
		[role='tab'],
		header :global(.icon) {
			height: 40px;
		}
		header :global(.icon) {
			width: 40px;
		}
	}
	header :global(.icon:hover:not(:disabled)) {
		background: var(--hover);
		color: var(--ink);
	}
	header :global(.icon:disabled) {
		opacity: 0.4;
	}
</style>
