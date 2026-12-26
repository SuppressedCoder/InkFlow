<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { viewRect } from '#lib/canvas/camera.ts';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import type { Rect } from '#lib/canvas/geometry.ts';
	import type { PdfObject } from '#lib/canvas/page-doc.ts';
	import { drawPdf, keepRecent, takeRecent, type Drawing } from './draw.ts';

	let { object, controller }: { object: PdfObject; controller: PageController } = $props();

	/** Past this size only the visible part is drawn sharply, over a softer whole page. */
	const MAX_PIXELS = 5e6;
	const SETTLE_MS = 130;

	// svelte-ignore state_referenced_locally
	const key = `${object.asset}/${object.page}`;
	let whole = $state.raw(takeRecent(key));
	let detail = $state.raw<{ canvas: HTMLCanvasElement; area: Rect; width: number } | null>(null);
	let failed = $state(false);

	const wanted = $derived(Math.ceil(object.w * controller.camera.z * devicePixelRatio));
	const limit = $derived(Math.floor(Math.sqrt((MAX_PIXELS * object.w) / object.h)));

	// The whole page, drawn again when zooming makes it blurry or wasteful.
	$effect(() => {
		const width = Math.max(200, Math.min(wanted, limit));
		const have = untrack(() => whole?.width ?? 0);
		if (have >= width * 0.99 && have <= width * 2) return;
		let drawing: Drawing | undefined;
		const start = () => {
			drawing = drawPdf(object.asset, object.page, width);
			drawing.done.then(
				(canvas) => canvas && (whole = canvas),
				(e) => {
					console.error(e);
					failed = true;
				}
			);
		};
		const timer = setTimeout(start, have ? SETTLE_MS : 0);
		return () => {
			clearTimeout(timer);
			drawing?.cancel();
		};
	});

	// The part in view at full sharpness, when that is more than the whole page may take.
	$effect(() => {
		const width = wanted;
		if (width <= limit) {
			detail = null;
			return;
		}
		const k = width / object.w;
		const height = Math.round(object.h * k);
		const view = viewRect(controller.camera, controller.width, controller.height);
		const inView = clip((view.x - object.x) * k, (view.y - object.y) * k, view.w * k, view.h * k);
		if (inView.w <= 0 || inView.h <= 0) return;
		const now = untrack(() => detail);
		if (now?.width === width && covers(now.area, inView)) return;
		const [dx, dy] = [inView.w * 0.2, inView.h * 0.2];
		const area = clip(inView.x - dx, inView.y - dy, inView.w + 2 * dx, inView.h + 2 * dy);
		let drawing: Drawing | undefined;
		const timer = setTimeout(() => {
			drawing = drawPdf(object.asset, object.page, width, area);
			drawing.done.then(
				(canvas) => canvas && (detail = { canvas, area, width }),
				(e) => console.error(e)
			);
		}, SETTLE_MS);
		return () => {
			clearTimeout(timer);
			drawing?.cancel();
		};

		function clip(x: number, y: number, w: number, h: number): Rect {
			const left = Math.max(0, Math.floor(x));
			const top = Math.max(0, Math.floor(y));
			return {
				x: left,
				y: top,
				w: Math.min(width, Math.ceil(x + w)) - left,
				h: Math.min(height, Math.ceil(y + h)) - top
			};
		}
	});
	const covers = (a: Rect, b: Rect) =>
		a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;

	const detailStyle = $derived.by(() => {
		if (!detail) return '';
		const { area, width } = detail;
		const k = 100 / width;
		const tall = 100 / ((width * object.h) / object.w);
		return `left:${area.x * k}%;top:${area.y * tall}%;width:${area.w * k}%;height:${area.h * tall}%`;
	});

	const show = (canvas: HTMLCanvasElement) => (node: HTMLElement) => node.replaceChildren(canvas);

	onDestroy(() => {
		if (whole) keepRecent(key, whole);
	});
</script>

<div class="sheet" role="img" aria-label="PDF page {object.page + 1}">
	{#if whole}<div class="layer" {@attach show(whole)}></div>{/if}
	{#if detail}<div class="layer" style={detailStyle} {@attach show(detail.canvas)}></div>{/if}
	{#if failed && !whole}<p>This page of the PDF couldn’t be shown.</p>{/if}
</div>

<style>
	.sheet {
		position: relative;
		width: 100%;
		height: 100%;
		background: #fff;
		box-shadow: 0 0 0 1px var(--line);
	}
	/* Turned dark with the page, so that ink reads the same on a PDF as beside it. */
	:global([data-theme='dark']) .sheet {
		filter: invert(0.91) hue-rotate(180deg);
	}
	.layer {
		position: absolute;
		inset: 0;
	}
	.layer[style] {
		inset: auto;
	}
	.layer :global(canvas) {
		display: block;
		width: 100%;
		height: 100%;
	}
	p {
		padding: 40% 10%;
		color: #5b6272;
		text-align: center;
	}
</style>
