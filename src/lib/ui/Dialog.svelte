<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { closedByPerson, dialogIn, dialogOut, showDialog } from './motion.ts';

	let {
		title,
		width = 480,
		side,
		onclose,
		children
	}: {
		title: string;
		width?: number;
		/** A list of what the dialog can show, and the name of what it does. In a narrow window the list is above. */
		side?: { list: Snippet; shown: string };
		onclose: () => void;
		children: Snippet;
	} = $props();

	function show(dialog: HTMLDialogElement) {
		showDialog(dialog);
		// Without a field that asks for the focus, the browser picks "Close" and draws a ring around it.
		if (!(document.activeElement as HTMLElement | null)?.autofocus) dialog.focus();
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<dialog
	class={{ split: side }}
	style="width:min({width}px, calc(100vw - 32px))"
	aria-label={title}
	tabindex="-1"
	{@attach show}
	in:dialogIn
	out:dialogOut
	onclose={(e) => closedByPerson(e.currentTarget) && onclose()}
	onclick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
	onkeydown={(e) => e.stopPropagation()}
>
	<div class="inside">
		<h2>{title}</h2>
		<button class="close" title="Close" aria-label="Close" onclick={onclose}><X size={18} /></button>
		{#if side}
			<h3>{side.shown}</h3>
			<div class="side">{@render side.list()}</div>
		{/if}
		<div class="body">{@render children()}</div>
	</div>
</dialog>

<style>
	dialog {
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: 16px;
		outline: none;
		background: var(--raised);
		color: var(--ink);
		box-shadow: var(--shadow);
	}
	dialog::backdrop {
		background: rgb(20 23 30 / 0.35);
	}
	.inside {
		display: grid;
		grid-template: 60px minmax(0, 1fr) / 1fr auto;
		max-height: min(680px, calc(100dvh - 48px));
	}
	h2,
	h3 {
		align-self: center;
		margin: 0;
		padding-left: 20px;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.01em;
	}
	.close {
		display: grid;
		align-self: center;
		place-items: center;
		width: 36px;
		height: 36px;
		margin-right: 12px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	:global(:where([data-large])) .close {
		width: 44px;
		height: 44px;
		margin-right: 8px;
	}
	.close:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.body {
		grid-column: 1 / -1;
		padding: 0 20px 20px;
		overflow: hidden auto;
	}

	/* The list is part of the frame, like the sidebar, and what it shows lies in it like a page. */
	.split .inside {
		grid-template: 60px minmax(0, 1fr) / 196px 1fr auto;
		height: min(600px, calc(100dvh - 48px));
		background: linear-gradient(90deg, var(--frame) 196px, transparent 196px);
	}
	.split .close {
		grid-area: 1 / 3;
	}
	.split h3 {
		grid-area: 1 / 2;
		padding-left: 28px;
	}
	.split .body {
		grid-column: 2 / -1;
		padding: 2px 28px 28px;
	}
	@media (max-width: 640px) {
		.split .inside {
			grid-template: 60px 44px minmax(0, 1fr) / 1fr auto;
			background: linear-gradient(var(--frame) 104px, transparent 104px);
		}
		.split .close {
			grid-area: 1 / 2;
		}
		.split h3 {
			display: none;
		}
		.split :is(.side, .body) {
			grid-column: 1 / -1;
		}
		.split .body {
			padding: 18px 20px 24px;
		}
	}
</style>
