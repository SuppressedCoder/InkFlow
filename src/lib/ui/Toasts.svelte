<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { fadeOut, glide } from './motion.ts';
	import { toasts } from './toast.svelte.ts';

	/** In pixels: what is beside the page on its left, and what to leave free below. */
	let { left = 0, bottom = 24 }: { left?: number; bottom?: number } = $props();
</script>

<div class="toasts" aria-live="polite" style="left:{left}px;bottom:{bottom}px">
	{#each toasts.list as toast (toast.id)}
		<div
			class={['toast', toast.kind]}
			role={toast.kind === 'error' ? 'alert' : 'status'}
			out:fadeOut
			animate:glide
		>
			<span>{toast.text}</span>
			{#if toast.action}
				<button
					class="action"
					onclick={() => {
						toast.action?.run();
						toasts.dismiss(toast.id);
					}}>{toast.action.label}</button
				>
			{/if}
			<button aria-label="Dismiss" title="Dismiss" onclick={() => toasts.dismiss(toast.id)}>
				<X size={15} />
			</button>
		</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		z-index: 60;
		right: 0;
		display: grid;
		justify-items: center;
		gap: 8px;
		padding: 0 16px;
		pointer-events: none;
	}
	.toast {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 38px;
		padding: 4px 5px 4px 14px;
		border-radius: 10px;
		background: var(--ink);
		color: var(--paper);
		box-shadow: var(--shadow);
		pointer-events: auto;
		animation: rise-in 180ms var(--ease);
	}
	.toast.error {
		background: var(--danger);
	}
	button {
		display: grid;
		place-items: center;
		min-width: var(--press-inner);
		height: var(--press-inner);
		border-radius: 7px;
	}
	button:hover {
		background: rgb(128 128 128 / 0.35);
	}
	.action {
		padding: 0 10px;
		font-weight: 650;
	}
</style>
