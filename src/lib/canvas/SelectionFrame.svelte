<script lang="ts">
	import Crop from '@lucide/svelte/icons/crop';
	import Copy from '@lucide/svelte/icons/copy';
	import Files from '@lucide/svelte/icons/files';
	import Sigma from '@lucide/svelte/icons/sigma';
	import Spline from '@lucide/svelte/icons/spline-pointer';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { settings } from '#lib/settings.svelte.ts';
	import { INK_COLORS } from '#lib/tools.svelte.ts';
	import { toScreen } from './camera.ts';
	import { inkOnDark } from './color.ts';
	import type { PageController } from './controller.svelte.ts';

	let { controller }: { controller: PageController } = $props();

	const frame = $derived(controller.selectionOnScreen);
	const loop = $derived(
		controller.lasso
			?.map((p) => toScreen(controller.camera, p))
			.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
			.join(' ')
	);
	const kinds = $derived(
		new Set([...controller.selection].map((id) => controller.scene.get(id)?.t))
	);
	let readingMath = $state(false);
	let barWidth = $state(0);
	const barLeft = $derived.by(() => {
		const middle = (frame?.x ?? 0) + (frame?.w ?? 0) / 2 - barWidth / 2;
		return Math.max(8, Math.min(controller.width - barWidth - 8, middle));
	});
	// Above the selection if there is room, below it otherwise, and always on screen.
	const barTop = $derived.by(() => {
		if (!frame) return 0;
		const top = frame.y > 60 ? frame.y - 50 : frame.y + frame.h + 14;
		return Math.max(8, Math.min(controller.height - 110, top));
	});
</script>

{#if loop}
	<svg class="loop" aria-hidden="true"><polygon points={loop} /></svg>
{/if}
{#if controller.eraser}
	<div class="eraser" style="left:{controller.eraser.x}px;top:{controller.eraser.y}px"></div>
{/if}
{#if frame}
	<div class="frame" style="left:{frame.x}px;top:{frame.y}px;width:{frame.w}px;height:{frame.h}px">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="handle"
			data-ui
			title="Drag to resize"
			onpointerdown={(e) => controller.startResize(e)}
		></div>
	</div>
	{#if !controller.shift}
		<div
			class="bar"
			data-ui
			role="toolbar"
			aria-label="Selection"
			bind:clientWidth={barWidth}
			style="top:{barTop}px;left:{barLeft}px"
		>
			{#if kinds.has('ink')}
				{#each INK_COLORS as color (color.hex)}
					<button
						class="swatch"
						title={color.name}
						aria-label="Color {color.name}"
						style="--color:{settings.dark ? inkOnDark(color.hex) : color.hex}"
						onclick={() => controller.recolorSelection(color.hex)}
					></button>
				{/each}
				<span class="rule"></span>
				{#if settings.get('ai.on')}
					<button
						title="Turn handwritten math into an equation"
						onclick={() => (readingMath = true)}
					>
						<Sigma size={17} /> Equation
					</button>
				{/if}
			{/if}
			{#if kinds.has('pdf') && controller.selection.size === 1}
				<button title="Select every page of this PDF" onclick={() => controller.selectWholePdf()}>
					<Files size={17} /> All pages
				</button>
			{/if}
			{#if controller.selectedImage}
				<button
					title="Crop (Enter)"
					onclick={() => controller.selectedImage && controller.startCrop(controller.selectedImage)}
				>
					<Crop size={17} /> Crop
				</button>
			{/if}
			{#if controller.selectedLine}
				<button
					title="Change the points of this line (Enter)"
					onclick={() => controller.selectedLine && controller.editPoints(controller.selectedLine)}
				>
					<Spline size={17} /> Points
				</button>
			{/if}
			<button title="Duplicate" aria-label="Duplicate" onclick={() => controller.duplicate()}>
				<Copy size={17} />
			</button>
			<button title="Delete" aria-label="Delete" onclick={() => controller.deleteSelection()}>
				<Trash size={17} />
			</button>
		</div>
	{/if}
{/if}
{#if readingMath}
	<div data-ui>
		{#await import('#lib/claude/HandMath.svelte') then { default: HandMath }}
			<HandMath {controller} onclose={() => (readingMath = false)} />
		{/await}
	</div>
{/if}

<style>
	.loop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	.loop polygon {
		fill: var(--accent-soft);
		stroke: var(--accent);
		stroke-width: 1.5;
		stroke-dasharray: 5 4;
	}
	.eraser {
		position: absolute;
		width: 18px;
		height: 18px;
		margin: -9px;
		border: 1.5px solid var(--ink-soft);
		border-radius: 50%;
		background: rgb(255 255 255 / 0.35);
		pointer-events: none;
	}
	.frame {
		position: absolute;
		border: 1.5px dashed var(--accent);
		border-radius: 2px;
		pointer-events: none;
	}
	.handle {
		position: absolute;
		right: -8px;
		bottom: -8px;
		width: 15px;
		height: 15px;
		border: 2px solid var(--accent);
		border-radius: 50%;
		background: var(--raised);
		pointer-events: auto;
		cursor: nwse-resize;
		touch-action: none;
	}
	.handle::after {
		content: '';
		position: absolute;
		inset: -10px;
	}
	.bar {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
	.bar button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 7px;
		border-radius: 6px;
		white-space: nowrap;
	}
	.bar button:hover {
		background: var(--hover);
	}
	.bar .swatch {
		width: 24px;
		padding: 0;
		justify-content: center;
	}
	.swatch::before {
		content: '';
		width: 15px;
		height: 15px;
		border-radius: 50%;
		background: var(--color);
		box-shadow: inset 0 0 0 1px rgb(128 128 128 / 0.35);
	}
	.rule {
		width: 1px;
		height: 18px;
		margin: 0 4px;
		background: var(--line);
	}
</style>
