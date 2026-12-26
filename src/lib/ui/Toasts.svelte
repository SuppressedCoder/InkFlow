<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { fadeOut, glide } from './motion.ts';
	import { toasts } from './toast.svelte.ts';
</script>

<div class="toasts" aria-live="polite">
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
		bottom: 78px;
		left: 50%;
		display: grid;
		justify-items: center;
		gap: 8px;
		width: max-content;
		max-width: calc(100% - 32px);
		pointer-events: none;
		transform: translateX(-50%);
	}
	.toast {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 8px 7px 14px;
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
		min-width: 24px;
		height: 24px;
		border-radius: 6px;
	}
	button:hover {
		background: rgb(128 128 128 / 0.35);
	}
	.action {
		padding: 0 9px;
		font-weight: 650;
	}
</style>
