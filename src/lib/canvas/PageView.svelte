<script lang="ts" module>
	import { assetUrl, call, type Page } from '#lib/ipc.ts';
	import { PageDoc, type ImageObject, type PdfObject, type Storage } from './page-doc.ts';

	const toBase64 = (bytes: Uint8Array) => {
		let text = '';
		for (let i = 0; i < bytes.length; i += 0x8000) {
			text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		}
		return btoa(text);
	};
	const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

	const pdfTexts = new Map<string, Promise<Map<number, string>>>();

	export function storageFor(id: string): Storage {
		return {
			id,
			async load() {
				return (await call('page_load', { id })).updates.map(fromBase64);
			},
			async append(update, index) {
				await call('page_append', { id, update: toBase64(update), index });
			},
			async pdfText(asset, page) {
				let pages = pdfTexts.get(asset);
				if (!pages) {
					pages = call('asset_text', { hash: asset }).then((rows) => new Map(rows));
					pdfTexts.set(asset, pages);
					// Kept only while one save is asking for many pages of the same file.
					void pages.finally(() => setTimeout(() => pdfTexts.delete(asset), 1000));
				}
				return (await pages).get(page);
			}
		};
	}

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
	import PaperSizes from '#lib/ui/PaperSizes.svelte';
	import { viewRect } from './camera.ts';
	import type { Rect } from './geometry.ts';
	import { paperOf, roomOn, sheetsIn, type PaperSize } from './paper.ts';
	import { PageController } from './controller.svelte.ts';
	import { shifted, STILL, type Shift } from './shift.ts';
	import LineFrame from './LineFrame.svelte';
	import CropFrame from './CropFrame.svelte';
	import { WHOLE } from './crop.ts';
	import SnapMark from './SnapMark.svelte';
	import SelectionFrame from './SelectionFrame.svelte';

	let {
		page,
		naming = false,
		opened = $bindable(null),
		onrename,
		onresize,
		onerror
	}: {
		page: Page;
		/** True for a page that was just made, whose title should take the keyboard. */
		naming?: boolean;
		/** The page's controller while it is open, for the toolbar and shortcuts. */
		opened?: PageController | null;
		onrename: (id: string, title: string) => void;
		onresize: (id: string, size: PaperSize | null) => void;
		onerror: (message: string | null) => void;
	} = $props();

	// Kept apart from `opened`, which is cleared while this page is still being taken down.
	let controller = $state.raw<PageController | null>(null);
	let failed = $state<string | null>(null);

	// This component is created anew for each page, so the id never changes under it.
	// svelte-ignore state_referenced_locally
	const id = page.id;

	$effect(() => {
		let gone = false;
		let own: PageController | null = null;
		PageDoc.open(storageFor(id)).then(
			(doc) => {
				if (gone) return void doc.close();
				doc.onsaveerror = (e) => {
					onerror(e ? `Your latest changes aren’t saved yet. InkFlow will keep trying. ${e.message}` : null);
				};
				const made = new PageController(doc, id);
				own = made;
				made.setPaper(paperOf(page.paper_size));
				doc.onleave = () => made.finishOpen();
				const view = views.get(id);
				if (view) own.setCameraSilently(view);
				controller = own;
				opened = own;
				readUnreadText(id, doc);
			},
			(e: Error) => (failed = e.message)
		);
		const saveNow = () => void own?.page.save();
		window.addEventListener('blur', saveNow);
		const leave = () => {
			own?.finishOpen();
			saveNow();
		};
		window.addEventListener('pagehide', leave);
		return () => {
			gone = true;
			window.removeEventListener('blur', saveNow);
			window.removeEventListener('pagehide', leave);
			if (!own) return;
			own.finishOpen();
			views.set(id, own.camera);
			const { page: doc } = own;
			if (opened === own) opened = null;
			void doc.close().then(() => call('page_close', { id }).catch(() => {}));
		};
	});

	let root = $state<HTMLElement>();
	let ink = $state<HTMLCanvasElement>();
	let active = $state<HTMLCanvasElement>();
	let wet = $state<HTMLCanvasElement>();

	$effect(() => {
		const target = controller;
		if (target && root && ink && active && wet) {
			const canvases = { root, ink, active, wet };
			// Attaching reads the camera, which must not attach again on every pan.
			return untrack(() => target.attach(canvases));
		}
	});
	$effect(() => {
		const { dark } = settings;
		const target = controller;
		untrack(() => target?.setDark(dark));
	});

	$effect(() => {
		// Another tool ends the curve, and another pen changes how it looks.
		const { current } = tools;
		void tools.pen;
		const target = controller;
		untrack(() => {
			if (!target) return;
			if (current === 'path') target.curveToPath();
			else if (target.pen.path) target.finishPath();
			if (target.curve && current !== 'curve') target.finishCurve();
			target.snap = null;
			target.redraw();
		});
	});

	$effect(() => {
		const paper = paperOf(page.paper_size);
		const target = controller;
		untrack(() => target?.setPaper(paper));
	});
	$effect(() => {
		void controller?.behind;
		const target = controller;
		untrack(() => target?.settle());
	});

	const world = $derived.by(() => {
		if (!controller) return '';
		const { x, y, z } = controller.camera;
		return `transform:translate(${-x * z}px,${-y * z}px) scale(${z})`;
	});

	/** The page pattern. Lines spread out when zoomed far out so they never turn to gray. */
	const paper = $derived.by(() => {
		if (!controller || page.template === 'blank') return '';
		const { x, y, z } = controller.camera;
		let gap = page.template === 'lined' ? 32 : 24;
		while (gap * z < 12) gap *= 2;
		const step = gap * z;
		const at = controller.paper ? '' : `background-position:${-x * z}px ${-y * z}px`;
		return `--step:${step}px;${at}`;
	});

	const sheets = $derived.by(() => {
		if (!controller?.paper) return [];
		const { camera, width, height } = controller;
		const { x, y, z } = camera;
		return sheetsIn(controller.paper, viewRect(camera, width, height)).map(({ n, box }) => ({
			n,
			// Lines follow the title, as they do on an infinite canvas.
			style: `width:${box.w * z}px;height:${box.h * z}px;transform:translate(${(box.x - x) * z}px,${(box.y - y) * z}px);background-position:${-box.x * z}px ${-box.y * z}px`
		}));
	});

	const shiftOf = (id: string) => (controller?.selection.has(id) ? controller.shift : null);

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
		const cropping = controller?.cropping;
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

	const cursor = $derived(controller ? controller.effectiveTool : 'text');
	const created = $derived(
		new Date(page.created_at).toLocaleDateString(undefined, {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		})
	);

	const title = (input: HTMLInputElement) => {
		if (untrack(() => naming)) input.focus({ preventScroll: true });
	};
</script>

<svelte:window onkeydown={watchAlt} onkeyup={watchAlt} onblur={() => (altHeld = false)} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
	class="page {controller?.paper ? 'on-desk' : page.template}"
	data-cursor={penErases ? 'eraser' : cursor === 'zoom' && altHeld ? 'zoom-out' : cursor}
	data-pen={penNear || undefined}
	data-snap={controller?.snap?.does}
	role="application"
	aria-label="Page canvas"
	bind:this={root}
	style={paper}
	onpointerenter={watchPen}
	onpointermove={watchPen}
	onpointerdown={watchPen}
	onpointerup={watchPen}
	onclick={(e) => controller?.tap(e)}
	oncontextmenu={(e) => controller?.contextMenu(e)}
>
	<div class="glass"></div>
	{#if failed}
		<div class="notice" role="alert" data-ui>
			<p>InkFlow couldn’t open this page. Nothing in it was changed.</p>
			<p>{failed}</p>
		</div>
	{/if}
	{#each sheets as sheet (sheet.n)}
		<div class="sheet {page.template}" style={sheet.style}>
			{#if controller?.paper?.h !== Infinity && (controller?.camera.z ?? 0) >= 0.5}
				<span>{sheet.n + 1}</span>
			{/if}
		</div>
	{/each}
	{#if controller}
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
						onanimationend={() => controller && (controller.pointedAt = null)}
					></div>
				{/key}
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
						onchange={(e) => onrename(id, e.currentTarget.value.trim())}
						onkeydown={(e) => {
							if (e.key === 'Enter') e.currentTarget.blur();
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
	{/if}
	<canvas bind:this={ink} class={{ ready: controller }}></canvas>
	<canvas bind:this={active}></canvas>
	<canvas bind:this={wet}></canvas>
	{#if controller}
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
	{/if}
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
	.world {
		position: absolute;
		top: 0;
		left: 0;
		width: 0;
		height: 0;
		transform-origin: 0 0;
	}
	/* A page fades in without moving. The canvases for ink on its way from the pen are left alone. */
	.world,
	canvas.ready {
		animation: fade-in 160ms;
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
		animation: fade-in 160ms;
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
	.notice {
		position: absolute;
		inset: 30% 0 auto;
		width: min(420px, 90%);
		margin: 0 auto;
		text-align: center;
	}
</style>
