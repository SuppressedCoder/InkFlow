<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { fadeIn, fadeOut } from '#lib/ui/motion.ts';

	/** A full window for studying: a bar on top, and nothing else around the work. */
	let {
		label,
		done,
		total,
		left,
		onclose,
		onkey,
		actions,
		children
	}: {
		label: string;
		done: number;
		total: number;
		/** Says how much is left. */
		left: string;
		onclose: () => void;
		/** Gets every key pressed outside a text field. Returns false for one it has no use for. */
		onkey: (e: KeyboardEvent) => boolean;
		actions?: Snippet;
		children: Snippet;
	} = $props();

	function keydown(e: KeyboardEvent) {
		e.stopPropagation();
		const target = e.target as Element;
		if (target.matches('textarea, input')) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === 'Escape') onclose();
		// Space on a focused button should press that button.
		else if ((e.key === ' ' || e.key === 'Enter') && target.closest('button')) return;
		else if (!onkey(e)) return;
		e.preventDefault();
	}
	/** Keeps keys working after the button that was pressed is gone or can't be pressed again. */
	function keepFocus(stage: HTMLElement) {
		stage.focus();
		const observer = new MutationObserver(() => {
			const { activeElement } = document;
			if (activeElement === document.body || activeElement?.matches(':disabled')) stage.focus();
		});
		observer.observe(stage, { childList: true, subtree: true, attributeFilter: ['disabled'] });
		return () => observer.disconnect();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="stage"
	role="dialog"
	aria-label={label}
	aria-modal="true"
	tabindex="-1"
	in:fadeIn|global
	out:fadeOut|global
	{@attach keepFocus}
	onkeydown={keydown}
>
	<header>
		<button class="icon" title="Stop (Esc)" aria-label="Stop studying" onclick={onclose}>
			<X size={19} />
		</button>
		<div
			class="progress"
			role="progressbar"
			aria-label="Done"
			aria-valuenow={done}
			aria-valuemax={total}
		>
			<div style="scale:{done / Math.max(1, total)} 1"></div>
		</div>
		<span class="left">{left}</span>
		{@render actions?.()}
	</header>
	{@render children()}
</div>

<style>
	.stage {
		position: fixed;
		z-index: 40;
		inset: 0;
		display: flex;
		flex-direction: column;
		outline: none;
		background: var(--frame);
	}
	:global(:where([data-large])) {
		.stage :global(.icon) {
			width: 44px;
			height: 44px;
		}
	}
	header {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 16px;
	}
	.stage :global(.icon) {
		display: grid;
		flex: none;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 9px;
		color: var(--ink-soft);
	}
	.stage :global(.icon:hover:not(:disabled)) {
		background: var(--hover);
		color: var(--ink);
	}
	.stage :global(.icon:disabled) {
		opacity: 0.35;
	}
	.progress {
		flex: 1;
		height: 5px;
		overflow: hidden;
		border-radius: 3px;
		background: var(--pressed);
	}
	.progress div {
		height: 100%;
		border-radius: 3px;
		background: var(--accent);
		transform-origin: left;
		transition: scale 200ms var(--ease);
	}
	.left {
		min-width: 52px;
		color: var(--ink-soft);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.stage :global(.big) {
		height: 48px;
		padding: 0 28px;
		border-radius: 13px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 15px;
		font-weight: 600;
	}
	.stage :global(.big.quiet) {
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line);
		color: var(--ink);
	}
	.stage :global(.big:disabled) {
		opacity: 0.45;
	}
	.stage :global(.big:active:not(:disabled)) {
		scale: 0.98;
	}
	.stage :global(.end) {
		display: grid;
		flex: 1;
		align-content: safe center;
		justify-items: center;
		padding: 0 24px 60px;
		overflow: hidden auto;
		text-align: center;
		animation: rise-in 260ms var(--ease);
	}
	.stage :global(.end h2) {
		margin: 0;
		font-size: 24px;
		letter-spacing: -0.015em;
	}
	.stage :global(.end > p) {
		margin: 6px 0 22px;
		color: var(--ink-soft);
	}
</style>
