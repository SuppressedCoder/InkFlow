<script module lang="ts">
	/** Keys that move the caret without changing anything. */
	const MOVES = /^(Arrow|Home|End|Page|Tab)/;
</script>

<script lang="ts">
	import { Editor } from '@tiptap/core';
	import Collaboration from '@tiptap/extension-collaboration';
	import { NARROWEST, type PageController } from '#lib/canvas/controller.svelte.ts';
	import { shifted, STILL, type Shift } from '#lib/canvas/shift.ts';
	import type { TextObject } from '#lib/canvas/page-doc.ts';
	import { openLink } from '#lib/open-link.ts';
	import { tools } from '#lib/tools.svelte.ts';
	import { untrack } from 'svelte';
	import { breakLive, breakStill, sheetBreaks } from './breaks.ts';
	import { finishEquations } from './equations.ts';
	import { renderText, textExtensions } from './schema.ts';
	import { columnDragging, hasTable } from './table.ts';

	let {
		id,
		object,
		controller,
		shift
	}: { id: string; object: TextObject; controller: PageController; shift: Shift | null } = $props();

	const editing = $derived(controller.editing === id);
	/** Its width, or null as long as it goes by its lines. It gets one when its own corner is pulled. */
	const wide = $derived(
		object.w ?? (shift && shift.sx !== 1 && controller.oneText ? (controller.scene.bounds(id)?.w ?? null) : null)
	);
	const style = $derived.by(() => {
		const s = shift ?? STILL;
		const { x, y } = shifted(s, object);
		const width = wide === null ? '' : `width:${Math.max(NARROWEST, wide * s.sx)}px;`;
		return `${width}transform:translate(${x}px,${y}px)`;
	});

	let box: HTMLElement;

	/** Never tracked, as an editor that reads it would be built anew with every move. */
	const place = () => untrack(() => ({ y: object.y, paper: controller.paper }));
	/** Keeps lines off the space between sheets. */
	let layOut = () => {};
	$effect(() => {
		void [object.y, object.w, controller.paper, editing];
		untrack(() => layOut());
	});

	$effect(() => {
		const measure = () => {
			layOut();
			controller.textMeasured(id, box.offsetWidth, box.offsetHeight);
		};
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		const unwatch = controller.watchText(measure);
		return () => {
			observer.disconnect();
			unwatch();
		};
	});

	// `object` is replaced on every change but its body stays the same, so the editor and
	// the still view must not be rebuilt each time.
	const body = untrack(() => object.body);

	/** Shows finished text, and follows changes made by undo or another device. */
	function still(host: HTMLElement) {
		layOut = () => breakStill(host, place);
		const show = () => {
			renderText(body, host);
			layOut();
		};
		show();
		body.observeDeep(show);
		return () => body.unobserveDeep(show);
	}

	function live(host: HTMLElement) {
		const { page } = controller;
		const caret = controller.caret;
		const editor = new Editor({
			element: host,
			extensions: [
				...textExtensions,
				sheetBreaks(place),
				columnDragging(() => controller.camera.z, (change) => page.step(change)),
				Collaboration.configure({ fragment: body, yUndoOptions: { undoManager: page.undo } })
			],
			editorProps: { attributes: { 'aria-label': 'Text box', spellcheck: 'true' } }
		});
		const own = () => breakLive(editor.view, place);
		layOut = own;
		const at = caret && caret !== 'start' && editor.view.posAtCoords({ left: caret.x, top: caret.y });
		const start = caret === 'start' ? caret : 'end';
		editor.commands.focus(at ? at.pos : start, { scrollIntoView: false });
		// Tiptap waits a frame before it takes the keyboard, and the first key would be lost.
		editor.view.focus();
		// A table is worth keeping before anything is written in it.
		const empty = () => editor.isEmpty && !hasTable(body);
		// Text that is empty was made just now.
		const close = untrack(() => page.followText(id, empty()));
		// The editor also reports changes while its box is taken down, when state can't be set.
		const watchTable = () =>
			queueMicrotask(() => {
				if (!editor.isDestroyed && editor.isActive('table')) controller.tableEditor = editor;
				else if (controller.tableEditor === editor) controller.tableEditor = null;
			});
		watchTable();
		queueMicrotask(() => {
			if (!editor.isDestroyed) controller.textEditor = editor;
		});
		editor.on('transaction', watchTable);
		const follow = () => requestAnimationFrame(() => controller.showCaret());
		editor.on('update', follow);
		// A press marks what is in sight already, so only keys can take the caret out of it.
		editor.view.dom.addEventListener('keydown', (e) => MOVES.test(e.key) && follow());
		editor.view.dom.addEventListener('pointerdown', (e) => controller.followMarking(e));
		return () => {
			// The finished text may have taken over already.
			if (layOut === own) layOut = () => {};
			finishEquations(editor.view);
			const nothing = empty();
			watchTable();
			queueMicrotask(() => {
				if (controller.textEditor === editor) controller.textEditor = null;
			});
			editor.destroy();
			// Closing an editor stops the page's undo history, which other tools still need.
			(page as { undo: { restore?: () => void } }).undo.restore?.();
			close(nothing);
			page.undo.stopCapturing();
		};
	}

	/** Columns follow the corner of the selection while it is dragged. */
	$effect(() => {
		const scale = shift?.sx ?? 1;
		if (scale === 1) return;
		const sized = [...box.querySelectorAll<HTMLElement>('table, col')].filter((e) => e.style.width);
		const before = sized.map((e) => e.style.width);
		sized.forEach((e, i) => (e.style.width = `${parseFloat(before[i]!) * scale}px`));
		return () => sized.forEach((e, i) => (e.style.width = before[i]!));
	});

	function followLink(e: MouseEvent) {
		const link = (e.target as Element).closest('a');
		if (!link) return;
		e.preventDefault();
		if (tools.current === 'select') return;
		if (editing && !(e.ctrlKey || e.metaKey)) return;
		void openLink(link.href);
	}

	let widthFrom: { x: number; w: number } | null = null;
	function resizeStart(e: PointerEvent) {
		widthFrom = { x: e.clientX, w: box.offsetWidth };
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		e.preventDefault();
	}
	function resizeMove(e: PointerEvent) {
		if (!widthFrom) return;
		const w = Math.max(NARROWEST, widthFrom.w + (e.clientX - widthFrom.x) / controller.camera.z);
		controller.page.patch(id, { w: Math.round(w) });
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class={['box', { editing, reachable: tools.current === 'text', movable: tools.current === 'select', auto: wide === null }]}
	bind:this={box}
	{style}
	data-object={id}
	data-ui={editing ? '' : undefined}
	onclick={followLink}
>
		{#if editing}
			<div class="grip" title="Drag to move" onpointerdown={(e) => controller.startMove(e, id)}></div>
			<div class="prose" {@attach live}></div>
			<div
				class="edge"
				title="Drag to change the width"
				onpointerdown={resizeStart}
				onpointermove={resizeMove}
				onpointerup={() => (widthFrom = null)}
			></div>
		{:else}
			<div class="prose" {@attach still}></div>
		{/if}
</div>

<style>
	.box {
		position: absolute;
		top: 0;
		left: 0;
		padding: 2px 6px;
		border-radius: 3px;
		pointer-events: none;
		cursor: text;
	}
	.box.reachable {
		pointer-events: auto;
	}
	.box.movable:not(.editing) {
		pointer-events: auto;
		cursor: move;
	}
	.box.auto {
		width: max-content;
		min-width: 24px;
		max-width: 560px;
	}
	.box.auto:has(:global(table)) {
		max-width: none;
	}
	/* A table gets no narrower than its longest words. */
	.box:not(.auto):has(:global(table)) {
		min-width: min-content;
	}
	/* The last column's own line changes the width instead. */
	.box.auto:has(:global(table)) .edge {
		display: none;
	}
	.box.reachable:not(.editing):hover {
		box-shadow: 0 0 0 1px var(--line);
	}
	.box.editing {
		border-radius: 0 0 5px 5px;
		box-shadow: 0 0 0 1px var(--accent);
		min-width: 120px;
	}
	/* A strip along the top of the frame. */
	.grip {
		position: absolute;
		inset: -13px -1px auto;
		height: 13px;
		border: 1px solid var(--accent);
		border-bottom: 0;
		border-radius: 5px 5px 0 0;
		background:
			linear-gradient(var(--accent) 0 0) center / 30px 3px no-repeat,
			color-mix(in srgb, var(--accent) 14%, var(--paper));
		cursor: move;
		touch-action: none;
	}
	.edge {
		position: absolute;
		inset: 0 -7px 0 auto;
		width: 12px;
		cursor: ew-resize;
		touch-action: none;
	}
	/* A finger needs more to take hold of. */
	:global(:where([data-large])) {
		.grip::after {
			content: '';
			position: absolute;
			inset: -20px 0 0;
		}
		.edge {
			right: -14px;
			width: 26px;
		}
	}
	/* Handwriting needs more room than typing. The space below takes none from the page. */
	@media (any-pointer: fine) {
		:global(:where([data-large])) {
			.box.auto.editing {
				min-width: 320px;
			}
			.prose > :global(.ProseMirror) {
				margin-bottom: -28px;
				padding-bottom: 28px;
			}
		}
	}
	.prose {
		font-size: 16px;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.editing .prose {
		user-select: text;
		-webkit-user-select: text;
	}
	.prose :global {
		& .tableWrapper {
			margin: 0.4em 0;
		}
		& .ProseMirror {
			outline: none;
			white-space: pre-wrap;
		}
		& > :first-child,
		& .ProseMirror > :first-child {
			margin-top: 0;
		}
		& > :last-child,
		& .ProseMirror > :last-child {
			margin-bottom: 0;
		}
		& p {
			margin: 0;
			white-space: pre-wrap;
		}
		& h1,
		& h2,
		& h3 {
			margin: 0.5em 0 0.2em;
			line-height: 1.25;
			font-weight: 650;
			white-space: pre-wrap;
		}
		& h1 {
			font-size: 1.6em;
			letter-spacing: -0.015em;
		}
		& h2 {
			font-size: 1.3em;
			letter-spacing: -0.01em;
		}
		& h3 {
			font-size: 1.1em;
		}
		& ul,
		& ol {
			margin: 0.15em 0;
			padding-left: 1.5em;
		}
		& blockquote {
			margin: 0.3em 0;
			padding-left: 0.8em;
			border-left: 3px solid var(--line);
			color: var(--ink-soft);
		}
		& code {
			padding: 0.1em 0.3em;
			border-radius: 4px;
			background: var(--hover);
			font: 0.9em var(--mono);
		}
		& pre {
			margin: 0.3em 0;
			padding: 0.6em 0.8em;
			border-radius: 6px;
			background: var(--hover);
			white-space: pre-wrap;
		}
		& pre code {
			padding: 0;
			background: none;
		}
		& table {
			border-collapse: collapse;
		}
		& :is(td, th) {
			position: relative;
			min-width: 60px;
			padding: 4px 8px;
			border: 1px solid color-mix(in srgb, var(--ink) 28%, transparent);
			overflow-wrap: break-word;
			text-align: left;
			vertical-align: top;
		}
		& th {
			background: var(--hover);
			font-weight: 600;
		}
		& .sheet-break {
			pointer-events: none;
		}
		& .sheet-break td {
			min-width: 0;
			padding: 0;
			border: 0;
		}
		& .selectedCell::after {
			content: '';
			position: absolute;
			inset: 0;
			background: var(--accent-soft);
			pointer-events: none;
		}
		& .on-line {
			cursor: col-resize;
		}
		& hr {
			margin: 0.8em 0;
			border: 0;
			border-top: 1px solid var(--line);
		}
		& a {
			color: var(--accent);
		}
		& .equation.display {
			display: block;
			margin: 0.35em 0;
		}
		/* Keeps fractions on neighboring lines apart. */
		& .katex .katex-base {
			margin-block: 2px;
		}
		& .katex-display {
			margin: 0;
			text-align: left;
		}
		& .katex-display > .katex {
			text-align: left;
			white-space: nowrap;
		}
		& .tex:not(.open) {
			display: none;
		}
		& .ProseMirror .equation {
			cursor: text;
		}
		& .tex.open {
			color: var(--accent);
			font: 0.9em var(--mono);
		}
		& .tex-preview {
			position: relative;
			display: inline-block;
			width: 0;
			height: 1em;
			vertical-align: baseline;
			user-select: none;
			-webkit-user-select: none;
		}
		& .tex-preview > .equation {
			position: absolute;
			z-index: 2;
			top: 1.5em;
			right: 0;
			width: max-content;
			padding: 4px 10px;
			border-radius: 8px;
			background: var(--raised);
			box-shadow: var(--shadow);
			pointer-events: none;
		}
	}
</style>
