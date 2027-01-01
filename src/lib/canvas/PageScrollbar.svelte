<script lang="ts">
	import { frame } from '#lib/ui/frame.svelte.ts';
	import type { PageController } from './controller.svelte.ts';

	/**
	 * Shows where the view is on a page that is longer than it, and can be pulled. It lies over the
	 * page, so it only shows while the page moves or a pointer is beside it.
	 */
	let { controller }: { controller: PageController } = $props();

	const ENDS = 8;
	const SHORTEST = 48;
	/** A pointer this close to the edge may want it. */
	const NEAR = 28;
	/** How long it stays once the page is still, in milliseconds. */
	const STAYS = 1200;

	const thumb = $derived.by(() => {
		const { covered, height } = controller;
		const { above, below } = controller.scrolled;
		if (above + below < 40) return null;
		// On a phone it ends above the toolbar.
		const room = height - ENDS - (frame.phone ? covered.bottom : ENDS);
		const size = Math.max(SHORTEST, (room * height) / (height + above + below));
		return { top: ENDS + ((room - size) * above) / (above + below), size, room: room - size };
	});

	let moving = $state(false);
	let near = $state(false);
	let held = $state.raw<{ at: number; y: number; above: number; below: number; pages: number } | null>(null);

	const opened = performance.now();
	$effect(() => {
		void controller.camera;
		if (performance.now() - opened < 400) return;
		moving = true;
		const timer = setTimeout(() => (moving = false), STAYS);
		return () => clearTimeout(timer);
	});

	function look(e: PointerEvent) {
		if (e.buttons !== 0 || !thumb) return;
		const { right, top, bottom } = controller.screenRect;
		const in_ = right - controller.behind - e.clientX;
		near = e.pointerType !== 'touch' && in_ >= 0 && in_ < NEAR && e.clientY > top && e.clientY < bottom;
	}

	function press(e: PointerEvent & { currentTarget: HTMLElement }) {
		if (e.button !== 0) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		const pages = controller.placed.some((p) => p.object.t === 'pdf') ? controller.filePages() : 0;
		held = { at: e.clientY, y: controller.camera.y, ...controller.scrolled, pages };
	}

	function pull(e: PointerEvent) {
		if (!held || !thumb) return;
		const by = ((e.clientY - held.at) * (held.above + held.below)) / thumb.room;
		const { camera } = controller;
		const way = Math.max(-held.above, Math.min(held.below, by));
		controller.setCamera({ ...camera, y: held.y + way / camera.z });
	}

	/** The page of a file that is in the middle of the view, to find the way in a long one. */
	const page = $derived.by(() => {
		if (!held || held.pages < 2) return null;
		const { camera, height } = controller;
		const middle = camera.y + height / 2 / camera.z;
		const away = ({ y, h }: { y: number; h: number }) => Math.max(y - middle, middle - y - h);
		const [nearest] = controller.placed
			.filter((p) => p.object.t === 'pdf')
			.sort((a, b) => away(a.box) - away(b.box));
		return nearest?.object.t === 'pdf' ? nearest.object.page + 1 : null;
	});
</script>

<svelte:window onpointermove={look} />

{#if thumb}
	<div
		class={['scrollbar', { shown: moving || near || held, held }]}
		data-ui
		aria-hidden="true"
		style="top:{thumb.top}px;height:{thumb.size}px;right:{controller.behind}px"
		onpointerdown={press}
		onpointermove={pull}
		onlostpointercapture={() => (held = null)}
	>
		{#if page}<span>{page} of {held!.pages}</span>{/if}
	</div>
{/if}

<style>
	.scrollbar {
		position: absolute;
		width: 18px;
		padding: 0 4px 0 9px;
		opacity: 0;
		pointer-events: none;
		cursor: default;
		transition: opacity 200ms;
	}
	.scrollbar::before {
		content: '';
		display: block;
		height: 100%;
		border-radius: 3px;
		background: color-mix(in srgb, var(--ink) 32%, var(--paper));
	}
	.shown {
		opacity: 1;
		pointer-events: auto;
		transition-duration: 100ms;
	}
	.scrollbar:hover::before,
	.held::before {
		margin-left: -3px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--ink) 48%, var(--paper));
	}
	span {
		position: absolute;
		top: 50%;
		right: 100%;
		translate: -4px -50%;
		padding: 5px 10px;
		border-radius: 8px;
		background: var(--raised);
		box-shadow: var(--shadow);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
</style>
