<script lang="ts" module>
	export type Side = 'claude' | 'cards' | 'quizzes' | 'practice';

	export const SIDE_NAMES: Record<Side, string> = {
		claude: 'Ask Claude',
		cards: 'Flashcards',
		quizzes: 'Quizzes',
		practice: 'Practice'
	};
</script>

<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';

	/** One of the windows in the drawer: its name, its buttons, and what is in it. */
	let {
		name,
		onclose,
		actions,
		children
	}: { name: Side; onclose: () => void; actions?: Snippet; children: Snippet } = $props();
</script>

<header>
	<h2>{SIDE_NAMES[name]}</h2>
	{@render actions?.()}
	<button class="icon" title="Close" aria-label="Close {SIDE_NAMES[name]}" onclick={onclose}>
		<X size={18} />
	</button>
</header>
{@render children()}

<style>
	header {
		display: flex;
		flex: none;
		align-items: center;
		gap: 4px;
		padding: 10px 8px 6px 16px;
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
