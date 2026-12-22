<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { toScreen } from './camera.ts';
	import type { PageController } from './controller.svelte.ts';

	let { controller }: { controller: PageController } = $props();

	const curve = $derived(controller.curve);
	const hint = $derived.by(() => {
		if (!curve) return 'Click to place points. The curve runs smoothly through them.';
		if (curve.id) return 'Drag a point, or click the curve to add one.';
		if (curve.knots.length < 3) return 'Click to add points.';
		return 'Click the last point to finish, or the first to close the shape.';
	});
</script>

{#if curve}
	<svg aria-hidden="true">
		{#each curve.knots as knot, i (i)}
			{const at = $derived(toScreen(controller.camera, knot))}
			<circle class={{ active: i === curve.active }} cx={at.x} cy={at.y} r="5" data-knot={i} />
		{/each}
	</svg>
{/if}
<div class="bar" role="toolbar" aria-label="Curve">
	<span>{hint}</span>
	{#if curve}
		<button data-ui title="Remove this point (Backspace)" onclick={() => controller.removeKnot()}>
			Remove point
		</button>
		<button data-ui class="done" title="Finish (Enter)" onclick={() => controller.finishCurve()}>
			<Check size={16} /> Done
		</button>
	{/if}
</div>

<style>
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	circle {
		fill: var(--raised);
		stroke: var(--accent);
		stroke-width: 2;
	}
	circle.active {
		fill: var(--accent);
	}
	.bar {
		position: absolute;
		bottom: 88px;
		left: 50%;
		display: flex;
		align-items: center;
		gap: 2px;
		width: max-content;
		max-width: calc(100% - 16px);
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		color: var(--ink-soft);
		transform: translateX(-50%);
		pointer-events: none;
	}
	span {
		padding: 5px 10px;
	}
	button {
		display: flex;
		flex: none;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 11px;
		border-radius: 6px;
		color: var(--ink);
		pointer-events: auto;
	}
	button:hover {
		background: var(--hover);
	}
	.done {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
</style>
