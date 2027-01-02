<script lang="ts">
	import Cards from '@lucide/svelte/icons/gallery-vertical-end';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import { settings } from '#lib/settings.svelte.ts';
	import { SIDE_NAMES, type Side } from './SidePanel.svelte';

	/**
	 * What helps to study the page, in the top right corner. Each icon opens its window in the drawer
	 * below. They never move, so they also change and close it.
	 */
	let {
		side,
		rests,
		onpress
	}: {
		side: Side | null;
		/** Whether a touch is the hand that writes. */
		rests: () => boolean;
		onpress: (side: Side) => void;
	} = $props();

	const studies = $derived(
		[
			{ id: 'claude' as const, icon: MessageCircle, title: 'Ask Claude about this page (Ctrl+J)' },
			{ id: 'cards' as const, icon: Cards, title: 'Flashcards for this page (Ctrl+Shift+K)' },
			{ id: 'quizzes' as const, icon: ListChecks, title: 'Quizzes on this page' },
			{ id: 'practice' as const, icon: NotebookPen, title: 'Practice with questions like on an AP exam' }
		].filter(({ id }) => id === 'cards' || settings.get('ai.on'))
	);

	let hand = false;
</script>

<div
	class="studies"
	role="toolbar"
	aria-label="Study this page"
	tabindex="-1"
	onpointerdown={(e) => (hand = e.pointerType === 'touch' && rests())}
>
	{#each studies as { id, icon: Icon, title } (id)}
		<button
			{title}
			aria-label={SIDE_NAMES[id]}
			aria-expanded={side === id}
			onclick={() => hand || onpress(id)}
		>
			<Icon size={20} />
		</button>
	{/each}
</div>

<style>
	.studies {
		display: flex;
		align-self: stretch;
		gap: 1px;
	}
	button {
		position: relative;
		/* In front of the edge of the page, which the open one reaches over. */
		z-index: 2;
		display: grid;
		flex: none;
		place-items: center;
		width: var(--wide);
		border-radius: 14px;
		color: var(--ink-soft);
		/* Its button is as tall as the row, at the edge of the window. */
		outline-offset: -4px;
	}
	button::before {
		content: '';
		position: absolute;
		z-index: -1;
		inset: calc((100% - var(--tool)) / 2) 0;
		border-radius: 10px;
	}
	button:hover {
		color: var(--ink);
	}
	button:hover::before {
		background: var(--hover);
	}
	/* The open one is a tab on its window, made of the same sheet. */
	button[aria-expanded='true'] {
		color: var(--accent);
	}
	button[aria-expanded='true']::before {
		bottom: 0;
		border: 1px solid var(--line);
		border-bottom: 0;
		border-radius: 11px 11px 0 0;
		background: var(--raised);
	}
</style>
