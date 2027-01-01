<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Cards from '@lucide/svelte/icons/gallery-vertical-end';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import { settings } from '#lib/settings.svelte.ts';
	import { SIDE_NAMES, type Side } from './SidePanel.svelte';

	/** Opens the windows about the page. It stays where it is, so it also closes and changes them. */
	let {
		side,
		away = false,
		docked = false,
		width = $bindable(0),
		onpress
	}: {
		side: Side | null;
		away?: boolean;
		/** Whether it lies on the toolbar, in the row along the top of the window. */
		docked?: boolean;
		width?: number;
		onpress: (side: Side) => void;
	} = $props();

	const buttons = $derived(
		[
			{ id: 'claude' as const, icon: MessageCircle, title: 'Ask about this page (Ctrl+J)' },
			{ id: 'cards' as const, icon: Cards, title: 'Flashcards for this page (Ctrl+Shift+K)' },
			{ id: 'quizzes' as const, icon: CircleCheck, title: 'Quizzes on this page' },
			{ id: 'practice' as const, icon: ListChecks, title: 'Questions like on an AP exam' }
		].filter(({ id }) => id === 'cards' || settings.get('ai.on'))
	);
</script>

<div bind:clientWidth={width} class={['sides', { away, docked }]} role="toolbar" aria-label="Study this page">
	{#each buttons as { id, icon: Icon, title } (id)}
		<button
			{title}
			aria-label={SIDE_NAMES[id]}
			aria-expanded={side === id}
			onclick={() => onpress(id)}
		>
			<Icon size={18} /> <span>{SIDE_NAMES[id]}</span>
		</button>
	{/each}
</div>

<style>
	/* The same make as the drawing toolbar. */
	.sides {
		position: absolute;
		z-index: 16;
		top: 10px;
		right: 12px;
		display: flex;
		gap: 2px;
		padding: 4px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
	}
	button {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 34px;
		padding: 0 11px 0 9px;
		border-radius: 10px;
		color: var(--ink-soft);
		font-weight: 500;
	}
	button:hover {
		background: var(--hover);
		color: var(--ink);
	}
	button[aria-expanded='true'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	:global(:where([data-large])) {
		button {
			height: 44px;
		}
	}
	.docked {
		top: calc(var(--dock-row) / 2);
		background: none;
		box-shadow: none;
		transform: translateY(-50%);
	}
	/* Along the top of a phone: pictures only, so every button fits a finger. */
	@container (max-width: 560px) {
		.sides {
			top: 4px;
			right: 4px;
			gap: 0;
			padding: 0;
			background: none;
			box-shadow: none;
		}
		button {
			justify-content: center;
			width: 44px;
			height: 44px;
			padding: 0;
		}
		span,
		.away {
			display: none;
		}
	}
</style>
