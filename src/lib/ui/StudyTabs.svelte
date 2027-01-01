<script lang="ts">
	import Cards from '@lucide/svelte/icons/gallery-vertical-end';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import { settings } from '#lib/settings.svelte.ts';
	import { SIDE_NAMES, type Side } from './SidePanel.svelte';

	/**
	 * Tabs on the right edge of the page, like the ones that stand out of a notebook. Each opens its
	 * window in the drawer beside them. They never move, so they also change and close it.
	 */
	let {
		side,
		away = false,
		rests,
		onpress
	}: {
		side: Side | null;
		away?: boolean;
		/** Whether a touch is the hand that writes, which often lies right here. */
		rests: () => boolean;
		onpress: (side: Side) => void;
	} = $props();

	const tabs = $derived(
		[
			{ id: 'claude' as const, icon: MessageCircle, title: 'Ask about this page (Ctrl+J)' },
			{ id: 'cards' as const, icon: Cards, title: 'Flashcards for this page (Ctrl+Shift+K)' },
			{ id: 'quizzes' as const, icon: ListChecks, title: 'Quizzes on this page' },
			{ id: 'practice' as const, icon: NotebookPen, title: 'Questions like on an AP exam' }
		].filter(({ id }) => id === 'cards' || settings.get('ai.on'))
	);

	let hand = false;
</script>

<div
	class={['tabs', { away }]}
	role="toolbar"
	aria-label="Study this page"
	aria-orientation="vertical"
	tabindex="-1"
	onpointerdown={(e) => (hand = e.pointerType === 'touch' && rests())}
>
	{#each tabs as { id, icon: Icon, title } (id)}
		<button
			{title}
			aria-label={SIDE_NAMES[id]}
			aria-expanded={side === id}
			onclick={() => hand || onpress(id)}
		>
			<Icon size={18} /> <span>{SIDE_NAMES[id]}</span>
		</button>
	{/each}
</div>

<style>
	.tabs {
		z-index: 16;
		display: flex;
		grid-area: 2 / 2;
		flex-direction: column;
		gap: 6px;
		width: var(--strip);
		padding-top: 18px;
		border-left: 1px solid var(--line);
		background: var(--frame);
	}
	button {
		display: flex;
		align-items: center;
		gap: 9px;
		width: calc(100% - 6px);
		padding: 14px 0;
		border: 1px solid var(--line);
		border-left: 0;
		border-radius: 0 12px 12px 0;
		background: color-mix(in srgb, var(--raised) 40%, var(--frame));
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 550;
		writing-mode: vertical-rl;
	}
	button:hover {
		background: color-mix(in srgb, var(--raised) 75%, var(--frame));
		color: var(--ink);
	}
	/* The open one is made of the same sheet as its window. */
	button[aria-expanded='true'] {
		width: calc(100% - 2px);
		margin-left: -1px;
		background: var(--raised);
		color: var(--accent);
	}
	@media (max-height: 620px) {
		button {
			padding: 12px 0;
		}
		span {
			display: none;
		}
	}
	/* Along the top of a phone. */
	@container (max-width: 560px) {
		.tabs {
			grid-area: 1 / 1 / 2 / -1;
			flex-direction: row;
			justify-self: end;
			gap: 0;
			width: auto;
			padding: 4px;
			border: 0;
			background: none;
		}
		button {
			justify-content: center;
			width: 44px !important;
			height: 44px;
			margin: 0 !important;
			padding: 0;
			border: 0;
			border-radius: 10px;
			background: none;
		}
		button[aria-expanded='true'] {
			background: var(--accent-soft);
		}
		span,
		.away {
			display: none;
		}
	}
</style>
