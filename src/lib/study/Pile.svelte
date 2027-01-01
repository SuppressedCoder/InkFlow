<script lang="ts">
	import Answer from '#lib/claude/Answer.svelte';
	import type { Card } from '#lib/ipc.ts';
	import CardNotebook from './CardNotebook.svelte';

	/** The cards for today as a pile, with the next one on top. Its place is empty once it is done. */
	let { top, count, onpress }: { top: Card | null; count: number; onpress: () => void } = $props();
</script>

<!-- The button beside it does the same, so this is not one more stop for the keyboard. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class={['pile', { gone: !top }]} aria-hidden="true" onclick={() => top && onpress()}>
	{#if top}
		{#if count > 2}<div class="card third"></div>{/if}
		{#if count > 1}<div class="card second"></div>{/if}
		<div class="card top" style="view-transition-name:card-{top.id}">
			<div class="text"><Answer text={top.front} /></div>
			<CardNotebook card={top} />
		</div>
	{/if}
</div>

<style>
	.pile {
		position: relative;
		width: min(336px, 100% - 20px);
		margin: 0 auto;
		aspect-ratio: 8 / 5;
		cursor: pointer;
	}
	.pile.gone {
		border: 1.5px dashed color-mix(in srgb, var(--ink-faint) 45%, transparent);
		border-radius: 16px;
		cursor: auto;
	}
	/* Like the cards that are studied. */
	.card {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		padding: 18px 20px 12px;
		border-radius: 16px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transition: translate 160ms var(--ease);
		animation: lay 280ms var(--ease) 90ms backwards;
	}
	/* Picked up, it is the card that is studied, and no longer here. */
	:global(body:has(.stage)) .top {
		view-transition-name: none !important;
	}
	.second {
		rotate: -2.5deg;
		animation-delay: 45ms;
	}
	.third {
		rotate: 2.2deg;
		translate: 3px 5px;
		animation-delay: 0s;
	}
	@keyframes lay {
		from {
			opacity: 0;
			transform: translateY(-20px) rotate(3deg) scale(1.04);
		}
	}
	@media (hover: hover) {
		.pile:hover .top {
			translate: 0 -5px;
		}
	}
	.pile:active .top {
		translate: 0 -2px;
	}
	.text {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		align-content: safe center;
		font-size: 17px;
		line-height: 1.4;
		text-align: center;
	}
	.text :global(*) {
		cursor: inherit;
		user-select: none;
	}
</style>
