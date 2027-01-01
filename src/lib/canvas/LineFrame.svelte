<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { tools } from '#lib/tools.svelte.ts';
	import { toScreen } from './camera.ts';
	import type { PageController } from './controller.svelte.ts';

	/** The points of an open line, and the bar below it, for the Curve and the Pen tool. */
	let { controller }: { controller: PageController } = $props();

	const curve = $derived(controller.curve);
	const { pen } = $derived(controller);
	const path = $derived(pen.path);
	const onScreen = (p: { x: number; y: number }) => toScreen(controller.camera, p);
	const hint = $derived.by(() => {
		if (tools.current === 'path') {
			if (!path) return 'Click for a corner. Press and drag for a curve.';
			if (!path.growing) return 'Drag points and handles, or click the line to add a point.';
			if (path.anchors.length < 2) return 'Click or drag to add the next point.';
			return 'Click the last point to finish, or the first to close the shape.';
		}
		if (!curve) return 'Click to place points. The curve runs smoothly through them.';
		if (curve.id) return 'Drag a point, or click the curve to add one.';
		if (curve.knots.length < 3) return 'Click to add points.';
		return 'Click the last point to finish, or the first to close the shape.';
	});
</script>

{#if curve}
	<svg aria-hidden="true">
		{#each curve.knots as knot, i (i)}
			{const at = $derived(onScreen(knot))}
			<circle class={{ active: i === curve.active }} cx={at.x} cy={at.y} r="5" data-knot={i} />
		{/each}
	</svg>
{:else if path}
	<svg aria-hidden="true">
		{#each pen.handles as { index, side, at } (`${index} ${side}`)}
			{const from = $derived(onScreen(path.anchors[index]!))}
			{const to = $derived(onScreen(at))}
			<line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
			<circle class="handle" cx={to.x} cy={to.y} r="4" data-handle={side} />
		{/each}
		{#each path.anchors as anchor, i (i)}
			{const at = $derived(onScreen(anchor))}
			<rect
				class={{ active: i === path.active }}
				x={at.x - 4.5}
				y={at.y - 4.5}
				width="9"
				height="9"
				data-anchor={i}
			/>
		{/each}
	</svg>
{/if}
<div
	class="bar"
	role="toolbar"
	aria-label="Curve"
	style="bottom:{controller.covered.bottom}px;left:{controller.clear / 2}px;max-width:{controller.clear - 16}px"
>
	<div class="kinds" data-ui>
		<button
			aria-pressed={tools.current === 'curve'}
			title="The line bends by itself (Shift+~)"
			onclick={() => tools.pickLine('curve')}
		>
			Auto curve
		</button>
		<button
			aria-pressed={tools.current === 'path'}
			title="Points with handles, as in Illustrator (P)"
			onclick={() => tools.pickLine('path')}
		>
			Pen
		</button>
	</div>
	<span>{hint}</span>
	{#if path && pen.smooth !== null}
		<button data-ui title="Alt+click a point does this too" onclick={() => pen.toggleCorner()}>
			{pen.smooth ? 'Make corner' : 'Make smooth'}
		</button>
		{#if pen.canContinue}
			<button data-ui title="Add points after this one" onclick={() => pen.continue()}>
				Continue
			</button>
		{/if}
		<button data-ui title="Remove this point (Backspace)" onclick={() => controller.removeAnchor()}>
			Remove point
		</button>
	{:else if curve && curve.active >= 0}
		<button data-ui title="Remove this point (Backspace)" onclick={() => controller.removeKnot()}>
			Remove point
		</button>
	{/if}
	{#if curve || path}
		<button
			data-ui
			class="done"
			title="Finish (Enter)"
			onclick={() => (path ? controller.finishPath() : controller.finishCurve())}
		>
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
	rect {
		fill: var(--raised);
		stroke: var(--accent);
		stroke-width: 1.5;
	}
	circle.handle {
		fill: var(--accent);
		stroke: var(--raised);
		stroke-width: 1;
	}
	line {
		stroke: var(--accent);
		stroke-width: 1;
	}
	:is(circle, rect).active {
		fill: var(--accent);
	}
	.bar {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 2px;
		width: max-content;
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
	.kinds {
		display: flex;
		flex: none;
		gap: 2px;
		padding: 2px;
		border-radius: 8px;
		background: var(--hover);
		pointer-events: auto;
	}
	.kinds button {
		height: 26px;
	}
	:global(:where([data-large])) {
		button {
			height: 44px;
		}
		.kinds button {
			height: 40px;
		}
	}
	.kinds [aria-pressed='true'] {
		background: var(--raised);
		box-shadow: var(--shadow);
		font-weight: 550;
	}
	button:hover {
		background: var(--hover);
	}
	.done {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
	.done:hover {
		background: var(--accent-over);
	}
	/* With little room, the hint goes above the buttons. */
	@container (max-width: 900px) {
		.bar {
			flex-wrap: wrap;
			justify-content: center;
		}
		span {
			order: -1;
			flex: 1 0 100%;
			text-align: center;
		}
	}
</style>
