<script lang="ts">
	import Crop from '@lucide/svelte/icons/crop';
	import CopyPlus from '@lucide/svelte/icons/copy-plus';
	import Scissors from '@lucide/svelte/icons/scissors';
	import Copy from '@lucide/svelte/icons/copy';
	import Files from '@lucide/svelte/icons/files';
	import Ruler from '@lucide/svelte/icons/ruler';
	import Sigma from '@lucide/svelte/icons/sigma';
	import Spline from '@lucide/svelte/icons/spline-pointer';
	import TextInitial from '@lucide/svelte/icons/text-initial';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { pressCopy } from '#lib/ui/clipboard.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { ownReader } from '#lib/claude/own-reader.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { INK_COLORS } from '#lib/tools.svelte.ts';
	import { placeBar } from './bar.ts';
	import { toScreen } from './camera.ts';
	import { inkOnDark } from './color.ts';
	import type { PageController, Side } from './controller.svelte.ts';
	import SizePanel from './SizePanel.svelte';
	import { inUnit } from './units.ts';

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
	let reading = $state<'text' | 'math' | null>(null);
	$effect(() => {
		if (kinds.has('ink')) ownReader.ask();
	});
	let sizing = $state(false);
	let barWidth = $state(0);
	let barHeight = $state(38);
	const barPlace = $derived.by(() => {
		if (!frame) return '';
		const { x, y } = placeBar(controller, frame, { w: barWidth, h: barHeight }, { centered: true });
		return `left:${x}px;top:${y}px;max-width:${controller.clear - 16}px`;
	});

	const CORNERS: Side[] = [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }];
	const SIDES: Side[] = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }];
	const pulls = $derived.by(() => {
		// With other tools a press here starts to draw.
		const tool = controller.effectiveTool;
		if (tool !== 'select' && tool !== 'lasso' && !controller.heldByButton) return [];
		// The other corners would move text whose height isn't known until it is laid out.
		if (!frame || kinds.has('text') || kinds.has('question')) return [];
		if (!controller.canStretch) return CORNERS;
		// On something small or thin, more handles would leave no place to take hold of it.
		return Math.min(frame.w, frame.h) < 44 ? CORNERS : [...CORNERS, ...SIDES];
	});
	const cursorOf = ({ x, y }: Side) =>
		x === 0 ? 'ns-resize' : y === 0 ? 'ew-resize' : x === y ? 'nwse-resize' : 'nesw-resize';
	/** The size to show while it changes. */
	const measured = $derived.by(() => {
		const { shift } = controller;
		const size = controller.selectionSize;
		if (!shift || !size || (shift.sx === 1 && shift.sy === 1)) return null;
		const unit = settings.get('ui.unit');
		const [w, h] = [inUnit(size.w * shift.sx, unit), inUnit(size.h * shift.sy, unit)];
		return kinds.has('text') ? `${w} ${unit}` : `${w} × ${h} ${unit}`;
	});
</script>

{#if loop}
	<svg class="loop" aria-hidden="true">
		{#if controller.looping}<polyline points={loop} />{:else}<polygon points={loop} />{/if}
	</svg>
{/if}
{#if controller.eraser}
	<div class="eraser" style="left:{controller.eraser.x}px;top:{controller.eraser.y}px"></div>
{/if}
{#if frame}
	<div class="frame" style="left:{frame.x}px;top:{frame.y}px;width:{frame.w}px;height:{frame.h}px">
		{#each pulls as side (`${side.x} ${side.y}`)}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class={['pull', { side: side.x === 0 || side.y === 0 }]}
				data-ui
				data-pull="{side.x} {side.y}"
				title={side.x && side.y ? 'Drag to change the size' : 'Drag to stretch'}
				style="left:{50 + side.x * 50}%;top:{50 + side.y * 50}%;cursor:{cursorOf(side)}"
				onpointerdown={(e) => controller.startResize(e, side)}
			></div>
		{/each}
		{#if measured}<output>{measured}</output>{/if}
		{#if !kinds.has('question')}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={['handle', { idle: ['pan', 'zoom'].includes(controller.effectiveTool), across: controller.oneText }]}
			data-ui
			title={controller.oneText ? 'Drag to change the width' : 'Drag to resize'}
			onpointerdown={(e) => controller.startResize(e)}
		></div>
		{/if}
	</div>
	{#if !controller.shift}
		<div
			class="bar"
			data-ui
			role="toolbar"
			aria-label="Selection"
			bind:clientWidth={barWidth}
			bind:clientHeight={barHeight}
			style={barPlace}
		>
			<!-- Where they don't all fit beside each other, whole groups go to another row. -->
			<div class="groups">
				{#if kinds.has('ink')}
					<div class="group">
						{#each INK_COLORS as color (color.hex)}
							<button
								class="swatch"
								title={color.name}
								aria-label="Color {color.name}"
								style="--color:{settings.dark ? inkOnDark(color.hex) : color.hex}"
								onclick={() => controller.recolorSelection(color.hex)}
							></button>
						{/each}
					</div>
				{/if}
				<div class="group">
					{#if kinds.has('ink') && (settings.get('ai.on') || ownReader.on)}
						<button title="Turn handwriting into typed text" onclick={() => (reading = 'text')}>
							<TextInitial size={17} /> Text
						</button>
					{/if}
					{#if kinds.has('ink') && settings.get('ai.on')}
						<button title="Turn handwritten math into an equation" onclick={() => (reading = 'math')}>
							<Sigma size={17} /> Equation
						</button>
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
							title="Change the points of this line (A)"
							onclick={() => controller.selectedLine && controller.editPoints(controller.selectedLine)}
						>
							<Spline size={17} /> Points
						</button>
					{/if}
					{#if !kinds.has('question')}
						<button
							title="Type an exact size, place, or line thickness"
							aria-expanded={sizing}
							onclick={() => (sizing = !sizing)}
						>
							<Ruler size={17} /> Size
						</button>
					{/if}
				</div>
				<div class="group">
					<button title="Cut" aria-label="Cut" onclick={() => attempt(pressCopy(controller, true))}>
						<Scissors size={17} />
					</button>
					<button title="Copy" aria-label="Copy" onclick={() => attempt(pressCopy(controller, false))}>
						<Copy size={17} />
					</button>
					<button title="Duplicate" aria-label="Duplicate" onclick={() => controller.duplicate()}>
						<CopyPlus size={17} />
					</button>
					<button title="Delete" aria-label="Delete" onclick={() => controller.deleteSelection()}>
						<Trash size={17} />
					</button>
				</div>
			</div>
			{#if sizing}<SizePanel {controller} hasText={kinds.has('text')} />{/if}
		</div>
	{/if}
{/if}
{#if reading === 'math'}
	<div data-ui>
		{#await import('#lib/claude/HandMath.svelte') then { default: HandMath }}
			<HandMath {controller} onclose={() => (reading = null)} />
		{/await}
	</div>
{:else if reading === 'text'}
	<div data-ui>
		{#await import('#lib/claude/HandText.svelte') then { default: HandText }}
			<HandText {controller} onclose={() => (reading = null)} />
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
	/* The trail of the lasso, which is closed by letting go. */
	.loop polyline {
		fill: none;
		stroke: var(--ink-soft);
		stroke-width: 1.75;
		stroke-dasharray: 6 5;
		stroke-linejoin: round;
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
		/* It is moved instead of painted again, which left parts of it behind when the page glided. */
		will-change: transform;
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
	.handle.across {
		cursor: ew-resize;
	}
	.handle::after {
		content: '';
		position: absolute;
		inset: -10px;
	}
	/* While the page is moved with Space, a press goes through to it. */
	.idle,
	.idle::after {
		pointer-events: none;
	}
	.pull {
		position: absolute;
		width: 11px;
		height: 11px;
		margin: -5.5px;
		border: 1.5px solid var(--accent);
		border-radius: 50%;
		background: var(--raised);
		pointer-events: auto;
		touch-action: none;
	}
	.pull.side {
		border-radius: 2px;
	}
	.pull::after {
		content: '';
		position: absolute;
		inset: -8px;
	}
	:global(:where([data-large])) {
		.handle::after,
		.pull::after {
			inset: -15px;
		}
	}
	output {
		position: absolute;
		top: calc(100% + 14px);
		left: 50%;
		padding: 2px 8px;
		border-radius: 6px;
		background: var(--accent);
		color: var(--on-accent);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		transform: translateX(-50%);
	}
	.bar {
		position: absolute;
		width: max-content;
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
	.groups {
		display: flex;
		flex-wrap: wrap;
		row-gap: 2px;
		overflow: clip;
	}
	.group {
		position: relative;
		display: flex;
		align-items: center;
		gap: 2px;
		margin-left: -9px;
		padding: 0 4px 0 13px;
	}
	/* A line between two groups. The one before the first in a row is out of sight. */
	.group::before {
		content: '';
		position: absolute;
		left: 8px;
		width: 1px;
		height: 18px;
		background: var(--line);
	}
	.group button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 7px;
		border-radius: 6px;
		white-space: nowrap;
	}
	.group button:is(:hover, [aria-expanded='true']) {
		background: var(--hover);
	}
	.group .swatch {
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
	:global(:where([data-large])) {
		.group button {
			height: 40px;
			padding: 0 10px;
		}
		.group .swatch {
			width: 32px;
			padding: 0;
		}
	}
</style>
