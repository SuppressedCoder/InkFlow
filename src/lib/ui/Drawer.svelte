<script lang="ts">
	import type { Snippet } from 'svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import { SIDE_NAMES, type Side } from './SidePanel.svelte';

	/**
	 * Holds the windows about the page. It slides in from the right edge, below the icons that open
	 * them, and lies over the page, so that nothing on the page moves.
	 */
	let {
		side,
		room,
		onclose,
		children
	}: {
		side: Side | null;
		/** What it leaves free above and below, for a toolbar that stands in its way. */
		room: { top: number; bottom: number };
		onclose: () => void;
		children: Snippet;
	} = $props();

	/** The name stays while the drawer closes. */
	let name = $state('');
	$effect.pre(() => {
		if (side) name = SIDE_NAMES[side];
	});

	const NARROWEST = 320;
	const WIDEST = 720;
	// svelte-ignore state_referenced_locally
	let width = $state(settings.get('ui.claudeWidth'));
	let resizing: { x: number; width: number } | null = null;
	const resize = (to: number) => (width = Math.max(NARROWEST, Math.min(WIDEST, to)));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
	class={['drawer', { open: side }]}
	aria-label={name}
	style="width:{width}px;margin:{room.top}px 0 {room.bottom}px"
	onkeydown={(e) => {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		e.stopPropagation();
		onclose();
	}}
>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="edge"
		onpointerdown={(e) => {
			resizing = { x: e.clientX, width };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={(e) => resizing && resize(resizing.width + resizing.x - e.clientX)}
		onlostpointercapture={() => {
			resizing = null;
			settings.set('ui.claudeWidth', width);
		}}
	></div>
	{@render children()}
</aside>

<style>
	.drawer {
		position: relative;
		z-index: 15;
		display: flex;
		grid-area: 2 / 1;
		flex-direction: column;
		justify-self: end;
		max-width: calc(100% - 44px);
		min-height: 0;
		background: var(--raised);
		box-shadow:
			-1px 0 0 var(--line),
			-10px 0 30px rgb(28 34 48 / 0.08);
		/* Its shadow falls on the page, and not on the row above. */
		clip-path: inset(0 0 0 -40px);
		visibility: hidden;
		translate: 100% 0;
		pointer-events: none;
		transition:
			translate 150ms var(--ease-away),
			visibility 150ms;
	}
	.open {
		visibility: visible;
		translate: none;
		pointer-events: auto;
		transition-duration: 240ms;
		transition-timing-function: var(--ease);
	}
	.edge {
		position: absolute;
		z-index: 2;
		inset: 0 auto 0 -6px;
		width: 12px;
		cursor: ew-resize;
		touch-action: none;
	}
	.edge::after {
		content: '';
		position: absolute;
		inset: 0 auto 0 5px;
		width: 2px;
		background: var(--accent);
		opacity: 0;
		transition: opacity 120ms;
	}
	.edge:is(:hover, :active)::after {
		opacity: 1;
	}
	/* On a phone it is a sheet that comes up from the bottom, and fills the page. */
	@container (width < 640px) {
		.drawer {
			width: auto !important;
			max-width: none;
			margin: 0 !important;
			justify-self: stretch;
			translate: 0 100%;
		}
		.open {
			translate: none;
		}
		.edge {
			display: none;
		}
	}
</style>
