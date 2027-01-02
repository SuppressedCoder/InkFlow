<script lang="ts" module>
	import { assetUrl, call, type Page } from '#lib/ipc.ts';
	import type { ImageObject, PdfObject } from './page-doc.ts';

	/** Where each page was left. */
	const views = new Map<string, { x: number; y: number; z: number }>();
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import TableBar from '#lib/editor/TableBar.svelte';
	import TextBar from '#lib/editor/TextBar.svelte';
	import TextBox from '#lib/editor/TextBox.svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import { tools } from '#lib/tools.svelte.ts';
	import PdfPage from '#lib/pdf/PdfPage.svelte';
	import { readUnreadText } from '#lib/pdf/text.ts';
	import PinnedStem from '#lib/practice/PinnedStem.svelte';
	import Question from '#lib/practice/Question.svelte';
	import type { QuestionObject } from '#lib/practice/question.ts';
	import { frame } from '#lib/ui/frame.svelte.ts';
	import { fadeIn, fadeOut } from '#lib/ui/motion.ts';
	import PaperSizes from '#lib/ui/PaperSizes.svelte';
	import { viewRect } from './camera.ts';
	import type { Rect } from './geometry.ts';
	import { paperOf, roomOn, sheetsIn, type PaperSize } from './paper.ts';
	import type { PageController } from './controller.svelte.ts';
	import { shifted, STILL, type Shift } from './shift.ts';
	import LineFrame from './LineFrame.svelte';
	import CropFrame from './CropFrame.svelte';
	import PageScrollbar from './PageScrollbar.svelte';
	import { WHOLE } from './crop.ts';
	import SnapMark from './SnapMark.svelte';
	import SelectionFrame from './SelectionFrame.svelte';

	let {
		page,
		opened,
		naming = false,
		onnaming,
		onrename,
		onresize,
		onerror
	}: {
		page: Page;
		/** Its controller. This view closes the page when it goes. */
		opened: PageController;
		/** True for a page that was just made, whose title should take the keyboard. */
		naming?: boolean;
		/** Tells what the title is while it is being typed, and null once that ends. */
		onnaming: (title: string | null) => void;
		onrename: (id: string, title: string) => void;
		onresize: (id: string, size: PaperSize | null) => void;
		onerror: (message: string | null) => void;
	} = $props();

	// This component is created anew for each page, so these never change under it.
	// svelte-ignore state_referenced_locally
	const { id } = page;
	// svelte-ignore state_referenced_locally
	const controller = opened;
	// svelte-ignore state_referenced_locally
	controller.setPaper(paperOf(page.paper_size));
	const before = views.get(id);
	if (before) controller.setCameraSilently(before);

	$effect(() => {
		const own = controller.page;
		own.onsaveerror = (e) => {
			onerror(e ? `Your latest changes aren’t saved yet. InkFlow will keep trying. ${e.message}` : null);
		};
		own.onleave = finish;
		readUnreadText(id, own);
		const saveNow = () => void own.save();
		const leave = () => {
			finish();
			saveNow();
		};
		window.addEventListener('blur', saveNow);
		window.addEventListener('pagehide', leave);
		return () => {
			window.removeEventListener('blur', saveNow);
			window.removeEventListener('pagehide', leave);
			controller.finishOpen();
			if (controller.untouched) views.delete(id);
			else views.set(id, controller.camera);
			void own.close().then(() => call('page_close', { id }).catch(() => {}));
		};
	});

	/** Ends what is still being typed or drawn, before the app closes. */
	const finish = () => {
		heading.blur();
		controller.finishOpen();
	};

	let heading: HTMLInputElement;
	let root: HTMLElement;
	let ink: HTMLCanvasElement;
	let active: HTMLCanvasElement;
	let wet: HTMLCanvasElement;
	// Attaching reads the camera, which must not attach again on every pan.
	$effect(() => untrack(() => controller.attach({ root, ink, active, wet })));

	$effect(() => {
		const { dark } = settings;
		untrack(() => controller.setDark(dark));
	});

	$effect(() => {
		// Another tool ends the curve, and another pen changes how it looks.
		const { current } = tools;
		void tools.pen;
		untrack(() => {
			if (current === 'path') controller.curveToPath();
			else if (controller.pen.path) controller.finishPath();
			if (controller.curve && current !== 'curve') controller.finishCurve();
			controller.snap = null;
			controller.redraw();
		});
	});

	$effect(() => {
		const paper = paperOf(page.paper_size);
		untrack(() => controller.setPaper(paper));
	});
	$effect(() => {
		void controller.behind;
		untrack(() => controller.settle());
	});

	const world = $derived.by(() => {
		const { x, y, z } = controller.camera;
		return `transform:translate(${-x * z}px,${-y * z}px) scale(${z})`;
	});

	/** The page pattern. Lines spread out when zoomed far out so they never turn to gray. */
	const paper = $derived.by(() => {
		if (page.template === 'blank') return '';
		const { x, y, z } = controller.camera;
		let gap = page.template === 'lined' ? 32 : 24;
		while (gap * z < 12) gap *= 2;
		const step = gap * z;
		const at = controller.paper ? '' : `background-position:${-x * z}px ${-y * z}px`;
		return `--step:${step}px;${at}`;
	});

	const sheets = $derived.by(() => {
		if (!controller.paper) return [];
		const { camera, width, height } = controller;
		const { x, y, z } = camera;
		return sheetsIn(controller.paper, viewRect(camera, width, height)).map(({ n, box }) => ({
			n,
			// Lines follow the title, as they do on an infinite canvas.
			style: `width:${box.w * z}px;height:${box.h * z}px;transform:translate(${(box.x - x) * z}px,${(box.y - y) * z}px);background-position:${-box.x * z}px ${-box.y * z}px`
		}));
	});

	const shiftOf = (id: string) => (controller.selection.has(id) ? controller.shift : null);

	function frameOf(object: ImageObject | PdfObject | QuestionObject, shift: Shift | null): string {
		const s = shift ?? STILL;
		const { x, y } = shifted(s, object);
		const size = `width:${object.w * s.sx}px;height:${object.h * s.sy}px`;
		return `${size};transform:translate(${x}px,${y}px)`;
	}

	/** The whole picture, placed so that the cropped part fills its frame. */
	function pictureStyle({ crop }: ImageObject): string {
		const { x, y, w, h } = crop ?? WHOLE;
		return `width:${100 / w}%;height:${100 / h}%;left:${(-x / w) * 100}%;top:${(-y / h) * 100}%`;
	}

	/** While a picture is cropped, all of it shows. */
	function shown(id: string, object: ImageObject | PdfObject): ImageObject | PdfObject {
		const { cropping } = controller;
		if (cropping?.id !== id || object.t !== 'image') return object;
		return { ...object, ...cropping.full, crop: null };
	}

	const outline = ({ x, y, w, h }: Rect) =>
		`width:${w + 12}px;height:${h + 12}px;transform:translate(${x - 6}px,${y - 6}px)`;

	/** With Alt held, the Zoom tool zooms out. */
	let altHeld = $state(false);
	function watchAlt(e: KeyboardEvent) {
		altHeld = e.altKey;
		// On Windows, Alt alone would move the focus to the window's menu.
		if (e.key === 'Alt' && tools.current === 'zoom') e.preventDefault();
	}

	/** Whether a pen is what points at the page. A finger or a resting hand has no cursor. */
	let penNear = $state(false);
	/** Whether a pen is erasing with its other end, whatever tool is in hand. */
	let penErases = $state(false);
	function watchPen({ pointerType, buttons }: PointerEvent) {
		if (pointerType === 'touch') return;
		penNear = pointerType === 'pen';
		penErases = penNear && (buttons & 32) !== 0;
	}

	const cursor = $derived(controller.effectiveTool);
	const created = $derived(
		new Date(page.created_at).toLocaleDateString(undefined, {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		})
	);

	const title = (input: HTMLInputElement) => {
		heading = input;
		if (untrack(() => naming)) input.focus({ preventScroll: true });
	};
</script>

<svelte:window onkeydown={watchAlt} onkeyup={watchAlt} onblur={() => (altHeld = false)} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
	class="page {controller.paper ? 'on-desk' : page.template}"
	data-cursor={penErases ? 'eraser' : cursor === 'zoom' && altHeld ? 'zoom-out' : cursor}
	data-pen={penNear || undefined}
	data-snap={controller.snap?.does}
	role="application"
	aria-label="Page canvas"
	bind:this={root}
	style={paper}
	onpointerenter={watchPen}
	onpointermove={watchPen}
	onpointerdown={watchPen}
	onpointerup={watchPen}
	onclick={(e) => controller.tap(e)}
	oncontextmenu={(e) => controller.contextMenu(e)}
>
	<div class="glass"></div>
	{#each sheets as sheet (sheet.n)}
		<div class="sheet {page.template}" style={sheet.style}>
			{#if controller.paper?.h !== Infinity && controller.camera.z >= 0.5}
				<span>{sheet.n + 1}</span>
			{/if}
		</div>
	{/each}
	<div class="world" style={world}>
		{#each controller.placed as item (item.id)}
			{#if item.object.t === 'text'}
				<TextBox id={item.id} object={item.object} {controller} shift={shiftOf(item.id)} />
			{:else if item.object.t === 'question'}
				<div class="placed" data-object={item.id} style={frameOf(item.object, shiftOf(item.id))}>
					<Question id={item.id} object={item.object} {controller} />
				</div>
			{:else}
				{const object = $derived(shown(item.id, item.object))}
				<div class="placed" data-object={item.id} style={frameOf(object, shiftOf(item.id))}>
					{#if object.t === 'image'}
						<!-- crossorigin lets the picture be part of what Claude is shown. -->
						<img
							src={assetUrl(object.asset)}
							style={pictureStyle(object)}
							alt=""
							crossorigin="anonymous"
							draggable="false"
							decoding="async"
						/>
					{:else}
						<PdfPage {object} {controller} />
					{/if}
				</div>
			{/if}
		{/each}
		{#if controller.pointedAt}
			{#key controller.pointedAt}
				<div
					class="pointed"
					style={outline(controller.pointedAt.box)}
					onanimationend={() => (controller.pointedAt = null)}
				></div>
			{/key}
		{/if}
		{#if controller.found}
			{#each controller.found.boxes as box, i (i)}
				<div
					class="found"
					style="width:{box.w}px;height:{box.h}px;transform:translate({box.x}px,{box.y}px)"
					in:fadeIn|global
					out:fadeOut|global
				></div>
			{/each}
		{/if}
		<div class={['heading', { reachable: tools.current === 'text' }]}>
			<!-- A press beside a short title is meant for it too. -->
			<label data-ui={tools.current === 'text' ? '' : undefined}>
				<input
					{@attach title}
					bind:offsetWidth={controller.titleWidth}
					style="max-width:{controller.paper ? roomOn(controller.paper) : 1200}px"
					value={page.title}
					placeholder="Untitled page"
					aria-label="Page title"
					spellcheck="true"
					oninput={(e) => onnaming(e.currentTarget.value.trim())}
					onchange={(e) => onrename(id, e.currentTarget.value.trim())}
					onblur={() => onnaming(null)}
					onkeydown={(e) => {
						// Enter can also end a word that takes several keys, as in Vietnamese.
						if (e.isComposing) return;
						if (e.key === 'Enter') {
							e.preventDefault();
							e.currentTarget.blur();
							// The notes come next. Without a place to type, their letters would pick tools.
							if (controller.empty) controller.typeNext();
						}
						if (e.key === 'Escape') {
							e.currentTarget.value = page.title;
							e.currentTarget.blur();
						}
					}}
				/>
			</label>
			<time datetime={new Date(page.created_at).toISOString()}>{created}</time>
			{#if controller.empty}
				<!-- Stays large enough to press where paper is zoomed out to fit, as on a phone. -->
				<div
					class="kind"
					role="radiogroup"
					aria-label="Kind of page"
					style="scale:{Math.max(1, 1 / controller.camera.z)}"
					data-ui
				>
					<PaperSizes current={page.paper_size} onpick={(size) => onresize(id, size)} />
				</div>
			{/if}
		</div>
	</div>
	<canvas bind:this={ink}></canvas>
	<canvas bind:this={active}></canvas>
	<canvas class="wet" bind:this={wet}></canvas>
	{#if controller.cropping}
		<CropFrame {controller} cropping={controller.cropping} />
	{:else}
		<SelectionFrame {controller} />
	{/if}
	{#if controller.editing && controller.tableEditor}
		<TableBar {controller} editor={controller.tableEditor} />
	{:else if controller.editing && controller.textEditor && settings.largeButtons && !frame.phone}
		<TextBar {controller} editor={controller.textEditor} />
	{/if}
	{#if tools.current === 'curve' || tools.current === 'path'}<LineFrame {controller} />{/if}
	<PinnedStem {controller} />
	{#if controller.snap}<SnapMark {controller} snap={controller.snap} />{/if}
	<PageScrollbar {controller} />
</div>

<style>
	.page {
		position: absolute;
		inset: 0;
		/* Not hidden, which would let a button that gets the focus scroll the page away from its ink. */
		overflow: clip;
		contain: strict;
		background-color: var(--paper);
	}
	/*
	 * A pen or finger must never scroll the page, or its stroke would be cut off. But Windows
	 * writes by hand only into fields with no `touch-action: none` around them, so the page
	 * itself can't have it. Everything on it does instead, apart from the fields.
	 */
	.glass {
		position: absolute;
		inset: 0;
	}
	.page > :global(:not(.world, [role='toolbar'])),
	.page > :global([role='toolbar'] button),
	.world > :global(:not(.editing, .heading)),
	.heading > :not(label) {
		touch-action: none;
	}
	.page.on-desk {
		background-color: var(--desk);
	}
	.sheet {
		position: absolute;
		top: 0;
		left: 0;
		background-color: var(--paper);
		box-shadow:
			0 0 0 1px var(--line),
			0 2px 10px rgb(0 0 0 / 0.08);
		pointer-events: none;
	}
	/* The number of a sheet stands below it, so it never meets what is written. */
	.sheet span {
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		color: var(--ink-soft);
		font-size: 11px;
		line-height: 16px;
		text-align: center;
	}
	.lined {
		background-image: linear-gradient(var(--grid) 1px, transparent 1px);
		background-size: 100% var(--step);
	}
	.grid {
		background-image:
			linear-gradient(var(--grid) 1px, transparent 1px),
			linear-gradient(90deg, var(--grid) 1px, transparent 1px);
		background-size: var(--step) var(--step);
	}
	.dotted {
		background-image: radial-gradient(circle at 1px 1px, var(--ink-faint) 1px, transparent 1.4px);
		background-size: var(--step) var(--step);
	}
	.page[data-cursor='text'] {
		cursor: text;
	}
	.page[data-cursor='ink'],
	.page[data-cursor='curve'],
	.page[data-cursor='path'],
	.page[data-cursor='lasso'] {
		cursor: crosshair;
	}
	/* A pen shows where it is by itself, so a small dot is enough. */
	.page[data-pen]:is([data-cursor='ink'], [data-cursor='lasso']) {
		cursor:
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Ccircle cx='4' cy='4' r='2' stroke='white'/%3E%3C/svg%3E") 4 4,
			crosshair;
	}
	/* A crosshair with a ring, as a click there closes the shape. */
	.page[data-snap='close'] {
		cursor:
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' fill='none'%3E%3Cg stroke='white' stroke-width='3.5'%3E%3Cpath d='M12 3v18M3 12h18'/%3E%3Ccircle cx='24' cy='24' r='4.5'/%3E%3C/g%3E%3Cg stroke='black' stroke-width='1.5'%3E%3Cpath d='M12 3v18M3 12h18'/%3E%3Ccircle cx='24' cy='24' r='4.5'/%3E%3C/g%3E%3C/svg%3E") 12 12,
			crosshair;
	}
	.page[data-cursor='select'] {
		cursor: default;
	}
	.page:is([data-cursor='select'], [data-cursor='text']) .placed img {
		cursor: move;
	}
	.page[data-cursor='eraser'] {
		cursor: none;
	}
	.page[data-cursor='zoom'] {
		cursor: zoom-in;
	}
	.page[data-cursor='zoom-out'] {
		cursor: zoom-out;
	}
	.page[data-cursor='pan'] {
		cursor: grab;
	}
	.page[data-cursor='pan']:active {
		cursor: grabbing;
	}
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	/*
	 * Windows shows what is written without waiting for the rest of the page, but only while
	 * nothing lies on top of it, not even the scrollbar.
	 */
	.wet {
		z-index: 5;
	}
	.world {
		position: absolute;
		top: 0;
		left: 0;
		width: 0;
		height: 0;
		transform-origin: 0 0;
	}
	.pointed {
		position: absolute;
		top: 0;
		left: 0;
		border: 2px solid var(--accent);
		border-radius: 6px;
		pointer-events: none;
		animation: point 1.8s ease-out forwards;
	}
	@keyframes point {
		60% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
	/* Like a highlighter over the words, which stay as dark as they were. */
	.found {
		position: absolute;
		top: 0;
		left: 0;
		box-sizing: content-box;
		margin: -1px -2px;
		padding: 1px 2px;
		border-radius: 3px;
		background: rgb(255 227 112);
		mix-blend-mode: multiply;
		pointer-events: none;
	}
	:global([data-theme='dark']) .found {
		background: rgb(104 82 0);
		mix-blend-mode: screen;
	}
	.placed {
		position: absolute;
		top: 0;
		left: 0;
	}
	.placed:has(> img) {
		overflow: hidden;
		border-radius: 2px;
	}
	.placed img {
		position: absolute;
		display: block;
		max-width: none;
		user-select: none;
	}
	.heading {
		position: absolute;
		top: 0;
		left: 0;
		width: 640px;
		pointer-events: none;
	}
	.kind {
		width: max-content;
		margin: 14px 0 0 -6px;
		transform-origin: 0 0;
		pointer-events: auto;
	}
	.heading label {
		display: block;
		cursor: text;
	}
	.heading.reachable :is(label, input) {
		pointer-events: auto;
	}
	/* As wide as what is in it, so that a long title is not cut off. */
	.heading input {
		display: block;
		padding: 0 0 4px;
		field-sizing: content;
		border: 0;
		background: none;
		font-size: 28px;
		font-weight: 650;
		line-height: 1.25;
		letter-spacing: -0.02em;
		text-overflow: ellipsis;
		outline: none;
		pointer-events: none;
	}
	@supports not (field-sizing: content) {
		.heading input {
			width: 100%;
		}
	}
	.heading input::placeholder {
		color: var(--ink-faint);
	}
	.heading time {
		color: var(--ink-faint);
		font-size: 13px;
	}
</style>
