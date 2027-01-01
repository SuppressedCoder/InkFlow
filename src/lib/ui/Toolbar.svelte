<script lang="ts">
	import { flushSync } from 'svelte';
	import Dots from '@lucide/svelte/icons/ellipsis';
	import Eraser from '@lucide/svelte/icons/eraser';
	import Grip from '@lucide/svelte/icons/grip-vertical';
	import Hand from '@lucide/svelte/icons/hand';
	import Maximize from '@lucide/svelte/icons/maximize';
	import ActualSize from '@lucide/svelte/icons/search';
	import ZoomIn from '@lucide/svelte/icons/zoom-in';
	import ZoomOut from '@lucide/svelte/icons/zoom-out';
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
	import { PHONE, type PageController } from '#lib/canvas/controller.svelte.ts';
	import { inkOnDark } from '#lib/canvas/color.ts';
	import { settings, type PenPreset } from '#lib/settings.svelte.ts';
	import { INK_COLORS, INK_WIDTHS, tools, USUAL_WIDTH } from '#lib/tools.svelte.ts';
	import { PHONE_PLACE, placeAt, type BarPlace } from './bar-place.ts';
	import { dock } from './dock.svelte.ts';
	import TablePicker from './TablePicker.svelte';

	let {
		controller,
		room,
		before,
		after,
		oninsert,
		stands = $bindable()
	}: {
		controller: PageController | null;
		/** The width of the page. */
		room: number;
		/** What other buttons take at the left and right end of the row along the top. */
		before: number;
		after: number;
		oninsert: () => void;
		/** Where the toolbar is, for what has to stay clear of it. Null on a phone. Its place is null along the top. */
		stands?: { place: BarPlace | null; width: number; height: number } | null;
	} = $props();

	let pickingTable = $state(false);
	let editingPen = $state<number | null>(null);
	/** On a phone the tools used most stay in reach of a thumb, and the others are in a list. */
	const small = $derived(room > 0 && room < PHONE);
	let more = $state(false);
	let viewing = $state(false);
	const KEYS = { pen: 'B', pencil: 'N', highlighter: 'Shift+B' };
	const NAMES = { pen: 'Pen', pencil: 'Pencil', highlighter: 'Highlighter' };

	function pressPen(index: number, button: HTMLElement) {
		const { x, width } = button.getBoundingClientRect();
		optionsAt = x + width / 2 - bar!.getBoundingClientRect().x;
		const inHand = tools.current === 'ink' && tools.penIndex === index;
		tools.pickPen(index);
		more = false;
		editingPen = inHand && editingPen !== index ? index : null;
	}
	const shown = (hex: string) => (settings.dark ? inkOnDark(hex) : hex);
	const edited = $derived(editingPen === null ? undefined : tools.pens[editingPen]);

	// The toolbar lies along the top of the window, in one row with the buttons there if that fits,
	// until it is dragged off. On a phone it stays at the bottom, where thumbs reach it.

	let bar = $state<HTMLElement>();
	/** Where on the toolbar it is held, while it is dragged. */
	let held: { x: number; y: number } | null = null;
	/** Where it is dragged to. Undefined while it isn't, and null over the top of the window. */
	let dragged = $state<BarPlace | null>();
	const place = $derived(small ? PHONE_PLACE : dragged === undefined ? settings.get('ui.toolbar') : dragged);
	const row = $derived(settings.largeButtons ? 56 : 48);
	/** The least width for every tool and the first pens to be in sight. */
	const needed = $derived(
		settings.largeButtons ? 536 + 38 * Math.min(7, tools.pens.length) : 438 + 30 * Math.min(7, tools.pens.length)
	);
	const oneRow = $derived(before + needed + after + 24 <= room);
	$effect.pre(() => {
		dock.height = oneRow ? row : 2 * row;
	});

	let width = $state(0);
	let height = $state(0);
	$effect(() => {
		stands = small ? null : { place, width, height };
	});

	/** The place that puts the toolbar's corner at a point of the window. */
	function placeFor(x: number, y: number): BarPlace {
		const view = bar!.offsetParent!.getBoundingClientRect();
		return placeAt(x - view.x, y - view.y, bar!.getBoundingClientRect(), view);
	}
	/** Takes the toolbar off the top of the window, so that it has a size of its own. */
	function lift() {
		if (place) return;
		dragged = { x: 0, y: 0 };
		flushSync();
	}
	function hold(e: PointerEvent & { currentTarget: HTMLElement }) {
		if (e.button !== 0 || held) return;
		const { x, y } = e.currentTarget.getBoundingClientRect();
		// The handle is this far from the corner of a toolbar that was lifted.
		held = { x: e.clientX - x + 6, y: e.clientY - y + 6 };
		e.currentTarget.setPointerCapture(e.pointerId);
	}
	function drag(e: PointerEvent) {
		if (!held) return;
		const top = bar!.offsetParent!.getBoundingClientRect().y;
		if (e.clientY - top < dock.height) {
			// Near the top it goes back there. Until it has left, it was not moved at all.
			if (place) dragged = null;
			return;
		}
		lift();
		dragged = placeFor(e.clientX - held.x, e.clientY - held.y);
	}
	function drop() {
		held = null;
		if (dragged !== undefined) settings.set('ui.toolbar', dragged);
		dragged = undefined;
	}
	function moveByKey(e: KeyboardEvent) {
		const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
		if (!step) return;
		e.preventDefault();
		if (e.key === 'ArrowUp' && (!place || place.y === 0)) return settings.set('ui.toolbar', null);
		lift();
		const { x, y } = bar!.getBoundingClientRect();
		settings.set('ui.toolbar', placeFor(x + step[0]! * 24, y + step[1]! * 24));
		dragged = undefined;
	}

	/** Where the options of a pen open, so that they are below it. */
	let optionsAt = $state(0);
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') pickingTable = viewing = false;
	}}
	onpointerdown={(e) => {
		const { target } = e;
		// A hand resting on the page while its pen picks an option doesn't close the options.
		if (e.pointerType === 'touch' && settings.get('ink.penSeen')) return;
		if (!(target as Element).closest('.toolbar')) editingPen = null;
		if (!(target as Element).closest('.table')) pickingTable = false;
		if (!(target as Element).closest('.more')) more = viewing = false;
	}}
/>

<div
	bind:this={bar}
	bind:offsetWidth={width}
	bind:offsetHeight={height}
	class={["toolbar", { small, large: settings.largeButtons, docked: !place, two: !place && !oneRow, below: !place || place.y < 0.5, away: controller?.typesOnScreen }]}
	style={place
		? `--x:${place.x};--y:${place.y}`
		: `--before:${oneRow ? before : 0}px;--after:${oneRow ? after : 0}px;--at:${optionsAt}px`}
	role="toolbar"
	aria-label="Tools"
>
	{#if !small}
		<button
			class={['mover', { held: dragged }]}
			title="Drag to move the toolbar. Double-click to put it back along the top."
			aria-label="Move the toolbar"
			onmousedown={(e) => e.preventDefault()}
			onpointerdown={hold}
			onpointermove={drag}
			onlostpointercapture={drop}
			ondblclick={() => settings.set('ui.toolbar', null)}
			onkeydown={moveByKey}
		>
			<Grip size={16} />
		</button>
	{/if}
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
				onclick={(e) => pressPen(i, e.currentTarget)}
			>
				<svg viewBox="0 0 22 44" aria-hidden="true">
					<!-- Light comes from the left, so each has a bright strip there and a dark right side. -->
					{#if pen.tool === 'pen'}
						<path class="ink" d="M11 1.5c.5 0 .8.4.9.8l1.3 5.2H8.8l1.3-5.2c.1-.4.4-.8.9-.8z" />
						<path class="metal" d="M8.8 7.5h4.4L17 17H5z" />
						<path class="shade" d="M12 7.5h1.2L17 17h-3.4z" />
						<path class="ink" d="M4.5 17h13v27h-13z" />
						<path class="metal" d="M4.5 19.5h13V22h-13z" />
						<path class="shine" d="M6.5 17h2.2v27H6.5z" />
						<path class="shade" d="M14 17h3.5v27H14z" />
					{:else if pen.tool === 'pencil'}
						<path class="wood" d="M8.7 8h4.6L17.5 20l-2.2 1.6-2.2-1.6-2.1 1.6L8.9 20l-2.2 1.6L4.5 20z" />
						<path class="shade" d="M12 8h1.3L17.5 20l-2.2 1.6-1.6-1.2z" />
						<path class="ink" d="M11 1.5c.4 0 .7.3.8.7L13.3 8c-.8.7-1.5-.2-2.3.3S9.4 8.7 8.7 8l1.5-5.8c.1-.4.4-.7.8-.7z" />
						<path class="ink" d="m4.5 20 2.2 1.600L8.9 20l2.1 1.6 2.1-1.6 2.2 1.6 2.2-1.600v24h-13z" />
						<path class="shine" d="m4.5 20 2.2 1.600L8.9 20v24H4.500z" />
						<path class="shade" d="m13.1 20 2.2 1.6 2.2-1.600v24h-4.400z" />
					{:else}
						<path class="ink" d="M7.5 9V5.800L14 2.200c.3-.2.5 0 .5.300V9z" />
						<path class="metal" d="M6.5 9h9l2 9h-13z" />
						<path class="shade" d="M13 9h2.500l2 9H14z" />
						<path class="ink" d="M4 18h14v26H4z" />
						<path class="shine" d="M6 18h2.500v26H6z" />
						<path class="shade" d="M14.5 18H18v26h-3.500z" />
					{/if}
				</svg>
			</button>
		{/each}
	</div>
	{#if !small}
		<button class="tool add" title="Add a pen" aria-label="Add a pen" onclick={() => tools.addPen()}>
			<Plus size={16} />
		</button>
	{/if}
	{#if !small}{@render lineTool()}{/if}
	<button
		class="tool"
		title="Eraser (E)"
		aria-label="Eraser"
		aria-pressed={tools.current === 'eraser'}
		onclick={() => (tools.current = 'eraser')}
	>
		<Eraser size={19} />
	</button>
	{#if small}
		<div class="more">
			<button
				class="tool"
				aria-label="More tools"
				aria-expanded={more}
				aria-pressed={['lasso', 'curve', 'path'].includes(tools.current)}
				onclick={() => {
					more = !more;
					editingPen = null;
				}}
			>
				{#if tools.current === 'lasso'}<Lasso size={21} />
				{:else if tools.current === 'curve'}<Spline size={21} />
				{:else if tools.current === 'path'}<PenTool size={21} />
				{:else}<Dots size={21} />{/if}
			</button>
			{#if more}
				<div class="list" role="group" aria-label="More tools">
					{@render item(Lasso, 'Lasso', () => (tools.current = 'lasso'))}
					{@render item(Spline, 'Curve', () => tools.pickLine('curve'))}
					{@render item(PenTool, 'Pen tool', () => tools.pickLine('path'))}
					{@render item(Table, 'Table', () => controller?.insertTable(3, 3))}
					{@render item(ImagePlus, 'Image or PDF', oninsert)}
					{@render item(Plus, 'Add a pen', () => tools.addPen())}
				</div>
			{/if}
		</div>
	{:else}
		{@render otherTools()}
		{@render view()}
		<span class="rule"></span>
		{@render history()}
	{/if}
</div>
{#if small}
	<div class="history" role="group" aria-label="History">{@render history()}</div>
{/if}

{#snippet item(Icon: typeof Lasso, name: string, run: () => void)}
	<button
		onclick={() => {
			more = false;
			run();
		}}><Icon size={19} /> {name}</button
	>
{/snippet}

{#snippet lineTool()}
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
{/snippet}

{#snippet otherTools()}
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
{/snippet}

{#snippet view()}
	<div class="more">
		<button
			class="tool"
			title="Move and zoom the page"
			aria-label="Move and zoom"
			aria-expanded={viewing}
			aria-pressed={tools.current === 'pan' || tools.current === 'zoom'}
			disabled={!controller}
			onclick={() => {
				viewing = !viewing;
				pickingTable = false;
				editingPen = null;
			}}
		>
			<Hand size={19} />
		</button>
		{#if viewing && controller}
			<div class="list" role="group" aria-label="Move and zoom">
				<button
					aria-pressed={tools.current === 'pan'}
					onclick={() => {
						viewing = false;
						tools.current = 'pan';
					}}><Hand size={19} /> Move the page</button
				>
				<!-- These stay open, as they are often pressed more than once. -->
				<button onclick={() => controller.zoomTo(controller.camera.z * 1.25)}><ZoomIn size={19} /> Zoom in</button>
				<button onclick={() => controller.zoomTo(controller.camera.z / 1.25)}><ZoomOut size={19} /> Zoom out</button>
				<button onclick={() => controller.zoomTo(1)}><ActualSize size={19} /> Actual size</button>
				<button onclick={() => controller.fitAll()}><Maximize size={19} /> Show whole page</button>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet history()}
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
{/snippet}

{#snippet penOptions(index: number, pen: PenPreset)}
	<div class="options" role="group" aria-label="Pen options">
		<div class="kinds">
			{#each ['pen', 'pencil', 'highlighter'] as const as kind (kind)}
				<button
					aria-pressed={pen.tool === kind}
					onclick={() => tools.changePen(index, { tool: kind, width: USUAL_WIDTH[kind] })}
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
						style="height:{pen.tool === 'highlighter' ? width / 2 : width * 2}px;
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
		/* Its menus open over a window. */
		z-index: 16;
		/* The room around it is `BAR_ROOM`. */
		top: calc(64px + var(--y) * (100% - 80px));
		left: calc(8px + var(--x) * (100% - 16px));
		display: flex;
		align-items: center;
		gap: 2px;
		width: max-content;
		max-width: calc(100% - 16px);
		height: 48px;
		padding: 0 6px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform: translate(calc(var(--x) * -100%), calc(var(--y) * -100%));
		/* A pen that slips a little while it taps still presses the button. */
		touch-action: none;
	}
	.mover {
		display: grid;
		flex: none;
		place-items: center;
		width: 20px;
		height: 36px;
		border-radius: 9px;
		color: var(--ink-soft);
		cursor: grab;
		touch-action: none;
	}
	.mover:hover {
		background: var(--hover);
	}
	.mover.held {
		cursor: grabbing;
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
	.tool.add {
		flex: none;
		width: 26px;
	}
	.away {
		display: none;
	}
	.large {
		height: 54px;
	}
	.large .tool {
		width: 44px;
		height: 44px;
	}
	.large .tool.add {
		width: 32px;
	}
	.large .mover {
		width: 32px;
		height: 44px;
	}
	.small {
		z-index: auto;
		top: auto;
		bottom: 10px;
		width: calc(100% - 16px);
		height: 58px;
		justify-content: space-between;
		transform: translateX(-50%);
	}
	.small .tool,
	.history .tool {
		flex: none;
		width: 44px;
		height: 44px;
	}
	.small .pens {
		flex: 1 1 0;
	}
	.small .pen {
		width: 38px;
		padding: 0 7px;
	}
	.history {
		position: absolute;
		top: 4px;
		left: 52px;
		display: flex;
	}
	.more {
		position: relative;
	}
	.list {
		position: absolute;
		right: -2px;
		bottom: calc(100% + 14px);
		width: 200px;
		padding: 6px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform-origin: 100% 100%;
		animation: pop-in 150ms var(--ease);
	}
	.list button {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		height: 44px;
		padding: 0 12px;
		border-radius: 9px;
	}
	.below .list {
		top: calc(100% + 10px);
		bottom: auto;
		transform-origin: 100% 0;
	}
	.list [aria-pressed='true'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.list button:active {
		background: var(--pressed);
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
		touch-action: pan-x;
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
	.pen .ink {
		fill: var(--ink-color);
	}
	.pen .metal {
		fill: color-mix(in srgb, #8d93a1 38%, #fff);
	}
	.pen .wood {
		fill: #e6c596;
	}
	.pen .shine {
		fill: rgb(255 255 255 / 0.3);
	}
	.pen .shade {
		fill: rgb(0 0 0 / 0.16);
	}
	/* Along the top of the window. In two rows, the buttons of the page are in the upper one. */
	.docked {
		top: 0;
		left: 0;
		width: 100%;
		max-width: none;
		height: var(--dock-row);
		padding: 0 calc(8px + var(--after)) 0 calc(8px + var(--before));
		border-radius: 0;
		box-shadow: 0 1px 0 var(--line);
		transform: none;
	}
	.docked.two {
		height: calc(2 * var(--dock-row));
		padding-top: var(--dock-row);
	}
	.docked .pens {
		margin: 0;
		padding-top: 0;
	}
	.docked .pen {
		transform: translateY(15px);
	}
	.docked .pen:hover {
		transform: translateY(11px);
	}
	.docked .pen[aria-pressed='true'] {
		transform: translateY(4px);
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
		transform-origin: 50% 100%;
		animation: pop-in 150ms var(--ease);
		transform: translateX(-50%);
	}
	/* Near the top of the page there is no room above the toolbar. */
	.below .options {
		top: calc(100% + 12px);
		bottom: auto;
		transform-origin: 50% 0;
	}
	.docked .options {
		left: clamp(190px, var(--at), 100% - 190px);
	}
	.below :global(.picker) {
		top: calc(100% + 10px);
		bottom: auto;
		transform-origin: 100% 0;
	}
	.small .options {
		width: min(100%, 360px);
	}
	.small .colors {
		flex-wrap: wrap;
		justify-content: space-between;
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
	/* The tools have room to spare, so they narrow a little before a pen is out of sight. */
	.large:not(.small) .pens {
		flex-shrink: 1;
	}
	.large .tool:not(.add) {
		min-width: 36px;
	}
	.large:not(.small) .pen {
		flex: 0 1 auto;
		width: 38px;
		min-width: 30px;
	}
	.large:not(.small) .pen svg {
		margin: 0 auto;
	}
	.large .kinds button,
	.large .widths button {
		height: 44px;
	}
	.large .swatch {
		width: 44px;
		height: 44px;
	}
	.large .swatch::before {
		inset: 7px;
	}
	.large .colors {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		justify-items: center;
	}
	.large :global(.picker .cells) {
		grid-template-columns: repeat(6, 38px);
	}
	.large :global(.picker .cells button) {
		height: 38px;
	}
</style>
