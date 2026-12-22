<script lang="ts">
	import Eraser from '@lucide/svelte/icons/eraser';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import Lasso from '@lucide/svelte/icons/lasso';
	import MousePointer from '@lucide/svelte/icons/mouse-pointer-2';
	import PenTool from '@lucide/svelte/icons/pen-tool';
	import Plus from '@lucide/svelte/icons/plus';
	import Redo from '@lucide/svelte/icons/redo-2';
	import Spline from '@lucide/svelte/icons/spline';
	import Table from '@lucide/svelte/icons/table';
	import Trash from '@lucide/svelte/icons/trash-2';
	import Type from '@lucide/svelte/icons/type';
	import Undo from '@lucide/svelte/icons/undo-2';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { inkOnDark } from '#lib/canvas/color.ts';
	import { settings, type PenPreset } from '#lib/settings.svelte.ts';
	import { INK_COLORS, INK_WIDTHS, tools } from '#lib/tools.svelte.ts';
	import TablePicker from './TablePicker.svelte';

	let { controller, oninsert }: { controller: PageController | null; oninsert: () => void } =
		$props();

	let pickingTable = $state(false);
	let editingPen = $state<number | null>(null);
	const KEYS = { pen: 'B', pencil: 'N', highlighter: 'Shift+B' };
	const NAMES = { pen: 'Pen', pencil: 'Pencil', highlighter: 'Highlighter' };

	function pressPen(index: number) {
		const inHand = tools.current === 'ink' && tools.penIndex === index;
		tools.pickPen(index);
		editingPen = inHand && editingPen !== index ? index : null;
	}
	const shown = (hex: string) => (settings.dark ? inkOnDark(hex) : hex);
	const edited = $derived(editingPen === null ? undefined : tools.pens[editingPen]);
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') pickingTable = false;
	}}
	onpointerdown={(e) => {
		const { target } = e;
		if (!(target as Element).closest('.toolbar')) editingPen = null;
		if (!(target as Element).closest('.table')) pickingTable = false;
	}}
/>

<div class="toolbar" role="toolbar" aria-label="Tools">
	{#if edited && editingPen !== null}
		{@render penOptions(editingPen, edited)}
	{/if}
	<button
		class="tool"
		title="Select, move, and resize (V)"
		aria-label="Select"
		aria-pressed={tools.current === 'select'}
		onclick={() => (tools.current = 'select')}
	>
		<MousePointer size={19} />
	</button>
	<button
		class="tool"
		title="Type (T)"
		aria-label="Type"
		aria-pressed={tools.current === 'text'}
		onclick={() => (tools.current = 'text')}
	>
		<Type size={19} />
	</button>
	<div class="pens">
		{#each tools.pens as pen, i (i)}
			<button
				class="pen"
				title="{NAMES[pen.tool]} ({KEYS[pen.tool]}). Click again to change it."
				aria-label="{NAMES[pen.tool]} {i + 1}"
				aria-pressed={tools.current === 'ink' && tools.penIndex === i}
				style="--ink-color:{shown(pen.color)}"
				onclick={() => pressPen(i)}
			>
				<svg viewBox="0 0 22 44" aria-hidden="true">
					{#if pen.tool === 'pen'}
						<path class="ink" d="M11 2 7.6 11h6.8z" />
						<path class="body" d="M7.6 11h6.8L17 19v25H5V19z" />
						<path class="band" d="M5 23h12v4H5z" />
					{:else if pen.tool === 'pencil'}
						<path class="ink" d="m11 2-2.6 6.5h5.2z" />
						<path class="wood" d="M8.4 8.5h5.2L17 18H5z" />
						<path class="band" d="M5 18h12v26H5z" />
						<path class="facet" d="M9 18h4v26H9z" />
					{:else}
						<path class="ink" d="M7.5 9 14.5 4v7h-7z" />
						<path class="body" d="M6.5 11h9l2 8v25h-13V19z" />
						<path class="band" d="M4.5 25h13v19h-13z" />
					{/if}
				</svg>
			</button>
		{/each}
	</div>
	<button class="tool small" title="Add a pen" aria-label="Add a pen" onclick={() => tools.addPen()}>
		<Plus size={16} />
	</button>
	<button
		class="tool"
		title={tools.line === 'curve'
			? 'Curve: click points to draw a smooth line (Shift+~)'
			: 'Pen tool: draw with points and handles (P)'}
		aria-label={tools.line === 'curve' ? 'Curve' : 'Pen tool'}
		aria-pressed={tools.current === tools.line}
		onclick={() => tools.pickLine(tools.line)}
	>
		{#if tools.line === 'curve'}<Spline size={19} />{:else}<PenTool size={19} />{/if}
	</button>
	<button
		class="tool"
		title="Eraser (Shift+E)"
		aria-label="Eraser"
		aria-pressed={tools.current === 'eraser'}
		onclick={() => (tools.current = 'eraser')}
	>
		<Eraser size={19} />
	</button>
	<button
		class="tool"
		title="Lasso: draw a loop around things (Q, or V twice)"
		aria-label="Lasso"
		aria-pressed={tools.current === 'lasso'}
		onclick={() => (tools.current = 'lasso')}
	>
		<Lasso size={19} />
	</button>
	<div class="table">
		<button
			class="tool"
			title="Add a table (Shift+G for 3 by 3)"
			aria-label="Add a table"
			aria-expanded={pickingTable}
			disabled={!controller}
			onclick={() => (pickingTable = !pickingTable)}
		>
			<Table size={19} />
		</button>
		{#if pickingTable}
			<TablePicker
				onpick={(rows, columns) => {
					pickingTable = false;
					controller?.insertTable(rows, columns);
				}}
			/>
		{/if}
	</div>
	<button
		class="tool"
		title="Add images or PDFs"
		aria-label="Add images or PDFs"
		onclick={oninsert}
	>
		<ImagePlus size={19} />
	</button>
	<span class="rule"></span>
	<button
		class="tool"
		title="Undo (Ctrl+Z)"
		aria-label="Undo"
		disabled={!controller?.canUndo}
		onclick={() => controller?.undo()}
	>
		<Undo size={19} />
	</button>
	<button
		class="tool"
		title="Redo (Ctrl+Y)"
		aria-label="Redo"
		disabled={!controller?.canRedo}
		onclick={() => controller?.redo()}
	>
		<Redo size={19} />
	</button>
</div>

{#snippet penOptions(index: number, pen: PenPreset)}
	<div class="options" role="group" aria-label="Pen options">
		<div class="kinds">
			{#each ['pen', 'pencil', 'highlighter'] as const as kind (kind)}
				<button
					aria-pressed={pen.tool === kind}
					onclick={() => tools.changePen(index, { tool: kind, width: INK_WIDTHS[kind][2]! })}
				>
					{NAMES[kind]}
				</button>
			{/each}
		</div>
		<div class="colors">
			{#each INK_COLORS as color (color.hex)}
				<button
					class="swatch"
					title={color.name}
					aria-label={color.name}
					aria-pressed={pen.color === color.hex}
					style="--color:{shown(color.hex)}"
					onclick={() => tools.changePen(index, { color: color.hex })}
				></button>
			{/each}
			<label class="swatch custom" title="Another color" style="--color:{shown(pen.color)}">
				<input
					type="color"
					aria-label="Another color"
					value={pen.color}
					onchange={(e) => tools.changePen(index, { color: e.currentTarget.value })}
				/>
			</label>
		</div>
		<div class="widths">
			{#each INK_WIDTHS[pen.tool] as width (width)}
				<button
					title="{width} wide"
					aria-label="Width {width}"
					aria-pressed={pen.width === width}
					onclick={() => tools.changePen(index, { width })}
				>
					<span
						style="height:{Math.max(1.5, pen.tool === 'highlighter' ? width / 2 : width * 1.5)}px;
							background:{shown(pen.color)}"
					></span>
				</button>
			{/each}
			<button
				title="Remove this pen"
				aria-label="Remove this pen"
				disabled={tools.pens.length < 2}
				onclick={() => {
					tools.removePen(index);
					editingPen = null;
				}}
			>
				<Trash size={16} />
			</button>
		</div>
	</div>
{/snippet}

<style>
	.toolbar {
		position: absolute;
		bottom: 16px;
		left: 50%;
		display: flex;
		align-items: center;
		gap: 2px;
		max-width: calc(100% - 16px);
		height: 48px;
		padding: 0 6px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform: translateX(-50%);
	}
	.tool {
		display: grid;
		flex: 0 1 auto;
		place-items: center;
		width: 36px;
		min-width: 28px;
		height: 36px;
		border-radius: 9px;
		color: var(--ink-soft);
	}
	.tool.small {
		flex: none;
		width: 26px;
	}
	@container (max-width: 480px) {
		.tool.small {
			display: none;
		}
	}
	.tool:hover:not(:disabled) {
		background: var(--hover);
		color: var(--ink);
	}
	.tool[aria-pressed='true'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.tool:disabled {
		opacity: 0.35;
	}
	.table {
		position: relative;
		min-width: 28px;
	}
	.table .tool {
		max-width: 100%;
	}
	/* Pens stand in the bar like pens in a cup. The one in hand is raised. */
	.pens {
		display: flex;
		/* Pens can scroll, so they give way before the tools do. */
		flex-shrink: 100;
		align-self: stretch;
		min-width: 60px;
		margin: -14px 0 0;
		padding: 14px 4px 0;
		overflow: auto hidden;
		scrollbar-width: none;
	}
	.pen {
		flex: none;
		width: 30px;
		padding: 0 3px;
		transform: translateY(12px);
		transition: transform 150ms var(--ease);
	}
	.pen svg {
		display: block;
		width: 24px;
		height: 48px;
	}
	.pen:hover {
		transform: translateY(7px);
	}
	.pen[aria-pressed='true'] {
		transform: translateY(-4px);
	}
	.pen .ink,
	.pen .band {
		fill: var(--ink-color);
	}
	.pen .body {
		fill: color-mix(in srgb, var(--ink) 16%, var(--raised));
	}
	.pen .wood {
		fill: #dcb98a;
	}
	.pen .facet {
		fill: rgb(255 255 255 / 0.22);
	}
	.rule {
		flex: none;
		width: 1px;
		height: 22px;
		margin: 0 4px;
		background: var(--line);
	}
	.options {
		position: absolute;
		bottom: calc(100% + 18px);
		left: 50%;
		display: grid;
		gap: 10px;
		padding: 12px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform: translateX(-50%);
	}
	.kinds {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 2px;
		padding: 2px;
		border-radius: 9px;
		background: var(--hover);
	}
	.kinds button {
		padding: 5px 12px;
		border-radius: 7px;
	}
	.kinds button[aria-pressed='true'] {
		background: var(--raised);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
	}
	.colors {
		display: flex;
		gap: 4px;
	}
	.swatch {
		position: relative;
		flex: none;
		width: 26px;
		height: 26px;
		border-radius: 50%;
	}
	.swatch::before {
		content: '';
		position: absolute;
		inset: 3px;
		border-radius: 50%;
		background: var(--color);
		box-shadow: inset 0 0 0 1px rgb(128 128 128 / 0.35);
	}
	.swatch[aria-pressed='true'] {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.swatch.custom::before {
		background: conic-gradient(#c62f3b, #f2c400, #2b8a3e, #2459e0, #7a4fd0, #c62f3b);
	}
	.swatch.custom input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
	}
	.widths {
		display: flex;
		gap: 4px;
	}
	.widths button {
		display: grid;
		flex: 1;
		place-items: center;
		height: 32px;
		border-radius: 7px;
	}
	.widths button:hover:not(:disabled) {
		background: var(--hover);
	}
	.widths button[aria-pressed='true'] {
		background: var(--accent-soft);
	}
	.widths button:disabled {
		opacity: 0.35;
	}
	.widths span {
		width: 24px;
		border-radius: 20px;
	}
</style>
