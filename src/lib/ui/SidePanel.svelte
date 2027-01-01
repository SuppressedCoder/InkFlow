<script lang="ts" module>
	export type Side = 'claude' | 'cards' | 'quizzes' | 'practice';

	export const SIDE_NAMES: Record<Side, string> = {
		claude: 'Ask Claude',
		cards: 'Flashcards',
		quizzes: 'Quizzes',
		practice: 'Practice'
	};

	/** Whether a window is open already, so that changing to another one doesn't move. */
	const shown = { now: false };
</script>

<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import { dropIn, dropOut } from './motion.ts';

	let {
		side = $bindable(),
		actions,
		children
	}: { side: Side | null; actions?: Snippet; children: Snippet } = $props();

	// The name stays while the window leaves.
	// svelte-ignore state_referenced_locally
	const title = SIDE_NAMES[side!];

	let resizing: { x: number; w: number } | null = null;
	// svelte-ignore state_referenced_locally
	let width = $state(settings.get('ui.claudeWidth'));
</script>

<aside
	class="panel"
	aria-label={title}
	style="width:{width}px"
	in:dropIn|global={{ skip: shown.now }}
	onintrostart={() => (shown.now = true)}
	out:dropOut|global={{ skip: side !== null }}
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
			if (resizing) width = Math.max(320, Math.min(720, resizing.w + resizing.x - e.clientX));
		}}
		onpointerup={() => {
			resizing = null;
			settings.set('ui.claudeWidth', width);
		}}
	></div>
	<header>
		<h2>{title}</h2>
		{@render actions?.()}
		<button class="icon" title="Close" aria-label="Close {title}" onclick={() => (side = null)}>
			<X size={18} />
		</button>
	</header>
	{@render children()}
</aside>

<style>
	/* Over the page and not beside it, so that nothing on the page moves when this opens. */
	.panel {
		position: absolute;
		z-index: 15;
		top: var(--window-top, 64px);
		right: 12px;
		display: flex;
		flex-direction: column;
		max-width: calc(100% - 24px);
		/* As tall as what is in it, until it runs out of room. */
		max-height: calc(100% - var(--window-top, 64px) - var(--window-bottom, 12px));
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform-origin: 100% 0;
	}
	/* On a phone it fills the page below the buttons along the top. */
	@container (max-width: 560px) {
		.panel {
			inset: 52px 0 0;
			width: auto !important;
			max-width: none;
			max-height: none;
			border-radius: 16px 16px 0 0;
		}
		.edge {
			display: none;
		}
	}
	.edge {
		position: absolute;
		z-index: 2;
		inset: 14px auto 14px -4px;
		width: 8px;
		cursor: ew-resize;
		touch-action: none;
	}
	header {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 8px 8px 4px 16px;
	}
	h2 {
		flex: 1;
		margin: 0;
		font-size: 15px;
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
	:global(:where([data-large])) {
		header :global(.icon) {
			width: 40px;
			height: 40px;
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
