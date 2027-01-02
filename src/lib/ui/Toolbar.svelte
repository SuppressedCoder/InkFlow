<script lang="ts">
	import { flushSync, untrack, type Snippet } from 'svelte';
	import Dots from '@lucide/svelte/icons/ellipsis';
	import Eraser from '@lucide/svelte/icons/eraser';
	import Grip from '@lucide/svelte/icons/grip-vertical';
	import Hand from '@lucide/svelte/icons/hand';
	import Maximize from '@lucide/svelte/icons/maximize';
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
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { inkOnDark } from '#lib/canvas/color.ts';
	import { settings, type PenPreset } from '#lib/settings.svelte.ts';
	import { INK_COLORS, INK_WIDTHS, tools, USUAL_WIDTH, type ToolName } from '#lib/tools.svelte.ts';
	import { AT_BOTTOM, placeAt, type BarPlace } from './bar-place.ts';
	import { frame } from './frame.svelte.ts';
	import { arrive } from './motion.ts';
	import TablePicker from './TablePicker.svelte';

	let {
		controller,
		room,
		row,
		railButton,
		oninsert,
		stands = $bindable(),
		children
	}: {
		controller: PageController | null;
		/** The width of the row above the page. */
		room: number;
		/** Its height. */
		row: number;
		/** Brings back a hidden sidebar. */
		railButton?: Snippet;
		oninsert: () => void;
		/** Where the toolbar is, for what has to stay clear of it. Null on a phone. Its place is null above the page. */
		stands?: { place: BarPlace | null; width: number; height: number } | null;
		/** What is in the corner on the right. */
		children: Snippet;
	} = $props();

	let pickingTable = $state(false);
	let editingPen = $state<number | null>(null);
	/** On a phone the tools used most stay in reach of a thumb, and the others are in a list. */
	const small = $derived(frame.phone);
	const large = $derived(settings.largeButtons);
	let more = $state(false);
	let zooming = $state(false);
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

	/** The tool to go back to when the hand is put down again. */
	let before: ToolName = 'text';
	function pressHand() {
		if (tools.current === 'pan') return (tools.current = before);
		before = tools.current;
		tools.current = 'pan';
	}

	// The tools stand in the row above the page until they are dragged off. On a phone they stay at the
	// bottom, where thumbs reach them. The rest of the row always keeps its place, and so does the page.

	let bar = $state<HTMLElement>();
	/** Where on the toolbar it is held, while it is dragged. */
	let held: { x: number; y: number } | null = null;
	/** Where it is dragged to. Undefined while it isn't, and null over the row above the page. */
	let dragged = $state<BarPlace | null>();
	const place = $derived(small ? AT_BOTTOM : dragged === undefined ? settings.get('ui.toolbar') : dragged);

	/**
	 * What gives way where the row is too narrow, so that it never wraps and the page never moves. Each
	 * step also has the ones before it: the buttons move together and the hand goes to the zoom, then
	 * what adds things, the line tool, and the zoom go behind the dots. After that, the pens scroll.
	 */
	const tucked = $derived.by((): 0 | 1 | 2 | 3 | 4 => {
		const pens = Math.min(8, tools.pens.length);
		const studies = settings.get('ai.on') ? 4 : 1;
		const fits = (step: number) => {
			const [tool, grip, pen, add] = !large ? [37, 21, 30, 27] : step ? [41, 29, 30, 33] : [45, 29, 38, 33];
			const others = step < 2 ? 3 * tool + add + (step ? 0 : 13) : step < 3 ? 2 * tool : tool;
			const tray = grip + 4 * tool + pens * pen + 12 + others;
			if (place) return tray + 28 <= room;
			// The hand, the zoom with the line beside it, and what helps to study. The rest is space.
			const corner = (step ? 0 : tool) + 75 + studies * tool;
			return (railButton ? 3 : 2) * tool + tray + corner + 40 <= room;
		};
		return ([0, 1, 2, 3] as const).find(fits) ?? 4;
	});
	const addersAway = $derived(small || tucked > 1);
	const lineAway = $derived(small || tucked > 2);
	// Without the tools in it, the row has room to spare.
	const handAway = $derived(!place && tucked > 0);
	const zoomAway = $derived(!place && tucked > 3);

	let pens = $state<HTMLElement>();
	const docked = $derived(!small && !place);
	/** Where the pens were while the toolbar was off its row. */
	let from: DOMRect | undefined;
	$effect.pre(() => {
		if (docked) from = untrack(() => pens)?.getBoundingClientRect();
	});
	$effect(() => {
		if (docked && from) arrive(bar!, from, pens!.getBoundingClientRect());
		from = undefined;
	});

	let width = $state(0);
	let height = $state(0);
	$effect(() => {
		stands = small ? null : { place, width, height };
	});

	/** The page, over which a toolbar moves once it was dragged off. */
	function view(): DOMRect {
		const { x, y, width, height } = bar!.offsetParent!.getBoundingClientRect();
		return new DOMRect(x, y + row, width, height - row);
	}
	/** The place that puts the toolbar's corner at a point of the window. */
	function placeFor(x: number, y: number): BarPlace {
		const box = view();
		return placeAt(x - box.x, y - box.y, bar!.getBoundingClientRect(), box);
	}
	/** Takes the toolbar off its row, so that it has the size that it has on the page. */
	function lift() {
		if (place) return;
		dragged = { x: 0.5, y: 0 };
		flushSync();
	}
	function hold(e: PointerEvent & { currentTarget: HTMLElement }) {
		if (e.button !== 0 || held) return;
		const { x, y } = e.currentTarget.getBoundingClientRect();
		// The handle is this far from the corner of a toolbar that was lifted.
		held = { x: e.clientX - x + 6, y: e.clientY - y + 5 };
		e.currentTarget.setPointerCapture(e.pointerId);
	}
	function drag(e: PointerEvent) {
		if (!held) return;
		if (e.clientY < view().y) {
			// Over the row it goes back into it. Until it has left, it was not moved at all.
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

	function closeMenus() {
		editingPen = null;
		pickingTable = more = zooming = false;
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') closeMenus();
	}}
	onpointerdown={(e) => {
		// A hand resting on the page while its pen picks an option doesn't close the options.
		if (e.pointerType === 'touch' && settings.get('ink.penSeen')) return;
		const { target } = e;
		if (!(target as Element).closest('.toolbar')) editingPen = null;
		if (!(target as Element).closest('.table')) pickingTable = false;
		if (!(target as Element).closest('.more')) more = zooming = false;
	}}
/>

<div class={['row', { large, tight: !small && tucked, phone: small, away: controller?.typesOnScreen }]}>
	<div class="history" role="group" aria-label="History">
		{@render railButton?.()}
		<button
			class="tool"
			title="Undo (Ctrl+Z)"
			aria-label="Undo"
			disabled={!controller?.canUndo}
			onclick={() => controller?.undo()}
		>
			<Undo size={20} />
		</button>
		<button
			class="tool"
			title="Redo (Ctrl+Y)"
			aria-label="Redo"
			disabled={!controller?.canRedo}
			onclick={() => controller?.redo()}
		>
			<Redo size={20} />
		</button>
	</div>
	<div
		bind:this={bar}
		bind:offsetWidth={width}
		bind:offsetHeight={height}
		class={['toolbar', small ? 'small' : place ? 'floating' : 'docked', { up: place && place.y >= 0.5 }]}
		style="--at:{optionsAt}px;{place ? `--x:${place.x};--y:${place.y}` : ''}"
		role="toolbar"
		aria-label="Tools"
	>
		{#if edited && editingPen !== null}
			{@render penOptions(editingPen, edited)}
		{/if}
		{#if !small}
			<button
				class={['mover', { held: dragged }]}
				title="Drag to move the toolbar. Double-click to put it back above the page."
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
		<button
			class="tool"
			title="Select, move, and resize (V)"
			aria-label="Select"
			aria-pressed={tools.current === 'select'}
			onclick={() => (tools.current = 'select')}
		>
			<MousePointer size={20} />
		</button>
		{#if !small}
			<button
				class="tool"
				title="Lasso: draw a loop around things (Q, or V twice)"
				aria-label="Lasso"
				aria-pressed={tools.current === 'lasso'}
				onclick={() => (tools.current = 'lasso')}
			>
				<Lasso size={20} />
			</button>
		{/if}
		<button
			class="tool"
			title="Type (T)"
			aria-label="Type"
			aria-pressed={tools.current === 'text'}
			onclick={() => (tools.current = 'text')}
		>
			<Type size={20} />
		</button>
		<div class="pens" bind:this={pens}>
			{#each tools.pens as pen, i (i)}
				<button
					class="pen"
					title="{NAMES[pen.tool]} ({KEYS[pen.tool]}). Click again to change it."
					aria-label="{NAMES[pen.tool]} {i + 1}"
					aria-pressed={tools.current === 'ink' && tools.penIndex === i}
					style="--ink-color:{shown(pen.color)};--nth:{i}"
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
		{#if !addersAway}
			<button class="tool add" title="Add a pen" aria-label="Add a pen" onclick={() => tools.addPen()}>
				<Plus size={16} />
			</button>
		{/if}
		<button
			class="tool"
			title="Eraser (E)"
			aria-label="Eraser"
			aria-pressed={tools.current === 'eraser'}
			onclick={() => (tools.current = 'eraser')}
		>
			<Eraser size={20} />
		</button>
		{#if !lineAway}{@render lineTool()}{/if}
		{#if addersAway}
			{@render others()}
		{:else}
			{#if !tucked}<span class="rule"></span>{/if}
			{@render adders()}
		{/if}
	</div>
	<div class="corner">
		{#if !small}
			{#if !handAway}
				<button
					class="tool"
					title="Hand, to move the page (H, or hold Space)"
					aria-label="Move the page"
					aria-pressed={tools.current === 'pan'}
					onclick={pressHand}
				>
					<Hand size={20} />
				</button>
			{/if}
			{#if !zoomAway}
				{@render zoom()}
				<span class="rule"></span>
			{/if}
		{/if}
		{@render children()}
	</div>
</div>

{#snippet item(Icon: typeof Lasso, name: string, run: () => void)}
	<button
		onclick={() => {
			more = zooming = false;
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
		{#if tools.line === 'curve'}<Spline size={20} />{:else}<PenTool size={20} />{/if}
	</button>
{/snippet}

{#snippet adders()}
	<div class="table">
		<button
			class="tool"
			title="Add a table (Shift+G for 3 by 3)"
			aria-label="Add a table"
			aria-expanded={pickingTable}
			disabled={!controller}
			onclick={() => (pickingTable = !pickingTable)}
		>
			<Table size={20} />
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
		<ImagePlus size={20} />
	</button>
{/snippet}

{#snippet others()}
	{const here = $derived(
		(small && tools.current === 'lasso') ||
			(lineAway && tools.current === tools.line) ||
			(zoomAway && tools.current === 'pan')
	)}
	<div class="more">
		<button
			class="tool"
			title="More tools"
			aria-label="More tools"
			aria-expanded={more}
			aria-pressed={here}
			onclick={() => {
				more = !more;
				zooming = false;
				editingPen = null;
			}}
		>
			{#if !here}<Dots size={21} />
			{:else if tools.current === 'lasso'}<Lasso size={21} />
			{:else if tools.current === 'pan'}<Hand size={21} />
			{:else if tools.current === 'curve'}<Spline size={21} />
			{:else}<PenTool size={21} />{/if}
		</button>
		{#if more}
			<div class="list" role="group" aria-label="More tools">
				{#if small}{@render item(Lasso, 'Lasso', () => (tools.current = 'lasso'))}{/if}
				{#if lineAway}
					{@render item(Spline, 'Curve', () => tools.pickLine('curve'))}
					{@render item(PenTool, 'Pen tool', () => tools.pickLine('path'))}
				{/if}
				{@render item(Table, 'Table', () => controller?.insertTable(3, 3))}
				{@render item(ImagePlus, 'Image or PDF', oninsert)}
				{@render item(Plus, 'Add a pen', () => tools.addPen())}
				{#if zoomAway}{@render zooms()}{/if}
			</div>
		{/if}
	</div>
{/snippet}

{#snippet zoom()}
	{const percent = $derived(Math.round((controller?.camera.z ?? 1) * 100))}
	<div class="more">
		{#if handAway && tools.current === 'pan'}
			<!-- It stands here while it is in use, so that it can be put down. -->
			<button
				class="tool percent"
				title="Put the hand down (H)"
				aria-label="Move the page"
				aria-pressed="true"
				onclick={pressHand}
			>
				<Hand size={20} />
			</button>
		{:else}
			<button
				class="tool percent"
				title="Zoom (Z, or Ctrl and scroll)"
				aria-label="Zoom: {percent}%"
				aria-expanded={zooming}
				aria-pressed={tools.current === 'zoom'}
				disabled={!controller}
				onclick={() => {
					zooming = !zooming;
					more = false;
					editingPen = null;
				}}
			>
				{percent}%
			</button>
		{/if}
		{#if zooming}<div class="list" role="group" aria-label="Zoom">{@render zooms()}</div>{/if}
	</div>
{/snippet}

{#snippet zooms()}
	{#if handAway}{@render item(Hand, 'Move the page', pressHand)}{/if}
	<!-- The list stays open, as these are often pressed more than once. -->
	<button onclick={() => controller?.zoomBy(1.25)}><ZoomIn size={19} /> Zoom in</button>
	<button onclick={() => controller?.zoomBy(1 / 1.25)}><ZoomOut size={19} /> Zoom out</button>
	<button onclick={() => controller?.zoomTo(1)}><b aria-hidden="true">1:1</b> Actual size</button>
	<button onclick={() => controller?.fitAll()}><Maximize size={19} /> Show whole page</button>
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
	/* Above the page: what was done on the left, the tools, and on the right the view and what helps to study. */
	.row {
		--tool: 36px;
		--wide: 36px;
		--grip: 20px;
		--pen: 30px;
		/* Its menus open over the drawer. */
		z-index: 16;
		display: flex;
		grid-area: 1 / 1;
		justify-content: space-between;
		/* The three groups are at least this far from each other, so that they can be told apart. */
		gap: 12px;
		min-width: 0;
		padding: 0 8px;
		/* A pen that slips a little while it taps still presses the button. */
		touch-action: none;
	}
	.large {
		--tool: 44px;
		--wide: 44px;
		--grip: 28px;
		--pen: 38px;
	}
	.large.tight {
		--wide: 40px;
		--pen: 34px;
	}
	/* The edge of the page, in front of the pens that stand behind it. */
	.row::after {
		content: '';
		position: absolute;
		z-index: 1;
		top: calc(var(--row) - 1px);
		right: 0;
		left: 0;
		height: 1px;
		background: var(--line);
		pointer-events: none;
	}
	.history,
	.toolbar,
	.corner {
		display: flex;
		flex: none;
		align-items: center;
		gap: 1px;
	}
	.history > :global(.show-rail) {
		width: var(--wide);
		height: var(--tool);
	}
	.docked {
		position: relative;
		/* The pens in it give way. */
		flex: 0 1 auto;
		min-width: 0;
	}

	/* The tools anywhere on the page. */
	.floating {
		position: absolute;
		/* The room around them is `BAR_ROOM`. */
		top: calc(var(--row) + 8px + var(--y) * (100% - var(--row) - 24px));
		left: calc(8px + var(--x) * (100% - 16px));
		width: max-content;
		max-width: calc(100% - 16px);
		height: calc(var(--tool) + 10px);
		padding: 0 6px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform: translate(calc(var(--x) * -100%), calc(var(--y) * -100%));
	}

	/* On a phone the tools are below the page, under a sheet that comes up from there. */
	.phone {
		--tool: 44px;
		--wide: 44px;
		--pen: 38px;
		z-index: auto;
		padding: 0 4px;
	}
	.small {
		position: absolute;
		bottom: 10px;
		left: 50%;
		justify-content: space-between;
		width: calc(100% - 16px);
		height: 58px;
		padding: 0 6px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform: translateX(-50%);
	}
	:is(.away:not(.phone), .away .small) {
		display: none;
	}

	.mover {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--grip);
		height: var(--tool);
		border-radius: 9px;
		color: var(--ink-faint);
		cursor: grab;
		touch-action: none;
	}
	.mover:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.mover.held {
		cursor: grabbing;
	}
	.tool {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--wide);
		height: var(--tool);
		border-radius: 10px;
		color: var(--ink-soft);
	}
	.tool.add {
		width: 26px;
	}
	.large .tool.add {
		width: 32px;
	}
	.tool:hover:not(:disabled, [aria-pressed='true']) {
		background: var(--hover);
		color: var(--ink);
	}
	/* What is in hand is as white as the page. */
	.tool[aria-pressed='true'] {
		background: var(--raised);
		box-shadow: 0 0 0 1px var(--line);
		color: var(--accent);
	}
	:is(.floating, .small) .tool[aria-pressed='true'] {
		background: var(--accent-soft);
		box-shadow: none;
	}
	.tool:disabled {
		opacity: 0.35;
	}
	.percent {
		width: auto;
		/* The hand takes its place. */
		min-width: 60px;
		padding: 0 9px;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	.rule {
		flex: none;
		width: 1px;
		height: 22px;
		margin: 0 6px;
		background: var(--line);
	}
	.more,
	.table {
		position: relative;
	}

	.list {
		position: absolute;
		top: calc(100% + 8px);
		right: -2px;
		width: 200px;
		max-height: calc(100vh - 72px);
		padding: 6px;
		overflow: hidden auto;
		touch-action: pan-y;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform-origin: 100% 0;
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
	.list b {
		width: 19px;
		font-size: 12px;
		font-weight: 650;
		text-align: center;
	}
	.list button:hover {
		background: var(--hover);
	}
	.list button:active {
		background: var(--pressed);
	}
	/* Low on the page there is no room below the toolbar. */
	.up :is(.list, :global(.picker)) {
		top: auto;
		bottom: calc(100% + 14px);
		transform-origin: 100% 100%;
	}

	/* Pens stand behind the edge of the page like pens in a cup. The one in hand is raised. */
	.pens {
		display: flex;
		/* Pens can scroll, so they give way before the tools do. */
		flex: 0 1 auto;
		align-self: stretch;
		min-width: 60px;
		padding: 0 6px;
		overflow: auto hidden;
		scrollbar-width: none;
		touch-action: pan-x;
	}
	.small .pens {
		flex: 1 1 0;
		padding: 0 4px;
	}
	.pen {
		/* They move together a little before any is out of sight. */
		flex: 0 1 auto;
		width: var(--pen);
		min-width: 30px;
		transform: translateY(15px);
		transition: transform 150ms var(--ease);
		animation: stand-up 240ms var(--ease) calc(var(--nth) * 20ms) backwards;
	}
	@keyframes stand-up {
		from {
			transform: translateY(100%);
		}
	}
	.small .pen {
		flex: none;
	}
	.pen svg {
		display: block;
		width: 24px;
		height: 48px;
		margin: 0 auto;
	}
	.pen:hover {
		transform: translateY(11px);
	}
	.pen[aria-pressed='true'] {
		transform: translateY(4px);
	}
	/* They stand out above a toolbar that is a thing of its own. */
	:is(.floating, .small) .pens {
		margin-top: -14px;
		padding-top: 14px;
	}
	:is(.floating, .small) .pen {
		transform: translateY(12px);
	}
	:is(.floating, .small) .pen:hover {
		transform: translateY(7px);
	}
	:is(.floating, .small) .pen[aria-pressed='true'] {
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

	.options {
		position: absolute;
		top: calc(100% + 8px);
		left: clamp(190px, var(--at), 100% - 190px);
		display: grid;
		gap: 10px;
		padding: 12px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform-origin: 50% 0;
		animation: pop-in 150ms var(--ease);
		transform: translateX(-50%);
	}
	.up .options {
		top: auto;
		bottom: calc(100% + 18px);
		transform-origin: 50% 100%;
	}
	.small .options {
		left: 50%;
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
	.large :is(.kinds, .widths) button {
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
