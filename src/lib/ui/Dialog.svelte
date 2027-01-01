<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { closedByPerson, dialogIn, dialogOut, showDialog } from './motion.ts';

	let {
		title,
		width = 480,
		onclose,
		children
	}: { title: string; width?: number; onclose: () => void; children: Snippet } = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	style="width:min({width}px, calc(100vw - 32px))"
	aria-label={title}
	{@attach showDialog}
	in:dialogIn
	out:dialogOut
	onclose={(e) => closedByPerson(e.currentTarget) && onclose()}
	onclick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
	onkeydown={(e) => e.stopPropagation()}
>
	<div class="inside">
		<header>
			<h2>{title}</h2>
			<button title="Close" aria-label="Close" onclick={onclose}><X size={18} /></button>
		</header>
		{@render children()}
	</div>
</dialog>

<style>
	dialog {
		max-height: min(680px, calc(100dvh - 48px));
		padding: 0;
		overflow: hidden auto;
		border: 0;
		border-radius: 16px;
		background: var(--raised);
		color: var(--ink);
		box-shadow: var(--shadow);
	}
	dialog::backdrop {
		background: rgb(20 23 30 / 0.35);
	}
	.inside {
		padding: 18px 20px 20px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 12px;
	}
	h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.01em;
	}
	header button {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		margin-right: -6px;
		border-radius: 8px;
	}
	:global(:where([data-large])) {
		header button {
			width: 44px;
			height: 44px;
		}
	}
	header button:hover {
		background: var(--hover);
	}
</style>
